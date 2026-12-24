/**
 * Minting Live API session tokens (live video and live voice).
 *
 * A Live session is the most expensive thing the app does, and the token
 * endpoint used to hand one to any signed-in account behind nothing but a
 * per-IP rate limit: no daily allowance, any Live model, and the default
 * 30-minute lifetime. Every token is now
 *
 *   - counted against the account's daily allowance, and against a separate,
 *     tighter daily count of live sessions;
 *   - locked to the Live model the app asked for, from an allow-list;
 *   - limited to a session of `AI_LIVE_SESSION_MINUTES` (default 15): Gemini
 *     rejects messages on the session after the token's `expireTime`;
 *   - locked to a server-built system instruction, the server's tool list
 *     (Phase 12: `LIVE_TOOL_DECLARATIONS`, run by `/api/live-tool`), the
 *     response modality, the voice and context window compression, so the
 *     browser cannot open the WebSocket with its own instructions or tools and
 *     a video session is not cut off after about two minutes. Session
 *     resumption is left unlocked so the browser can pass a resume handle. The
 *     request body carries only small validated inputs (see
 *     `parseLiveTokenRequest`).
 *
 * How the lock works (@google/genai `Tokens.create`): every field set in
 * `liveConnectConstraints.config` becomes part of the token's `fieldMask`
 * (`getFieldMasks`, case "lockAdditionalFields is an empty array" and the
 * non-empty case in `convertBidiSetupToTokenSetup`). Fields named in
 * `lockAdditionalFields` are added to the mask even when they are not set, so
 * `['tools']` locks the tool list to "none" when no tools are set. With tools
 * set, the SDK's mask for them is `tools.0` (it walks one level into the
 * array); `lockAdditionalFields: ['tools']` keeps the whole `tools` path in
 * the mask as well, so the list is locked to exactly the server's either way.
 * If Gemini refuses that token as INVALID_ARGUMENT, `issueLiveToken` mints
 * again without tools (see `MINT_VARIANTS`). The SDK's `LiveConnectConfig` has
 * no `safetySettings` field, so a Live session has no per-session safety
 * setting to lock; the server-side safety rules travel in the locked system
 * instruction instead (see `live-instructions.ts`).
 *
 * Shared by the Netlify function and the Express dev server.
 */

import { buildLiveSystemInstruction, type LiveKind, type LiveMode } from './live-instructions.ts';
import { liveContextWindowCompression } from './live-session-config.ts';
import { liveToolsConfig } from './live-tools.ts';
import type { GuestAddressResult } from './shared-limit.ts';
import { formatFarmerContext, loadFarmerFacts, type FarmerContextDeps, type FarmerFacts } from './farmer-context.ts';
import {
  countAiUsageToday,
  dailyAiLimit,
  dailyLimitMessage,
  dailyLiveSessionLimit,
  getUserPlan,
  incrementAdminCounter,
  liveUsageDocPath,
  recordAiUsage,
  utcDayNumber,
  type AdminFetchLike,
} from './usage-quota.ts';

/**
 * Live models a token may be locked to (`AI_LIVE_MODELS`, comma-separated).
 * Read on each call: the Express server loads `.env` after its imports run.
 */
export const liveModels = (): string[] => {
  const list = (process.env.AI_LIVE_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => /^gemini-[a-z0-9.\-]+$/i.test(m));
  return list.length
    ? Array.from(new Set(list))
    : ['gemini-3.8-live', 'gemini-3.8-live-extended-thinking'];
};

/** How long one live session may run, in minutes (1–60, default 15). */
export const liveSessionMinutes = (): number => {
  // Blank means not set: `Number('')` is 0, which would end every session after a minute.
  const value = Number(process.env.AI_LIVE_SESSION_MINUTES?.trim() || NaN);
  if (!Number.isFinite(value)) return 15;
  return Math.min(60, Math.max(1, Math.trunc(value)));
};

