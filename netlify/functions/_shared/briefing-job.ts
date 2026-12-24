/**
 * Phase 11: the morning briefing job (docs/PHASE11_HOME_BRIEFING_SPEC.md,
 * "Server job and endpoint" and "Push with the briefing attached").
 *
 * `runBriefingJob` is the orchestration with every outside call injected, so
 * it is unit-tested without a network. The Firestore REST helpers it is wired
 * to are at the bottom; the wiring, the Gemini call and the schedule live in
 * `briefing-daily.ts`. The endpoint's core (`briefingForRequest`) is at the
 * very end, used by `briefing.ts`.
 *
 * One pass (six a morning, 05:30-05:55 Dhaka, five minutes apart):
 *   1. farmers = distinct uids in `push_subscriptions` (cap 1000);
 *   2. read today's `users/{uid}/briefings/{today}` for all of them: a pushed
 *      one is done; a saved-but-unpushed one (`pushed: false`, an earlier pass
 *      ran out of time) is pushed again first;
 *   3. work through the rest, 8 at a time. No farmer is started after 22 s,
 *      and everything (model, save, push) ends by 27 s: scheduled functions
 *      stop at 30 s. The next pass picks up the rest;
 *   4. per farmer: farmer facts + today's whole-day weather verdicts (the
 *      day's maximum temperature and wind, not the dawn reading; one weather
 *      fetch per 0.1° location per pass) + the bulletin price (one bulletin
 *      per pass) -> `briefingFacts`; a guest or an unknown account gets the
 *      rule text; a registered farmer (Firebase Auth `accounts:lookup`, the
 *      same rule as `isGuestAccount`) may get the AI wording, under the daily
 *      cap, only with enough time left, and only if `acceptAiBriefing` passes
 *      it; save (only if no briefing for today exists yet, as `pushed: false`);
 *      push with the briefing attached in BOTH languages (the other one is the
 *      rule text) and the owner's uid; then mark it `pushed: true`.
 *
 * Logs counts only, never a uid, an endpoint or any text.
 */

import { dhakaDay, type FarmerFacts } from './farmer-context.ts';
import {
  acceptAiBriefing,
  briefingFacts,
  briefingPrompt,
  briefingPush,
  fromFirestoreBriefing,
  ruleBriefing,
  toFirestoreBriefing,
  type Briefing,
  type BriefingLang,
} from './briefing-model.ts';
import type { PushMessage } from './push-send.ts';
import { dayFactsFromFeed, priceFactsFromBulletin, todayFactsFromFeed, todayFactsFromReading, type TodayFacts } from './farm-feeds.ts';
import type { BulletinPayload } from './market-bulletin.ts';
import { firestoreDocumentName, fromFirestoreDocument, toFirestoreValue } from './service-account.ts';
import { roundCoord, validateTodayReading, type TodayReading } from './assistant-core.ts';
import { isGuestAccount } from './auth.ts';

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Most farmers one pass looks at. */
export const MAX_FARMERS_PER_DAY = 1000;
/** No farmer is started after this long. */
export const JOB_BUDGET_MS = 22_000;
/** Every call of the pass has ended by then (scheduled functions stop at 30 s). */
export const JOB_HARD_LIMIT_MS = 27_000;
/** Farmers worked on at the same time. */
export const JOB_CONCURRENCY = 8;
/** A farmer is only started with at least this much of the budget left. */
export const MIN_FARMER_MS = 3_000;
/** The farmer facts, at most. */
export const FACTS_TIMEOUT_MS = 4_000;
/** How long one farmer waits for the weather feed. */
export const WEATHER_WAIT_MS = 5_000;
/** How long one farmer waits for the bulletin (the fetch itself keeps going for the next farmers). */
export const BULLETIN_WAIT_MS = 3_000;
/** How long one farmer waits for the account lookup (guest or registered). */
export const ACCOUNT_WAIT_MS = 3_000;
/** The model call, at most. */
export const AI_TIMEOUT_MS = 6_000;
/** Kept back from building (facts, model) for the save, the push and the mark. */
export const SAVE_PUSH_RESERVE_MS = 5_000;
/** The save, at most. */
export const SAVE_TIMEOUT_MS = 3_000;
/** A push is only started with at least this long left before the hard limit. */
export const MIN_PUSH_MS = 1_500;
/** The push (lookup + every phone), at most. */
export const PUSH_TIMEOUT_MS = 6_000;
/** The `pushed: true` mark, at most. */
export const MARK_TIMEOUT_MS = 1_500;
/** Uids per account lookup (the Identity Toolkit takes 100 at a time). */
export const ACCOUNT_CHUNK = 100;
/**
 * AI-arranged briefings per Dhaka day when `BRIEFING_AI_DAILY_MAX` is not set: none. The AI may only
 * reorder the app's own sentences, which is not worth a paid call for every farmer.
 */
export const DEFAULT_AI_DAILY_MAX = 0;

/** `BRIEFING_AI_DAILY_MAX` (0, the default, leaves the app's own text). */
export const briefingAiDailyMax = (raw: string | undefined = process.env.BRIEFING_AI_DAILY_MAX): number => {
  if (raw === undefined || String(raw).trim() === '') return DEFAULT_AI_DAILY_MAX;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_AI_DAILY_MAX;
  return Math.min(100_000, Math.trunc(n));
};

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

export interface PushFarmer {
  uid: string;
  /** The language of the farmer's first subscription, if any. */
  lang: BriefingLang | null;
}

export interface AiBriefingResult {
  /** The model output as it came (text or JSON); `acceptAiBriefing` parses and checks it. */
  raw: unknown;
  model: string;
}

/** Today's briefing as already stored. */
export interface ExistingBriefing {
  /** False only when it was saved but its push has not reached a phone yet. */
  pushed: boolean;
  /** The stored briefing; null when the document does not read as one. */
  briefing: Briefing | null;
}

export interface BriefingJobDeps {
  /** The clock. */
  now: () => Date;
  /** Distinct farmers with a push subscription, at most `MAX_FARMERS_PER_DAY`. */
  listFarmers: (date: string) => Promise<PushFarmer[]>;
  /** Today's stored briefings of these farmers, by uid. Null when it cannot be told. */
  existingBriefings: (uids: string[], date: string) => Promise<Map<string, ExistingBriefing> | null>;
  /** `loadFarmerFacts` for one farmer. */
  loadFacts: (uid: string, timeoutMs: number) => Promise<FarmerFacts>;
  /** The /api/weathernext-3 payload for a point. Throws when unavailable. */
  fetchWeatherFeed: (lat: number, lon: number) => Promise<unknown>;
  /** The DAM bulletin. Throws when unavailable. */
  getBulletin: () => Promise<BulletinPayload>;
  /**
   * Which of these uids are registered (non-guest) accounts: true for those,
   * false or absent for guests and unknown accounts. Throws on failure (all
   * of them are then treated as guests).
   */
  registeredAccounts: (uids: string[]) => Promise<Map<string, boolean>>;
  /** Counts one AI briefing for `date`; false when the daily cap is reached or the counter fails. */
  reserveAiBriefing: (date: string) => Promise<boolean>;
  /** The model call; null when AI is not configured. Throws on failure. */
  generate: ((prompt: { system: string; user: string }, timeoutMs: number) => Promise<AiBriefingResult>) | null;
  /** Saves (as not pushed yet) only when no briefing exists for that day. True when saved. */
  saveBriefing: (uid: string, briefing: Briefing, timeoutMs: number) => Promise<boolean>;
  /** Phones the message reached, every request ended within `timeoutMs`. Never throws. */
  sendPush: (uid: string, message: PushMessage, timeoutMs: number) => Promise<number>;
  /** Marks today's stored briefing as pushed. False on failure (a later pass pushes it again). */
  markPushed: (uid: string, date: string, timeoutMs: number) => Promise<boolean>;
}

export interface BriefingJobOptions {
  /** No farmer is started after this long. */
  budgetMs?: number;
  /** Every call has ended by then. */
  hardLimitMs?: number;
  concurrency?: number;
}

export interface BriefingJobResult {
  date: string;
  /** Farmers with a subscription. */
  farmers: number;
  /** Already had today's briefing, pushed. */
  existing: number;
  /** Had today's briefing saved but not pushed: pushed again this pass. */
  repushQueued: number;
  /** Of those, the ones whose push reached a phone this time. */
  repushed: number;
  /** Briefings saved this pass. */
  made: number;
  /** Of those, AI-worded. */
  ai: number;
  /** Of those, rule-built. */
  rules: number;
  /** AI asked but its text was refused or failed (rule text used). */
  aiRefused: number;
  /** AI not tried because the daily cap was reached (or the counter failed). */
  capped: number;
  /** AI not tried because too little time was left in the pass. */
  aiSkippedForTime: number;
  /** The save lost to another pass, failed or ran out of time: not pushed. */
  saveConflicts: number;
  /** Farmers whose push reached at least one phone (new and re-pushed). */
  pushed: number;
  /** Saved, but the push did not reach a phone or was not tried: a later pass pushes again. */
  unpushed: number;
  /** Left for the next pass (budget used up). */
  notStarted: number;
  /** Failed for another reason. */
  failed: number;
  /** True when the existing-briefing check failed and the pass did nothing. */
  aborted?: boolean;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Rounded to 0.1°: farmers within the same cell share one weather fetch. */
export const locationKey = (lat: number, lon: number): string => {
  const r = (v: number) => (Math.round(v * 10) / 10 + 0).toFixed(1);
  return `${r(lat)},${r(lon)}`;
};

/** Rejects after `ms` (the work itself is not stopped). */
const within = <T,>(ms: number, promise: Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), Math.max(0, ms));
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