/** A new session must start within this long of the token being minted. */
const NEW_SESSION_WINDOW_MS = 60_000;

export type LiveLang = 'bn' | 'en';
export type LiveThinkingLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export const MAX_FARM_CONTEXT_CHARS = 4000;
export const MAX_LOCATION_CHARS = 120;
export const MAX_DIAGNOSIS_CHARS = 400;

export interface LiveTokenRequest {
  kind: LiveKind;
  mode: LiveMode;
  lang: LiveLang;
  thinkingLevel: LiveThinkingLevel;
  locationContext: string;
  diagnosisContext: string;
  farmContext: string;
  /** The model the caller asked for (empty = the first allowed model). */
  model: string;
  /**
   * False when the caller asks for a session without tools (body `tools: false`):
   * the client retries a failed first connect this way, in case Gemini accepts
   * the tool lock at mint time but refuses it on the WebSocket. Only exactly
   * `false` counts; any other value (e.g. an old client's tool list) is ignored.
   * The body can only turn tools off, never choose them.
   */
  tools: boolean;
  /**
   * True when the body says `retry: true` together with `tools: false`: the
   * client's one tools-off retry after a first connect that failed before any
   * server message. Such a mint is not charged as a new live session, up to
   * `MAX_UNCHARGED_LIVE_RETRIES` a day (see `issueLiveToken`). `retry: true`
   * without `tools: false` is ignored (the mint is charged as usual).
   */
  retry: boolean;
}

/** `AI_LIVE_TOOLS` = off / 0 / false: no Live token carries tools (kill switch; default on). Read on each call. */
export const liveToolsEnabled = (): boolean =>
  !/^(off|0|false|no)$/i.test(String(process.env.AI_LIVE_TOOLS ?? '').trim());

export type LiveTokenResult =
  /** `tools`: the token carries the server's tool list (false after the no-tools fallback). */
  | { ok: true; token: string; expireTime: string; model: string; tools: boolean }
  | { ok: false; status: number; error: string; code: string };

const MESSAGES: Record<string, { en: string; bn: string }> = {
  LIVE_RATE_LIMITED: {
    en: 'Too many guest AI requests from this connection. Please sign in, or try again in an hour.',
    bn: 'এই সংযোগ থেকে অতিথি হিসেবে অনেক অনুরোধ এসেছে। অ্যাকাউন্টে ঢুকুন, অথবা এক ঘণ্টা পরে আবার চেষ্টা করুন।',
  },
  LIVE_BAD_REQUEST: {
    en: 'The live session request was not valid. Please reload the app and try again.',
    bn: 'লাইভ সেশনের অনুরোধটি সঠিক ছিল না। অ্যাপটি রিলোড করে আবার চেষ্টা করুন।',
  },
  LIVE_MODEL_UNAVAILABLE: {
    en: 'That live model is not available.',
    bn: 'এই লাইভ মডেলটি এখন পাওয়া যাচ্ছে না।',
  },
  LIVE_BUSY: {
    en: 'The AI service is busy. Please try again in a moment.',
    bn: 'এআই সেবা এখন ব্যস্ত। কিছুক্ষণ পরে আবার চেষ্টা করুন।',
  },
  daily_capacity: {
    en: "The app's AI limit for today is used up, please try again tomorrow.",
    bn: 'আজকের এআই সীমা শেষ, কাল আবার চেষ্টা করুন।',
  },
  LIVE_SESSIONS_LIMIT: {
    en: "You have used all of today's live sessions. Photo diagnosis and chat still work; live video resets tomorrow.",
    bn: 'আজকের লাইভ সেশনের সীমা শেষ। ছবি দিয়ে রোগ নির্ণয় ও চ্যাট চালু আছে; লাইভ কাল আবার পাবেন।',
  },
  LIVE_FAILED: {
    en: 'Could not start the live session. Please try again.',
    bn: 'লাইভ সেশন শুরু করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
  },
};