/** The farmer facts with today's weather, verdicts and price filled in (what `provided` does in loadFarmerFacts). */
export const withTodayFacts = (
  facts: FarmerFacts,
  today: TodayFacts | null | undefined,
  price: FarmerFacts['price']
): FarmerFacts => ({
  ...facts,
  ...(today ? { weather: today.weather, rules: today.rules } : {}),
  ...(price !== undefined ? { price } : {}),
});

/** Profile language, else the subscription's, else Bangla. */
export const briefingLangFor = (facts: FarmerFacts, subscriptionLang: BriefingLang | null): BriefingLang =>
  facts.profile?.lang === 'en' || facts.profile?.lang === 'bn' ? facts.profile.lang : (subscriptionLang ?? 'bn');

const otherLang = (lang: BriefingLang): BriefingLang => (lang === 'bn' ? 'en' : 'bn');

/** The crop the briefing's price is for: the active season's, else the profile's main crop. */
const priceCropOf = (facts: FarmerFacts): string | null => {
  const crop = facts.season?.crop || facts.profile?.mainCrop || '';
  return typeof crop === 'string' && crop.trim() ? crop.trim() : null;
};

/**
 * The push for a farmer's briefing(s): the briefing in each language it was
 * made in, so every phone gets its own language's (`pushPayload` picks it),
 * the owner's uid next to it (the service worker files it under that account
 * only), and each language's body from its own briefing's headline.
 */
export const briefingPushMessage = (
  owner: string,
  main: Briefing,
  byLang: { bn?: Briefing; en?: Briefing }
): PushMessage => {
  const base = briefingPush(main);
  return {
    ...base,
    bodyBn: byLang.bn ? briefingPush(byLang.bn).bodyBn : base.bodyBn,
    bodyEn: byLang.en ? briefingPush(byLang.en).bodyEn : base.bodyEn,
    briefing: { ...byLang, [main.lang]: main },
    briefingOwner: owner,
  };
};

// ---------------------------------------------------------------------------
// The pass
// ---------------------------------------------------------------------------

type Task = { kind: 'new'; farmer: PushFarmer } | { kind: 'repush'; farmer: PushFarmer; stored: Briefing };

export const runBriefingJob = async (deps: BriefingJobDeps, options: BriefingJobOptions = {}): Promise<BriefingJobResult> => {
  const startMs = deps.now().getTime();
  const budgetMs = options.budgetMs ?? JOB_BUDGET_MS;
  const deadline = startMs + budgetMs;
  const hardDeadline = startMs + Math.max(budgetMs, options.hardLimitMs ?? JOB_HARD_LIMIT_MS);
  /** Left before no farmer may start. */
  const remaining = () => deadline - deps.now().getTime();
  /** Left before every call must have ended. */
  const left = () => hardDeadline - deps.now().getTime();
  /** Left for building (facts, feeds, model): the save and push keep their reserve. */
  const buildLeft = () => left() - SAVE_PUSH_RESERVE_MS;
  const date = dhakaDay(new Date(startMs));

  const result: BriefingJobResult = {
    date,
    farmers: 0,
    existing: 0,
    repushQueued: 0,
    repushed: 0,
    made: 0,
    ai: 0,
    rules: 0,
    aiRefused: 0,
    capped: 0,
    aiSkippedForTime: 0,
    saveConflicts: 0,
    pushed: 0,
    unpushed: 0,
    notStarted: 0,
    failed: 0,
  };

  let farmers: PushFarmer[];
  try {
    farmers = (await deps.listFarmers(date)).slice(0, MAX_FARMERS_PER_DAY);
  } catch {
    return result;
  }
  result.farmers = farmers.length;
  if (farmers.length === 0) return result;

  const existing = await deps.existingBriefings(
    farmers.map((f) => f.uid),
    date
  ).catch(() => null);
  if (!existing) {
    // Without knowing who already has one, a pass could spend AI on farmers
    // already done; the next pass tries again.
    result.aborted = true;
    result.notStarted = farmers.length;
    return result;
  }

  // Saved but not pushed first (the farmer is already waiting), then the new ones.
  const repush: Task[] = [];
  const fresh: Task[] = [];
  for (const farmer of farmers) {
    const had = existing.get(farmer.uid);
    if (!had) fresh.push({ kind: 'new', farmer });
    else if (!had.pushed && had.briefing && had.briefing.date === date) repush.push({ kind: 'repush', farmer, stored: had.briefing });
    else result.existing += 1;
  }
  result.repushQueued = repush.length;
  const queue: Task[] = [...repush, ...fresh];

  // Shared within the pass: one weather fetch per 0.1° cell, one bulletin.
  const feeds = new Map<string, Promise<unknown>>();
  const feedFor = (lat: number, lon: number): Promise<unknown> => {
    const key = locationKey(lat, lon);
    let p = feeds.get(key);
    if (!p) {
      const [la, lo] = key.split(',').map(Number);
      p = deps.fetchWeatherFeed(la, lo);
      feeds.set(key, p);
      p.catch(() => {}); // a failed cell stays failed for this pass
    }
    return p;
  };
  let bulletin: Promise<BulletinPayload> | null = null;
  const bulletinOnce = (): Promise<BulletinPayload> => {
    if (!bulletin) {
      bulletin = deps.getBulletin();
      bulletin.catch(() => {});
    }
    return bulletin;
  };

  // Guest or registered: looked up 100 new farmers at a time, when first needed.
  const freshUids = fresh.map((t) => t.farmer.uid);
  const freshIndex = new Map(freshUids.map((uid, i) => [uid, i] as const));
  const accountChunks = new Map<number, Promise<Map<string, boolean>>>();
  const isRegistered = (uid: string): Promise<boolean> => {
    const i = freshIndex.get(uid);
    if (i === undefined) return Promise.resolve(false);
    const chunk = Math.floor(i / ACCOUNT_CHUNK);
    let p = accountChunks.get(chunk);
    if (!p) {
      p = Promise.resolve()
        .then(() => deps.registeredAccounts(freshUids.slice(chunk * ACCOUNT_CHUNK, (chunk + 1) * ACCOUNT_CHUNK)))
        .catch(() => new Map<string, boolean>()); // any failure: guests (rule text)
      accountChunks.set(chunk, p);
    }
    return p.then((m) => m.get(uid) === true);
  };

  /** The farmer facts with today's whole-day weather and the price, inside the build time. Throws when the facts do not come. */
  const gatherFacts = async (uid: string): Promise<FarmerFacts> => {
    const factsMs = Math.min(FACTS_TIMEOUT_MS, buildLeft());
    if (factsMs < 300) throw new Error('no_time');
    const facts0 = await within(factsMs + 300, deps.loadFacts(uid, factsMs));

    // Today's weather (the day's highs, not dawn) and the price, waited for together.
    const loc = facts0.profile?.location;
    const crop = priceCropOf(facts0);
    const todayP: Promise<TodayFacts | null> =
      loc && isNum(loc.latitude) && isNum(loc.longitude)
        ? within(Math.min(WEATHER_WAIT_MS, Math.max(0, buildLeft())), feedFor(loc.latitude, loc.longitude)).then(
            (feed) => dayFactsFromFeed(feed),
            () => null
          )
        : Promise.resolve(null);
    const priceP: Promise<FarmerFacts['price']> = crop
      ? within(Math.min(BULLETIN_WAIT_MS, Math.max(0, buildLeft())), bulletinOnce()).then(
          (b) => priceFactsFromBulletin(b, crop, date),
          () => undefined
        )
      : Promise.resolve(undefined);
    const [today, price] = await Promise.all([todayP, priceP]);
    return withTodayFacts(facts0, today, price);
  };

  /** The rule briefing in `lang` from these facts; null if it cannot be made. */
  const ruleIn = (facts: FarmerFacts, lang: BriefingLang): Briefing | null => {
    try {
      const now = deps.now();
      return ruleBriefing(briefingFacts(facts, { lang, now }), lang, date, now);
    } catch {
      return null;
    }
  };

  /** Push (bounded by the hard limit), then mark it pushed. */
  const pushAndMark = async (uid: string, message: PushMessage): Promise<boolean> => {
    if (left() < MIN_PUSH_MS) return false;
    const pushMs = Math.min(PUSH_TIMEOUT_MS, left() - 500);
    const sent = await within(pushMs + 300, deps.sendPush(uid, message, pushMs)).catch(() => 0);
    if (sent <= 0) return false;
    const markMs = Math.min(MARK_TIMEOUT_MS, left() - 100);
    // A mark that fails or has no time left means a later pass pushes again (same tag: it replaces this one).
    if (markMs >= 100) await within(markMs + 200, deps.markPushed(uid, date, markMs)).catch(() => false);
    return true;
  };

  const makeBriefing = async (farmer: PushFarmer): Promise<void> => {
    const registeredP = isRegistered(farmer.uid);
    const facts = await gatherFacts(farmer.uid);
    const lang = briefingLangFor(facts, farmer.lang);
    const now = deps.now();
    const bf = briefingFacts(facts, { lang, now });

    // Guests (and unknown accounts) get the rule text; AI only for registered
    // farmers, under the cap, and only with time for the model AND the save and push.
    let briefing: Briefing | null = null;
    const registered = await within(Math.min(ACCOUNT_WAIT_MS, Math.max(0, buildLeft())), registeredP).catch(() => false);
    if (registered && deps.generate) {
      if (buildLeft() < AI_TIMEOUT_MS + 500) {
        result.aiSkippedForTime += 1;
      } else if (await deps.reserveAiBriefing(date).catch(() => false)) {
        try {
          const prompt = briefingPrompt(bf, lang);
          const out = await within(AI_TIMEOUT_MS + 500, deps.generate(prompt, AI_TIMEOUT_MS));
          briefing = acceptAiBriefing(out.raw, bf, lang, date, out.model, deps.now());
        } catch {
          briefing = null;
        }
        if (!briefing) result.aiRefused += 1;
      } else {
        result.capped += 1;
      }
    }
    if (!briefing) briefing = ruleBriefing(bf, lang, date, deps.now());

    // Saved only if no other pass made today's first; only the saver pushes.
    // A save that times out may still land: it is then `pushed: false`, and a later pass pushes it.
    const saveMs = Math.min(SAVE_TIMEOUT_MS, left() - MIN_PUSH_MS);
    const saved =
      saveMs >= 300 && (await within(saveMs + 300, deps.saveBriefing(farmer.uid, briefing, saveMs)).catch(() => false));
    if (!saved) {
      result.saveConflicts += 1;
      return;
    }
    result.made += 1;
    if (briefing.source === 'ai') result.ai += 1;
    else result.rules += 1;

    // Both languages attached: each phone keeps the one in its own language.
    const second = ruleIn(facts, otherLang(lang));
    const message = briefingPushMessage(farmer.uid, briefing, second ? { [second.lang]: second } : {});
    if (await pushAndMark(farmer.uid, message)) result.pushed += 1;
    else result.unpushed += 1;
  };

  const repushBriefing = async (farmer: PushFarmer, stored: Briefing): Promise<void> => {
    // The other language is rebuilt as rule text when there is time; else only the stored one goes.
    let second: Briefing | null = null;
    if (buildLeft() >= 1_000) {
      try {
        second = ruleIn(await gatherFacts(farmer.uid), otherLang(stored.lang));
      } catch {
        second = null;
      }
    }
    const message = briefingPushMessage(farmer.uid, stored, second ? { [second.lang]: second } : {});
    if (await pushAndMark(farmer.uid, message)) {
      result.pushed += 1;
      result.repushed += 1;
    } else {
      result.unpushed += 1;
    }
  };

  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      if (remaining() < MIN_FARMER_MS) return;
      const task = queue[next++];
      try {
        if (task.kind === 'repush') await repushBriefing(task.farmer, task.stored);
        else await makeBriefing(task.farmer);
      } catch {
        result.failed += 1;
      }
    }
  };
  const concurrency = Math.max(1, options.concurrency ?? JOB_CONCURRENCY);
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  result.notStarted = queue.length - next;
  return result;
};