/** A friendly, generic message for a live-token error code, in the caller's language. */
export const liveTokenMessage = (code: string, lang: unknown): string => {
  const entry = MESSAGES[code] || MESSAGES.LIVE_FAILED;
  return lang === 'bn' ? entry.bn : entry.en;
};

/** Strip control characters and quote marks, collapse spaces, cap the length. */
const cleanLine = (value: unknown, max: number): string =>
  typeof value === 'string'
    ? value
        .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
        .replace(/["`]/g, "'")
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';

/**
 * Multi-line text from the app (farm memory). Control characters go, blank-line
 * runs collapse, the block markers the instruction uses are removed so the
 * text cannot close its own block, and the length is capped.
 */
const cleanBlock = (value: unknown, max: number): string =>
  typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        .replace(/[^\P{Cc}\n\t]/gu, '')
        .replace(/[\p{Zl}\p{Zp}]/gu, '')
        .replace(/(?:BEGIN|END)\s+FARM\s+CONTEXT/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, max)
    : '';

const KINDS: LiveKind[] = ['video', 'voice'];
const MODES: LiveMode[] = ['quick', 'deep'];
const LANGS: LiveLang[] = ['bn', 'en'];
const LEVELS: LiveThinkingLevel[] = ['LOW', 'MEDIUM', 'HIGH'];

export type ParsedLiveTokenRequest =
  | { ok: true; value: LiveTokenRequest }
  | { ok: false; status: number; error: string; code: string };

/**
 * Validate the token request body. Anything outside the allow-lists is
 * rejected; free text is cleaned and capped. No instruction text, tool or
 * safety setting is ever read from the body.
 */
export const parseLiveTokenRequest = (body: unknown): ParsedLiveTokenRequest => {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const lang = input.lang === undefined ? 'bn' : input.lang;
  const bad = (): ParsedLiveTokenRequest => ({
    ok: false,
    status: 400,
    code: 'LIVE_BAD_REQUEST',
    error: liveTokenMessage('LIVE_BAD_REQUEST', lang),
  });

  if (!LANGS.includes(lang as LiveLang)) return bad();
  if (!KINDS.includes(input.kind as LiveKind)) return bad();
  const mode = input.mode === undefined ? 'quick' : input.mode;
  if (!MODES.includes(mode as LiveMode)) return bad();
  const level = input.thinkingLevel === undefined ? 'LOW' : input.thinkingLevel;
  if (!LEVELS.includes(level as LiveThinkingLevel)) return bad();
  if (input.model !== undefined && typeof input.model !== 'string') return bad();

  return {
    ok: true,
    value: {
      kind: input.kind as LiveKind,
      mode: mode as LiveMode,
      lang: lang as LiveLang,
      thinkingLevel: level as LiveThinkingLevel,
      locationContext: cleanLine(input.locationContext, MAX_LOCATION_CHARS) || 'Bangladesh',
      diagnosisContext: cleanLine(input.diagnosisContext, MAX_DIAGNOSIS_CHARS),
      farmContext: cleanBlock(input.farmContext, MAX_FARM_CONTEXT_CHARS),
      model: typeof input.model === 'string' ? input.model.trim() : '',
      tools: input.tools !== false,
      retry: input.retry === true && input.tools === false,
    },
  };
};

// ---------------------------------------------------------------------------
// Farm context from the server (Phase 12)
// ---------------------------------------------------------------------------

/** Server-side farmer facts get this long; then the client's `farmContext` is used. */
export const LIVE_FACTS_TIMEOUT_MS = 2_500;

/** A value that says something: not null, not an empty list, not an object of only empty values. */
const filled = (value: unknown): boolean => {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).some(filled);
  return true;
};

/**
 * True when the facts say anything about this farmer: a profile field, a
 * season, money, plots, tasks, crop checks or remembered facts. A farmer with
 * nothing saved on the server (or a read that failed) is not "known", so the
 * client's own farm text is used instead. The profile's app language alone is
 * not a fact about the farm (the request already carries the language).
 */
export const hasFarmerFacts = (facts: FarmerFacts | null | undefined): boolean =>
  !!facts &&
  (filled(facts.profile ? { ...facts.profile, lang: null } : null) ||
    filled(facts.season) ||
    filled(facts.money) ||
    (facts.plots?.count ?? 0) > 0 ||
    filled(facts.tasks) ||
    filled(facts.diagnoses) ||
    filled(facts.recovery) ||
    filled(facts.memory));

/**
 * The farm context the server builds for the token: `loadFarmerFacts` +
 * `formatFarmerContext` (profile, today's advice, season, money, tasks, area,
 * remembered facts ...; farmer-typed text is quoted there), capped like the
 * client's text. '' when the facts could not be read or say nothing, so the
 * caller falls back to the client's `farmContext`. Never throws.
 */
export const serverFarmContext = async (
  uid: string,
  lang: LiveLang,
  deps: Pick<FarmerContextDeps, 'adminFetch' | 'now'> & { timeoutMs?: number; maxChars?: number }
): Promise<string> => {
  try {
    const facts = await loadFarmerFacts(uid, {
      adminFetch: deps.adminFetch,
      ...(deps.now ? { now: deps.now } : {}),
      timeoutMs: deps.timeoutMs ?? LIVE_FACTS_TIMEOUT_MS,
    });
    if (!hasFarmerFacts(facts)) return '';
    const max = Math.max(200, Math.min(MAX_FARM_CONTEXT_CHARS, Math.trunc(deps.maxChars ?? MAX_FARM_CONTEXT_CHARS)));
    return cleanBlock(formatFarmerContext(facts, lang, { maxChars: max }), max);
  } catch {
    return '';
  }
};

/** The client's weather section is kept to this many characters next to the server facts. */
export const MAX_CLIENT_WEATHER_CHARS = 1200;

/**
 * The "TODAY'S WEATHER" section of the client's farm-memory block
 * (`src/utils/farmMemory.ts`): its header line and the "- " lines under it,
 * capped. '' when the client sent none. The server facts carry no weather
 * (`loadFarmerFacts` reads records only), so this is what keeps today's
 * numbers in the instruction when the server block replaces the client's.
 */
export const clientWeatherSection = (farmContext: string): string => {
  const match = /^TODAY'S WEATHER[^\n]*\n(?:- [^\n]*(?:\n|$))+/m.exec(farmContext || '');
  if (!match) return '';
  const text = match[0].trim();
  if (text.length <= MAX_CLIENT_WEATHER_CHARS) return text;
  // Whole lines only.
  const cut = text.slice(0, MAX_CLIENT_WEATHER_CHARS);
  return cut.slice(0, Math.max(0, cut.lastIndexOf('\n'))).trim();
};

/**
 * The farm context the token carries: the server facts block plus the
 * client's weather section when the server has facts, otherwise the client's
 * whole block. Never longer than `MAX_FARM_CONTEXT_CHARS`.
 */
export const mergeFarmContext = (serverBlock: string, clientBlock: string): string => {
  const weather = clientWeatherSection(clientBlock);
  // The loader was asked for a block that leaves room for the weather; a longer one is cut to fit.
  const server = cleanBlock(serverBlock, MAX_FARM_CONTEXT_CHARS - (weather ? weather.length + 2 : 0));
  if (!server) return clientBlock;
  return weather ? `${server}\n\n${weather}` : server;
};

export interface IssueLiveTokenOptions {
  /**
   * The server-built farm context for this uid (`serverFarmContext`), at most
   * `maxChars` long (room is left for the client's weather section). It
   * replaces the client's `farmContext` except that section; when it is empty
   * or fails, the client's whole text is used.
   */
  loadFarmContext?: (lang: LiveLang, maxChars: number) => Promise<string>;
  /**
   * Count one uncharged tools-off retry for this uid today and say whether it
   * is within `MAX_UNCHARGED_LIVE_RETRIES` (`reserveLiveRetry`). Missing, false
   * or failing: the retry is charged like any other session.
   */
  reserveRetry?: () => Promise<boolean>;
  /**
   * Charge this session to the app-wide daily cap; false when the cap is used up.
   * Called last, after the caller's own allowance was recorded and counted again,
   * so refused requests can never use up the whole app's budget.
   */
  chargeApp?: () => Promise<boolean>;
  /** Count a guest's session against its address (`countGuestAddress`), just before the app-wide cap. */
  countAddress?: () => Promise<GuestAddressResult>;
  /** Is the guest's address already full (`guestAddressFull`)? Asked before the farmer's session is counted. */
  addressFull?: () => Promise<boolean>;
}

/** Uncharged tools-off retry tokens per account per UTC day. */
export const MAX_UNCHARGED_LIVE_RETRIES = 2;

/**
 * Count one uncharged retry on the server-only `liveUsage/{uid}_{day}`
 * counter. True only when the new count is within the cap; false when it is
 * over or the counter cannot be reached (fails closed: the retry is then
 * charged as a normal session).
 */
export const reserveLiveRetry = async (uid: string, deps: { adminFetch: AdminFetchLike; now?: () => Date }): Promise<boolean> => {
  const count = await incrementAdminCounter(deps.adminFetch, liveUsageDocPath(uid, deps.now ? deps.now() : new Date()), 'retries');
  return count !== null && count <= MAX_UNCHARGED_LIVE_RETRIES;
};

/**
 * The params for `authTokens.create`. Fields set in
 * `liveConnectConstraints.config` are locked: the client cannot change them.
 * `config.tools` is the server's tool list (`LIVE_TOOL_DECLARATIONS`), and
 * `lockAdditionalFields: ['tools']` keeps the whole `tools` field in the mask,
 * so the browser can neither add nor drop a tool. `tools: false` builds the
 * token with no tools at all (the field stays locked, to "none"), and the
 * instruction then leaves out the tools block.
 *
 * `contextWindowCompression` is locked too, so a session with video is always
 * compressed (otherwise Google ends it after about two minutes). Nothing about
 * `sessionResumption` is set or locked: the browser passes its resume `handle`
 * there when it reconnects, and a locked field would block that.
 * `lockCompression: false` builds the same token without the compression lock;
 * `issueLiveToken` uses it once if Gemini refuses the locked field.
 */
export const buildLiveTokenParams = (
  request: LiveTokenRequest,
  model: string,
  times: { expireTime: string; newSessionExpireTime: string },
  options: { lockCompression?: boolean; tools?: boolean } = {}
) => {
  const withTools = options.tools !== false;
  const config: Record<string, unknown> = {
    responseModalities: ['AUDIO'],
    speechConfig: {
      voiceConfig: { prebuiltVoiceConfig: { voiceName: request.lang === 'bn' ? 'Kore' : 'Zephyr' } },
    },
    systemInstruction: buildLiveSystemInstruction({
      kind: request.kind,
      mode: request.mode,
      locationContext: request.locationContext,
      diagnosisContext: request.diagnosisContext,
      farmContext: request.farmContext,
      tools: withTools,
    }),
  };
  if (withTools) config.tools = liveToolsConfig();
  if (options.lockCompression !== false) {
    config.contextWindowCompression = liveContextWindowCompression();
  }
  // Only the extended-thinking model accepts a thinking level.
  if (/thinking/i.test(model)) {
    config.thinkingConfig = { thinkingLevel: request.kind === 'voice' ? 'LOW' : request.thinkingLevel };
  }
  return {
    config: {
      uses: 1,
      expireTime: times.expireTime,
      newSessionExpireTime: times.newSessionExpireTime,
      liveConnectConstraints: { model, config },
      lockAdditionalFields: ['tools'],
    },
  };
};

/** True for a Gemini "bad request" (HTTP 400 / INVALID_ARGUMENT) error. */
const isInvalidArgumentError = (err: any): boolean =>
  err?.status === 400 || err?.code === 400 || /INVALID_ARGUMENT|invalid argument|field.?mask/i.test(String(err?.message || ''));

/**
 * The tokens `issueLiveToken` tries, in order, each only after Gemini refused
 * the one before as INVALID_ARGUMENT. Neither the tool lock nor the
 * compression lock is covered by Google's token docs, and a refusal does not
 * say which field it was, so the order keeps the most important lock longest:
 *
 *   1. tools + compression   (the normal token)
 *   2. compression only      (tools refused: the session works as before Phase 12)
 *   3. tools only            (2 was refused too, so compression is what Gemini refuses)
 *   4. neither               (both refused)
 *
 * Losing compression cuts a video session at about two minutes, so tools go
 * first. What a success shows is remembered for this server instance, per
 * model, but only after `LOCK_REFUSALS_TO_REMEMBER` refusals of the same lock
 * in a row (a one-off 400 is not remembered), and only for `LOCK_MEMORY_MS`:
 * then the lock is tried again. A mint that succeeds with the lock clears its
 * count. So a lock one model refuses never turns tools or compression off for
 * the other model, and a refused lock costs a few extra calls per instance
 * per 10 minutes, not one per session.
 */
interface MintVariant {
  tools: boolean;
  compression: boolean;
}
const MINT_VARIANTS: MintVariant[] = [
  { tools: true, compression: true },
  { tools: false, compression: true },
  { tools: true, compression: false },
  { tools: false, compression: false },
];

type LockName = 'tools' | 'compression';
/** Refusals of the same lock in a row (per model) before the instance skips it. */
export const LOCK_REFUSALS_TO_REMEMBER = 2;
/** How long a remembered refusal skips the lock. */
export const LOCK_MEMORY_MS = 10 * 60_000;

interface LockMemory {
  /** Consecutive mints that showed this lock refused. */
  strikes: number;
  /** While `Date.now()` is before this, the lock is skipped (0: not skipped). */
  skipUntil: number;
}
const refusedLocks = new Map<string, Record<LockName, LockMemory>>();

const lockMemory = (model: string): Record<LockName, LockMemory> => {
  let entry = refusedLocks.get(model);
  if (!entry) {
    entry = { tools: { strikes: 0, skipUntil: 0 }, compression: { strikes: 0, skipUntil: 0 } };
    refusedLocks.set(model, entry);
  }
  return entry;
};

/** Whether this instance currently skips `lock` for `model`. An expired skip is forgotten. */
const lockSkipped = (model: string, lock: LockName, now: number): boolean => {
  const memory = lockMemory(model)[lock];
  if (memory.skipUntil === 0) return false;
  if (now < memory.skipUntil) return true;
  memory.skipUntil = 0;
  memory.strikes = 0;
  return false;
};

/** Forget what this instance learned about refused locks (tests). */
export const __resetLiveTokenLocksForTests = (): void => {
  refusedLocks.clear();
};

/**
 * Learn from one mint: which lock a success after refusals shows Gemini
 * refused (the other lock the same, this one dropped), and which locks the
 * minted token carried (those are accepted, so their count starts again).
 */
const learnFrom = (model: string, ok: MintVariant, refused: MintVariant[], now: number): void => {
  const memory = lockMemory(model);
  const shown: Record<LockName, boolean> = { tools: false, compression: false };
  for (const r of refused) {
    if (r.compression === ok.compression && r.tools && !ok.tools) shown.tools = true;
    if (r.tools === ok.tools && r.compression && !ok.compression) shown.compression = true;
  }
  for (const lock of ['tools', 'compression'] as LockName[]) {
    if (ok[lock]) {
      memory[lock].strikes = 0;
      continue;
    }
    if (!shown[lock]) continue;
    memory[lock].strikes += 1;
    if (memory[lock].strikes >= LOCK_REFUSALS_TO_REMEMBER && memory[lock].skipUntil === 0) {
      memory[lock].skipUntil = now + LOCK_MEMORY_MS;
      console.warn(
        `[live-token] Gemini refused the ${lock} lock for ${model} ${memory[lock].strikes} times in a row; ` +
          `this instance mints ${model} tokens without it for ${Math.round(LOCK_MEMORY_MS / 60_000)} minutes.`
      );
    }
  }
};

/**
 * Check the account's allowance, count the session, and mint a single-use
 * token locked to one Live model and to a server-built configuration. Errors
 * from the Gemini token service are thrown so each caller can log them and
 * return a generic message.
 */
export const issueLiveToken = async (
  client: { authTokens: { create: (params: any) => Promise<any> } },
  uid: string,
  idToken: string,
  body: unknown,
  isGuest: boolean,
  options: IssueLiveTokenOptions = {}
): Promise<LiveTokenResult> => {
  const parsed = parseLiveTokenRequest(body);
  if (parsed.ok === false) return parsed;
  const parsedRequest = parsed.value;
  const lang = parsedRequest.lang;

  const allowed = liveModels();
  if (parsedRequest.model && !allowed.includes(parsedRequest.model)) {
    return { ok: false, status: 400, code: 'LIVE_MODEL_UNAVAILABLE', error: liveTokenMessage('LIVE_MODEL_UNAVAILABLE', lang) };
  }
  const model = parsedRequest.model || allowed[0];

  // The server's farmer facts load in parallel with the allowance checks (a
  // 2.5 s budget inside `serverFarmContext`); the client's text is the fallback.
  // Room is left for the client's weather section, which is kept next to them.
  const weather = clientWeatherSection(parsedRequest.farmContext);
  const serverMaxChars = MAX_FARM_CONTEXT_CHARS - (weather ? weather.length + 2 : 0);
  const farmContextPromise: Promise<string> = options.loadFarmContext
    ? options.loadFarmContext(lang, serverMaxChars).then(
        (text) => (typeof text === 'string' ? text : ''),
        () => ''
      )
    : Promise.resolve('');

  const busy = (): LiveTokenResult => ({
    ok: false,
    status: 503,
    code: 'LIVE_BUSY',
    error: liveTokenMessage('LIVE_BUSY', lang),
  });

  const dayNumber = utcDayNumber();
  const plan = await getUserPlan(uid, idToken, isGuest);
  const [used, liveUsed] = await Promise.all([
    countAiUsageToday(uid, idToken, dayNumber),
    countAiUsageToday(uid, idToken, dayNumber, 'live'),
  ]);
  if (used === null || liveUsed === null) return busy();

  // The client's one tools-off retry (body `retry: true` + `tools: false`)
  // replaces a session that failed before Gemini sent anything, so it is not
  // charged again: only when the account already started a session today and
  // the server-only retry counter is within its small daily cap. Otherwise it
  // goes through the checks and is charged like any session.
  const unchargedRetry =
    parsedRequest.retry && liveUsed >= 1 && !!options.reserveRetry && (await options.reserveRetry().catch(() => false)) === true;

  if (!unchargedRetry) {
    if (used >= dailyAiLimit(plan)) {
      return { ok: false, status: 429, code: 'LIVE_DAILY_LIMIT', error: dailyLimitMessage(plan) };
    }
    if (liveUsed >= dailyLiveSessionLimit(plan)) {
      return { ok: false, status: 429, code: 'LIVE_SESSIONS_LIMIT', error: liveTokenMessage('LIVE_SESSIONS_LIMIT', lang) };
    }

    if (options.addressFull && (await options.addressFull())) {
      return { ok: false, status: 429, code: 'LIVE_RATE_LIMITED', error: liveTokenMessage('LIVE_RATE_LIMITED', lang) };
    }

    // The session is counted before the token exists, so a token is never
    // handed out without a record of it. Until the Firestore rules that accept
    // `live` events are deployed, that write is refused; it is then recorded as
    // `audio`, so the session still counts against the overall allowance.
    const recorded =
      (await recordAiUsage(uid, idToken, dayNumber, 'live')) ||
      (await recordAiUsage(uid, idToken, dayNumber, 'audio'));
    if (!recorded) return busy();

    // Counted again after the write: requests sent at the same moment all pass
    // the check above, before any of them was recorded.
    const [usedNow, liveNow] = await Promise.all([
      countAiUsageToday(uid, idToken, dayNumber),
      countAiUsageToday(uid, idToken, dayNumber, 'live'),
    ]);
    if (usedNow === null || liveNow === null) return busy();
    if (usedNow > dailyAiLimit(plan)) {
      return { ok: false, status: 429, code: 'LIVE_DAILY_LIMIT', error: dailyLimitMessage(plan) };
    }
    if (liveNow > dailyLiveSessionLimit(plan)) {
      return { ok: false, status: 429, code: 'LIVE_SESSIONS_LIMIT', error: liveTokenMessage('LIVE_SESSIONS_LIMIT', lang) };
    }
  }

  const address = options.countAddress ? await options.countAddress() : 'ok';
  if (address === 'limited') {
    return { ok: false, status: 429, code: 'LIVE_RATE_LIMITED', error: liveTokenMessage('LIVE_RATE_LIMITED', lang) };
  }
  if (address === 'unavailable') return busy();
  // An uncharged retry is free for the farmer, but it is still a paid session for the app.
  if (options.chargeApp && !(await options.chargeApp())) {
    return { ok: false, status: 503, code: 'daily_capacity', error: liveTokenMessage('daily_capacity', lang) };
  }

  const request: LiveTokenRequest = { ...parsedRequest, farmContext: mergeFarmContext(await farmContextPromise, parsedRequest.farmContext) };

  const now = Date.now();
  const expireTime = new Date(now + liveSessionMinutes() * 60_000).toISOString();
  const times = {
    expireTime,
    newSessionExpireTime: new Date(now + NEW_SESSION_WINDOW_MS).toISOString(),
  };
  // See MINT_VARIANTS. Only an INVALID_ARGUMENT refusal moves on to the next
  // token; any other failure, and a refusal of the last one, propagate. The
  // browser sends the same compression setting itself, so a token without
  // that lock still compresses; a token without tools is a session without tools.
  // No tools when the caller asked for none or the kill switch is on.
  const toolsWanted = request.tools && liveToolsEnabled();
  const skipTools = !toolsWanted || lockSkipped(model, 'tools', now);
  const skipCompression = lockSkipped(model, 'compression', now);
  const variants = MINT_VARIANTS.filter((v) => !(skipTools && v.tools) && !(skipCompression && v.compression));
  const refused: MintVariant[] = [];
  let tokenResponse: any;
  let minted: MintVariant | null = null;
  for (const variant of variants) {
    try {
      tokenResponse = await client.authTokens.create(
        buildLiveTokenParams(request, model, times, { tools: variant.tools, lockCompression: variant.compression })
      );
      minted = variant;
      break;
    } catch (err: any) {
      if (!isInvalidArgumentError(err) || variant === variants[variants.length - 1]) throw err;
      refused.push(variant);
      console.warn(
        `[live-token] Gemini refused the token (tools: ${variant.tools}, compression lock: ${variant.compression}); trying the next one.`
      );
    }
  }
  if (!minted) throw new Error('live_token_not_minted');
  learnFrom(model, minted, refused, now);
  if (refused.length > 0) {
    console.warn(
      `[live-token] Minted with tools: ${minted.tools}, compression lock: ${minted.compression} after ${refused.length} refusal(s).`
    );
  }

  return {
    ok: true,
    token: tokenResponse.name,
    expireTime: tokenResponse?.expireTime || expireTime,
    model,
    tools: minted.tools,
  };
};