/** The one log line of a pass: counts only. */
export const briefingJobSummary = (r: BriefingJobResult): string =>
  `[briefing-daily] ${r.date}: ${r.farmers} farmers, ${r.existing} already done, ` +
  `${r.repushed}/${r.repushQueued} re-pushed, ${r.made} made ` +
  `(${r.ai} ai, ${r.rules} rules; ${r.aiRefused} ai refused, ${r.capped} capped, ${r.aiSkippedForTime} no time for ai), ` +
  `${r.saveConflicts} save conflicts, ${r.pushed} pushed, ${r.unpushed} not pushed yet, ` +
  `${r.notStarted} left for the next pass, ${r.failed} failed${r.aborted ? ', aborted (existing check failed)' : ''}.`;

// ---------------------------------------------------------------------------
// Firestore (REST, service account)
// ---------------------------------------------------------------------------

export type AdminFetch = (path: string, init?: RequestInit) => Promise<Response>;

const seg = (value: string): string => encodeURIComponent(value);

/** Subscription rows read per pass, at most (5 phones per farmer x 1000 farmers). */
export const MAX_SUBSCRIPTION_ROWS = 5000;
const SUBSCRIPTION_PAGE = 300;

const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * Where today's list starts: a different first letter each day, the same all
 * day. Document ids begin with the farmer's random uid, so over 62 days the
 * start goes once round. Without it the farmers at the end of the list would be
 * the ones left out every single day once there are more than one run can serve.
 */
export const listStartFor = (date: string): string => {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  // 23 shares no factor with 62, so neighbouring days start far apart.
  return Number.isFinite(day) ? ID_CHARS[(day * 23) % ID_CHARS.length] : ID_CHARS[0];
};

/**
 * Distinct farmers in `push_subscriptions`, in document-name order (no index
 * needed), up to `cap`, starting at `listStartFor(date)` and going round. Only
 * `uid` and `lang` are read. A failed first page throws; a failed later page
 * keeps what was read.
 */
export const listPushFarmers = async (
  adminFetch: AdminFetch,
  cap: number = MAX_FARMERS_PER_DAY,
  date?: string
): Promise<PushFarmer[]> => {
  const farmers = new Map<string, PushFarmer>();
  const start = date ? firestoreDocumentName(`push_subscriptions/${listStartFor(date)}`) : null;
  let rowsRead = 0;
  let firstPage = true;

  /** Reads from `from` to `to` (both optional). False when a page failed. */
  const readPart = async (from: string | null, to: string | null): Promise<boolean> => {
    let cursor = from;
    let includeCursor = true;
    while (farmers.size < cap && rowsRead < MAX_SUBSCRIPTION_ROWS) {
      const limit = Math.min(SUBSCRIPTION_PAGE, MAX_SUBSCRIPTION_ROWS - rowsRead);
      let page: any[];
      try {
        const response = await adminFetch('/documents:runQuery', {
          method: 'POST',
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'push_subscriptions' }],
              select: { fields: [{ fieldPath: 'uid' }, { fieldPath: 'lang' }] },
              orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
              ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: includeCursor } } : {}),
              ...(to ? { endAt: { values: [{ referenceValue: to }], before: true } } : {}),
              limit,
            },
          }),
        });
        if (!response.ok) throw new Error(`subscriptions_${response.status}`);
        const rows: any = await response.json();
        page = Array.isArray(rows) ? rows.filter((row) => typeof row?.document?.name === 'string') : [];
      } catch (error) {
        if (firstPage) throw error;
        return false;
      }
      firstPage = false;
      rowsRead += page.length;
      for (const row of page) {
        const data = fromFirestoreDocument(row.document);
        const uid = typeof data.uid === 'string' ? data.uid : '';
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || farmers.has(uid)) continue;
        farmers.set(uid, { uid, lang: data.lang === 'en' ? 'en' : data.lang === 'bn' ? 'bn' : null });
        if (farmers.size >= cap) break;
      }
      if (page.length < limit) break;
      cursor = page[page.length - 1].document.name as string;
      includeCursor = false;
    }
    return true;
  };

  if ((await readPart(start, null)) && start) await readPart(null, start);
  return [...farmers.values()];
};

const BATCH_GET_SIZE = 100;

/**
 * Today's stored briefings of these farmers (`users/{uid}/briefings/{date}`,
 * batchGet, 100 at a time), by uid. A document without `pushed: false` counts
 * as pushed (briefings saved before the field existed were pushed then).
 * Null on any failure.
 */
export const findExistingBriefings = async (
  adminFetch: AdminFetch,
  uids: string[],
  date: string
): Promise<Map<string, ExistingBriefing> | null> => {
  const found = new Map<string, ExistingBriefing>();
  const byName = new Map<string, string>();
  for (const uid of uids) byName.set(firestoreDocumentName(`users/${uid}/briefings/${date}`), uid);
  const names = [...byName.keys()];
  try {
    for (let i = 0; i < names.length; i += BATCH_GET_SIZE) {
      const response = await adminFetch('/documents:batchGet', {
        method: 'POST',
        body: JSON.stringify({ documents: names.slice(i, i + BATCH_GET_SIZE) }),
      });
      if (!response.ok) return null;
      const rows: any = await response.json();
      if (!Array.isArray(rows)) return null;
      for (const row of rows) {
        const name = row?.found?.name;
        if (typeof name !== 'string' || !byName.has(name)) continue;
        const pushedField = row.found.fields?.pushed;
        found.set(byName.get(name)!, {
          pushed: !(pushedField && pushedField.booleanValue === false),
          briefing: fromFirestoreBriefing(row.found),
        });
      }
    }
  } catch {
    return null;
  }
  return found;
};

/**
 * Registered (non-guest) accounts among these uids, by the same rule the API
 * applies to a signed-in caller (`isGuestAccount` in auth.ts: Google or phone
 * sign-in, or a verified email address; never `@agri.local`, anonymous or an
 * unverified email). `lookup` gives the Firebase Auth records
 * (`lookupAuthAccounts`); a uid without a record, or a disabled account, is a
 * guest. A failed lookup throws, and the caller treats everyone as a guest.
 */
export const registeredAccountsFrom = async (
  lookup: (uids: string[]) => Promise<Map<string, any>>,
  uids: string[]
): Promise<Map<string, boolean>> => {
  const records = await lookup(uids);
  const out = new Map<string, boolean>();
  for (const uid of uids) {
    const record = records.get(uid);
    out.set(uid, !!record && record.disabled !== true && !isGuestAccount(record));
  }
  return out;
};

/**
 * Count one AI briefing on `briefing_usage/{date}` (server only; the rules deny
 * clients) and say whether it is within the cap. Fails closed: when the
 * counter cannot be reached, no AI is used (the rule text costs nothing).
 */
export const createAiReserver = (adminFetch: AdminFetch, cap: number) => {
  let exhaustedDay: string | null = null;
  return async (date: string): Promise<boolean> => {
    if (cap <= 0 || exhaustedDay === date) return false;
    try {
      const response = await adminFetch('/documents:commit', {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              update: { name: firestoreDocumentName(`briefing_usage/${date}`), fields: {} },
              updateMask: { fieldPaths: [] },
              updateTransforms: [
                { fieldPath: 'aiBriefings', increment: { integerValue: '1' } },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      if (!response.ok) return false;
      const data: any = await response.json();
      const count = Number(data?.writeResults?.[0]?.transformResults?.[0]?.integerValue);
      if (!Number.isFinite(count)) return false;
      if (count > cap) {
        exhaustedDay = date;
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };
};

/**
 * The briefing as Firestore REST fields, plus the job's own `pushed` flag
 * when given. `fromFirestoreBriefing` reads only the briefing's own fields, so
 * the extra one is ignored by every reader.
 */
export const briefingFields = (briefing: Briefing, extra: { pushed?: boolean } = {}): Record<string, unknown> => {
  const stored: Record<string, unknown> = { ...toFirestoreBriefing(briefing) };
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stored)) {
    if (value === undefined) continue;
    if (value instanceof Date) fields[key] = { timestampValue: value.toISOString() };
    else fields[key] = toFirestoreValue(value);
  }
  if (typeof extra.pushed === 'boolean') fields.pushed = { booleanValue: extra.pushed };
  return fields;
};

/**
 * Saves `users/{uid}/briefings/{date}` only if it does not exist yet, as not
 * pushed yet (`pushed: false`). False when it exists, on failure, or when
 * `timeoutMs` runs out.
 */
export const saveBriefingIfAbsent = async (
  adminFetch: AdminFetch,
  uid: string,
  briefing: Briefing,
  timeoutMs?: number
): Promise<boolean> => {
  try {
    const response = await adminFetch(
      `/documents/users/${seg(uid)}/briefings/${seg(briefing.date)}?currentDocument.exists=false`,
      {
        method: 'PATCH',
        body: JSON.stringify({ fields: briefingFields(briefing, { pushed: false }) }),
        ...(timeoutMs !== undefined ? { signal: AbortSignal.timeout(Math.max(1, timeoutMs)) } : {}),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
};

/** Sets `pushed: true` on an existing `users/{uid}/briefings/{date}` (that one field only). False on failure. */
export const markBriefingPushed = async (
  adminFetch: AdminFetch,
  uid: string,
  date: string,
  timeoutMs?: number
): Promise<boolean> => {
  try {
    const response = await adminFetch(
      `/documents/users/${seg(uid)}/briefings/${seg(date)}?updateMask.fieldPaths=pushed&currentDocument.exists=true`,
      {
        method: 'PATCH',
        body: JSON.stringify({ fields: { pushed: { booleanValue: true } } }),
        ...(timeoutMs !== undefined ? { signal: AbortSignal.timeout(Math.max(1, timeoutMs)) } : {}),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// The endpoint (POST /api/briefing): stored, else rule-built now. Never AI.
// ---------------------------------------------------------------------------

/** Request body limit. */
export const MAX_BRIEFING_REQUEST_BYTES = 4 * 1024;
export const ENDPOINT_FACTS_TIMEOUT_MS = 3_000;
export const ENDPOINT_WEATHER_WAIT_MS = 3_000;
export const ENDPOINT_BULLETIN_WAIT_MS = 2_000;

export interface BriefingRequest {
  lang: BriefingLang;
  location: { lat: number; lon: number } | null;
  /** The phone's own reading, already checked; null when absent or not usable (never a 400). */
  today: TodayReading | null;
}

export type BriefingRequestCheck = { ok: true; value: BriefingRequest } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Checks the body: `{ lang, location?, today? }`, at most 4 KB. A bad `today` is ignored, as in /api/assistant. */
export const validateBriefingRequest = (raw: string, nowMs: number): BriefingRequestCheck => {
  if (new TextEncoder().encode(raw).length > MAX_BRIEFING_REQUEST_BYTES) return { ok: false, error: 'Request is too large.' };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON.' };
  }
  if (!isObject(body)) return { ok: false, error: 'Invalid request.' };
  if (body.lang !== 'bn' && body.lang !== 'en') return { ok: false, error: 'Invalid language.' };
  let location: BriefingRequest['location'] = null;
  if (body.location !== undefined && body.location !== null) {
    const loc = body.location;
    if (!isObject(loc) || !isNum(loc.lat) || !isNum(loc.lon) || Math.abs(loc.lat) > 90 || Math.abs(loc.lon) > 180) {
      return { ok: false, error: 'Invalid location.' };
    }
    location = { lat: roundCoord(loc.lat), lon: roundCoord(loc.lon) };
  }
  return { ok: true, value: { lang: body.lang, location, today: validateTodayReading(body.today, nowMs) } };
};

export interface EndpointDeps {
  now: () => Date;
  /** Today's stored briefing, or null (missing, unreadable or invalid). */
  readStored: (uid: string, date: string) => Promise<Briefing | null>;
  loadFacts: (uid: string, timeoutMs: number) => Promise<FarmerFacts>;
  fetchWeatherFeed: (lat: number, lon: number) => Promise<unknown>;
  getBulletin: () => Promise<BulletinPayload>;
}

/**
 * Today's stored briefing when it is in the asked language; else a rule-built
 * one made now from the farmer facts and today's weather (the phone's own
 * reading when valid, else the feed for the request or profile location).
 * Not saved, so the morning job can still make the real one.
 */
export const briefingForRequest = async (
  deps: EndpointDeps,
  uid: string,
  req: BriefingRequest
): Promise<{ briefing: Briefing; stored: boolean }> => {
  const now = deps.now();
  const date = dhakaDay(now);
  const stored = await deps.readStored(uid, date).catch(() => null);
  if (stored && stored.lang === req.lang && stored.date === date) return { briefing: stored, stored: true };

  const bulletinP = deps.getBulletin();
  bulletinP.catch(() => {});
  const facts0 = await deps.loadFacts(uid, ENDPOINT_FACTS_TIMEOUT_MS).catch((): FarmerFacts => ({ today: date }));

  let today: TodayFacts | null = null;
  if (req.today) {
    today = todayFactsFromReading(req.today);
  } else {
    const profileLoc = facts0.profile?.location;
    const point =
      req.location ??
      (profileLoc && isNum(profileLoc.latitude) && isNum(profileLoc.longitude)
        ? { lat: roundCoord(profileLoc.latitude), lon: roundCoord(profileLoc.longitude) }
        : null);
    if (point) {
      try {
        today = todayFactsFromFeed(await within(ENDPOINT_WEATHER_WAIT_MS, deps.fetchWeatherFeed(point.lat, point.lon)));
      } catch {
        today = null;
      }
    }
  }

  let price: FarmerFacts['price'] = undefined;
  const crop = priceCropOf(facts0);
  if (crop) {
    try {
      price = priceFactsFromBulletin(await within(ENDPOINT_BULLETIN_WAIT_MS, bulletinP), crop, date);
    } catch {
      price = undefined;
    }
  }

  const facts = withTodayFacts(facts0, today, price);
  const bf = briefingFacts(facts, { lang: req.lang, now });
  return { briefing: ruleBriefing(bf, req.lang, date, now), stored: false };
};

/** Reads `users/{uid}/briefings/{date}`; a bad document reads as null. */
export const readStoredBriefing = async (adminFetch: AdminFetch, uid: string, date: string): Promise<Briefing | null> => {
  try {
    const response = await adminFetch(`/documents/users/${seg(uid)}/briefings/${seg(date)}`);
    if (!response.ok) return null;
    return fromFirestoreBriefing(fromFirestoreDocument(await response.json()));
  } catch {
    return null;
  }
};
