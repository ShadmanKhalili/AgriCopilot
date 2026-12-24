/**
 * Phase 10: save what the assistant proposed, after the farmer tapped "yes".
 *
 * The server only proposes (see docs/PHASE10_ACTIONS_SPEC.md); this file does
 * the saving through the services the rest of the app already uses, so the
 * Firestore rules check every write against the farmer's own account:
 *
 *   add_reminder     -> farmTasks.addReminderTask   (task kind 'reminder')
 *   log_cost         -> seasons.addExpense
 *   log_sale         -> farmRecord.addSale
 *   set_sowing_date  -> farmRecord.updateSeasonProgress on the existing season
 *   remember_fact    -> assistantMemory.addFact
 *
 * Every proposal is checked again here (the server's copy is never trusted),
 * and a season id is checked against the farmer's own seasons first.
 *
 * Also here: the words for the card and for the message saved in the
 * conversation after the farmer answers (Bangla numerals in Bangla).
 */

import { plantingWords } from '../../netlify/functions/_shared/planting-words';
import type { AssistantLang, AssistantProposal, AssistantProposalKind } from '../constants/assistant';
import { EXPENSE_CATEGORY_LABELS } from '../utils/seasonMath';
import { cleanProposal, proposalDateProblem } from '../utils/assistantProposal';
import { dhakaDateString } from '../utils/farmTaskDates';
import { toBn } from '../utils/banglaNum';
import { mainCropLabel } from '../data/mainCrops';
import { BUYER_LABELS, SALE_LIMIT, type BuyerType } from '../../netlify/functions/_shared/farm-record-model';
import { MEMORY_CATEGORY_LABELS } from '../../netlify/functions/_shared/assistant-memory-model';
import { addExpense, listSeasons } from './seasons';
import { addSale, listSales, updateSeasonProgress } from './farmRecord';
import { addFact } from './assistantMemory';
import { addReminderTask } from './farmTasks';

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type ProposalFailure = 'no_season' | 'invalid' | 'offline' | 'denied' | 'error';

export type ProposalResult =
  /**
   * `savedId` is the new document's id (for a fact whose write is still queued,
   * the proposal id). `queued` is true when the phone has not yet heard back
   * from the server: the write is kept on the device and goes through when the
   * signal returns. A queued result also carries `settled`, which resolves when
   * the server finally answers: 'saved', or 'failed' if it refused the write
   * (the caller then tells the farmer it did not go through).
   */
  | { ok: true; savedId: string; queued?: boolean; settled?: Promise<QueuedOutcome> }
  | { ok: false; reason: ProposalFailure };

/** How a write that was queued on the phone finally ended. */
export type QueuedOutcome = 'saved' | 'failed';

/** How a card ended; also the status recorded on the saved message's tool call. */
export type ProposalOutcome = 'done' | 'declined' | 'failed';

/** How long to wait for the server to confirm a write before treating it as queued on the device. */
export const WRITE_CONFIRM_TIMEOUT_MS = 10_000;

export interface ExecuteOptions {
  /** Today in Dhaka (YYYY-MM-DD). Tests set it; the app leaves it out. */
  today?: string;
  writeTimeoutMs?: number;
}

const fail = (reason: ProposalFailure): ProposalResult => ({ ok: false, reason });

/**
 * Turn an error from a service or from Firestore into a reason. Firestore's
 * errors carry a `code` ('permission-denied', 'unavailable', ...); the services
 * here throw short messages ('memory_text_invalid', 'seasons: the cost is not valid').
 */
export const mapProposalError = (error: unknown): ProposalFailure => {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code.replace(/^firestore\//, '') : '';
  const message = typeof e.message === 'string' ? e.message : '';
  if (code === 'permission-denied' || code === 'unauthenticated') return 'denied';
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'network-request-failed') return 'offline';
  if (code === 'invalid-argument' || code === 'out-of-range') return 'invalid';
  if (/^memory_(text|category|id)_invalid$/.test(message) || /not valid|is required|must be/i.test(message)) return 'invalid';
  return 'error';
};

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Wait for the server to confirm a write. A refusal (permission denied) comes
 * back quickly and is thrown. With the offline cache a write made without
 * signal never settles, so after the timeout it counts as queued on the device.
 */
type Confirmed<T> = { queued: false; value: T } | { queued: true; settled: Promise<QueuedOutcome> };

const confirmWrite = async <T>(write: Promise<T>, timeoutMs: number): Promise<Confirmed<T>> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ queued: true; settled: Promise<QueuedOutcome> }>((resolve) => {
    timer = setTimeout(() => {
      // From here the caller watches the write end; a refusal is logged, not lost.
      const settled: Promise<QueuedOutcome> = write.then(
        () => 'saved' as const,
        (error) => {
          console.warn('A queued assistant save was refused later:', error);
          return 'failed' as const;
        },
      );
      resolve({ queued: true, settled });
    }, timeoutMs);
  });
  try {
    return await Promise.race([write.then((value) => ({ queued: false as const, value })), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** The fields a result carries for a write that is still queued on the phone. */
const queuedFields = (done: Confirmed<unknown>): { queued?: true; settled?: Promise<QueuedOutcome> } =>
  'settled' in done ? { queued: true, settled: done.settled } : {};

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/**
 * Save one proposal for the farmer. Never throws; every problem is a reason.
 * `uid` must be the signed-in farmer's id (a missing one is refused as 'denied').
 */
export async function executeProposal(
  uid: string | null | undefined,
  proposal: AssistantProposal,
  options: ExecuteOptions = {},
): Promise<ProposalResult> {
  if (!uid || typeof uid !== 'string') return fail('denied');
  const today = options.today ?? dhakaDateString();
  const timeoutMs = options.writeTimeoutMs ?? WRITE_CONFIRM_TIMEOUT_MS;

  // Check again on this side: the shape, the limits, and the dates against today.
  const p = cleanProposal(proposal);
  if (!p || proposalDateProblem(p, today)) return fail('invalid');

  // Nothing is written without a connection; the farmer can tap again later.
  if (isOffline()) return fail('offline');

  try {
    if (p.kind === 'remember_fact') {
      const done = await confirmWrite(addFact(uid, p.text, p.category), timeoutMs);
      return 'value' in done ? { ok: true, savedId: done.value } : { ok: true, savedId: p.id, ...queuedFields(done) };
    }

    if (p.kind === 'add_reminder') {
      const { id, saved } = addReminderTask(uid, {
        title: p.title,
        dueDate: p.dueDate,
        ...(p.crop ? { crop: p.crop } : {}),
      });
      const done = await confirmWrite(saved, timeoutMs);
      return { ok: true, savedId: id, ...queuedFields(done) };
    }

    // The rest belong to a season: it must be one of this farmer's own.
    if (!p.seasonId) return fail('no_season');
    const season = (await listSeasons(uid)).find((s) => s.id === p.seasonId);
    if (!season) return fail('no_season');

    if (p.kind === 'log_cost') {
      const pending = addExpense(uid, season.id, {
        category: p.category,
        amount: p.amount,
        note: p.note ?? '',
        date: p.date,
      });
      const done = await confirmWrite(pending.saved, timeoutMs);
      return { ok: true, savedId: pending.item.id, ...queuedFields(done) };
    }

    if (p.kind === 'log_sale') {
      // A season keeps at most SALE_LIMIT sales; the rules do not count, so check here.
      if ((await listSales(uid, season.id)).length >= SALE_LIMIT) return fail('invalid');
      const pending = addSale(uid, season.id, {
        quantityMon: p.quantityMon,
        pricePerMon: p.pricePerMon,
        buyerType: (p.buyerType ?? 'other') as BuyerType,
        date: p.date,
      });
      if (!pending) return fail('invalid');
      const done = await confirmWrite(pending.saved, timeoutMs);
      return { ok: true, savedId: pending.item.id, ...queuedFields(done) };
    }

    // set_sowing_date: change only the sowing date of the season we just read.
    if (season.harvestDate && p.sowingDate > season.harvestDate) return fail('invalid');
    const pending = updateSeasonProgress(uid, season.id, { sowingDate: p.sowingDate }, season);
    if (!pending) return fail('invalid');
    const done = await confirmWrite(pending.saved, timeoutMs);
    return { ok: true, savedId: season.id, ...queuedFields(done) };
  } catch (error) {
    return fail(mapProposalError(error));
  }
}

/**
 * For a set_sowing_date card: the sowing date the season has now, when it is a
 * different day from the proposed one (saving would replace it, so the card shows
 * it before the farmer taps). Null when the season has none, has the same day, or
 * is not found. Throws when the seasons cannot be read: the card then waits
 * instead of letting the farmer overwrite a date they have not seen.
 */
export async function previousSowingDate(uid: string | null | undefined, proposal: AssistantProposal): Promise<string | null> {
  if (!uid || proposal.kind !== 'set_sowing_date' || !proposal.seasonId) return null;
  const season = (await listSeasons(uid)).find((s) => s.id === proposal.seasonId);
  const current = season?.sowingDate;
  return current && current !== proposal.sowingDate ? current : null;
}

/** "আগের তারিখ: ১ নভেম্বর ২০২৬" / "Previous date: 1 Nov 2026". */
export const previousSowingLine = (date: string, lang: AssistantLang): string =>
  `${isBn(lang) ? 'আগের তারিখ' : 'Previous date'}: ${formatProposalDate(date, lang)}`;

// ---------------------------------------------------------------------------
// Words for the card and the saved message
// ---------------------------------------------------------------------------

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isBn = (lang: AssistantLang): boolean => lang !== 'en';

/** A YYYY-MM-DD day as "২৯ নভেম্বর ২০২৬" / "29 Nov 2026". Anything else is returned as it is. */
export const formatProposalDate = (date: string, lang: AssistantLang): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const day = Number(m[3]);
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return date;
  return isBn(lang) ? `${toBn(day)} ${BN_MONTHS[month]} ${toBn(m[1])}` : `${day} ${EN_MONTHS[month]} ${m[1]}`;
};

/** A number with Bangladeshi digit grouping, in Bangla numerals when `lang` is Bangla. */
const num = (n: number, lang: AssistantLang): string => {
  const text = n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return isBn(lang) ? toBn(text) : text;
};

const taka = (n: number, lang: AssistantLang): string => `৳${num(n, lang)}`;

/**
 * The crop as the farmer knows it. A key like "paddy_boro" shows its main crop's
 * name; free text is shown as written; an unknown key is left out in Bangla.
 */
const cropName = (crop: string | null | undefined, lang: AssistantLang): string | null => {
  if (!crop) return null;
  const l = isBn(lang) ? 'bn' : 'en';
  const known = mainCropLabel(crop, l) ?? mainCropLabel(crop.split('_')[0], l);
  if (known) return known;
  if (!/^[a-z0-9_-]+$/.test(crop)) return crop;
  return isBn(lang) ? null : crop.replace(/[_-]+/g, ' ');
};

/** What is being saved, in a few words: "সার খরচ", "Fertiliser cost". */
const subject = (p: AssistantProposal, lang: AssistantLang): string => {
  const bn = isBn(lang);
  switch (p.kind) {
    case 'log_cost':
      return bn ? `${EXPENSE_CATEGORY_LABELS[p.category].bn} খরচ` : `${EXPENSE_CATEGORY_LABELS[p.category].en} cost`;
    case 'log_sale':
      return bn ? 'ফসল বিক্রি' : 'Crop sale';
    case 'set_sowing_date':
      return plantingWords(p.crop).label[bn ? 'bn' : 'en'];
    case 'add_reminder':
      return bn ? 'মনে করিয়ে দেওয়া' : 'Reminder';
    case 'remember_fact':
      return bn ? 'মনে রাখা' : 'Remember';
  }
};

/** A one-line summary, used in the saved message: "সার খরচ ৳৯০০". */
export const proposalSummary = (p: AssistantProposal, lang: AssistantLang): string => {
  const bn = isBn(lang);
  switch (p.kind) {
    case 'log_cost':
      return `${subject(p, lang)} ${taka(p.amount, lang)}`;
    case 'log_sale':
      return bn
        ? `বিক্রি ${num(p.quantityMon, lang)} মণ, মণ ${taka(p.pricePerMon, lang)}`
        : `Sale of ${num(p.quantityMon, lang)} mon at ${taka(p.pricePerMon, lang)} per mon`;
    case 'set_sowing_date':
      return `${subject(p, lang)} ${formatProposalDate(p.sowingDate, lang)}`;
    case 'add_reminder':
      return bn
        ? `মনে করিয়ে দেওয়া: ${p.title} (${formatProposalDate(p.dueDate, lang)})`
        : `Reminder: ${p.title} (${formatProposalDate(p.dueDate, lang)})`;
    case 'remember_fact':
      return bn ? `মনে রাখা: ${p.text}` : `Remember: ${p.text}`;
  }
};

/** The card: a short title (what is saved) and the details, one per line. */
export const describeProposal = (p: AssistantProposal, lang: AssistantLang): { title: string; lines: string[] } => {
  const bn = isBn(lang);
  const lines: string[] = [];
  const crop = p.kind === 'remember_fact' ? null : cropName(p.crop, lang);
  switch (p.kind) {
    case 'log_cost':
      lines.push(bn ? `পরিমাণ: ${taka(p.amount, lang)}` : `Amount: ${taka(p.amount, lang)}`);
      lines.push((bn ? 'তারিখ: ' : 'Date: ') + formatProposalDate(p.date, lang));
      if (p.note) lines.push((bn ? 'নোট: ' : 'Note: ') + p.note);
      break;
    case 'log_sale': {
      lines.push(bn ? `পরিমাণ: ${num(p.quantityMon, lang)} মণ` : `Quantity: ${num(p.quantityMon, lang)} mon`);
      lines.push(bn ? `দাম: মণ ${taka(p.pricePerMon, lang)}` : `Price: ${taka(p.pricePerMon, lang)} per mon`);
      lines.push(
        (bn ? 'মোট: ' : 'Total: ') + taka(Math.round(p.quantityMon * p.pricePerMon), lang),
      );
      const buyer = p.buyerType ? BUYER_LABELS[p.buyerType as BuyerType] : undefined;
      if (buyer) lines.push((bn ? 'ক্রেতা: ' : 'Buyer: ') + buyer[bn ? 'bn' : 'en']);
      lines.push((bn ? 'তারিখ: ' : 'Date: ') + formatProposalDate(p.date, lang));
      break;
    }
    case 'set_sowing_date':
      lines.push((bn ? 'তারিখ: ' : 'Date: ') + formatProposalDate(p.sowingDate, lang));
      break;
    case 'add_reminder':
      lines.push(p.title);
      lines.push((bn ? 'তারিখ: ' : 'Date: ') + formatProposalDate(p.dueDate, lang));
      break;
    case 'remember_fact': {
      lines.push(p.text);
      const label = MEMORY_CATEGORY_LABELS[p.category];
      if (label) lines.push((bn ? 'ধরন: ' : 'Type: ') + label[bn ? 'bn' : 'en']);
      break;
    }
  }
  if (crop) lines.push((bn ? 'ফসল: ' : 'Crop: ') + crop);
  return { title: subject(p, lang), lines };
};

const FAILURE_TEXT: Record<ProposalFailure | 'failed', { bn: string; en: string }> = {
  no_season: {
    bn: 'চলতি মৌসুম নেই, তাই সেভ হয়নি। আগে লাভ-খরচে মৌসুম খুলুন।',
    en: 'There is no open season, so nothing was saved. Open a season in Profit first.',
  },
  invalid: {
    bn: 'তথ্যটি ঠিক নেই, তাই সেভ হয়নি।',
    en: 'The details were not right, so nothing was saved.',
  },
  offline: {
    bn: 'ইন্টারনেট নেই, সেভ হয়নি। সংযোগ ফিরলে আবার চেষ্টা করুন।',
    en: 'No internet, so nothing was saved. Please try again when you are back online.',
  },
  denied: {
    bn: 'অনুমতি নেই, তাই সেভ হয়নি। আবার লগইন করে দেখুন।',
    en: 'Not allowed, so nothing was saved. Please sign in again.',
  },
  error: { bn: 'সেভ করা যায়নি। আবার চেষ্টা করুন।', en: 'Could not save. Please try again.' },
  failed: { bn: 'সেভ করা যায়নি। আবার চেষ্টা করুন।', en: 'Could not save. Please try again.' },
};

/**
 * The short assistant message saved in the conversation after the farmer
 * answers a card. `outcome` is 'done', 'declined', 'failed', or a failure
 * reason from executeProposal for a more exact sentence. `queued` adds a note
 * that it will be stored when the signal returns.
 */
export const resultMessage = (
  p: AssistantProposal,
  outcome: ProposalOutcome | ProposalFailure,
  lang: AssistantLang,
  queued = false,
): string => {
  const bn = isBn(lang);
  if (outcome === 'declined') return bn ? 'বাদ দেওয়া হলো' : 'Skipped, nothing was saved.';
  if (outcome === 'done') {
    // A write the server has not confirmed is not called saved: it is kept on the phone.
    if (queued) {
      return `${bn ? 'ফোনে রাখা হয়েছে, ইন্টারনেট এলে জমা হবে' : 'Kept on your phone, it will be stored when you are back online'}: ${proposalSummary(p, lang)}`;
    }
    return `✓ ${bn ? 'সেভ হয়েছে' : 'Saved'}: ${proposalSummary(p, lang)}`;
  }
  return FAILURE_TEXT[outcome][bn ? 'bn' : 'en'];
};

/**
 * The follow-up line when a save that was kept on the phone (queued) was later
 * refused by the server: it did not go through.
 */
export const lateFailureMessage = (p: AssistantProposal, lang: AssistantLang): string =>
  isBn(lang)
    ? `ফোনে রাখা কথাটি শেষ পর্যন্ত সেভ হয়নি: ${proposalSummary(p, lang)}। আবার চেষ্টা করুন।`
    : `The note kept on your phone could not be saved in the end: ${proposalSummary(p, lang)}. Please try again.`;

/** Names recorded on the saved message's tool call (checked by isToolCallAt in firestore.rules: name 1..60). */
export const PROPOSAL_TOOL_NAMES: Record<AssistantProposalKind, string> = {
  add_reminder: 'propose_add_reminder',
  log_cost: 'propose_log_cost',
  log_sale: 'propose_log_sale',
  set_sowing_date: 'propose_set_sowing_date',
  remember_fact: 'propose_remember_fact',
};

/**
 * The tool-call record for the saved message. Statuses are 'done', 'declined',
 * 'failed' and, for a save still queued on the phone, 'confirmed' (all allowed
 * by the rules, isToolCallAt); any failure reason is recorded as 'failed'.
 */
export const proposalToolCall = (
  p: AssistantProposal,
  outcome: ProposalOutcome | ProposalFailure,
  queued = false,
): { name: string; status: ProposalOutcome | 'confirmed' } => ({
  name: PROPOSAL_TOOL_NAMES[p.kind],
  status: outcome === 'done' ? (queued ? 'confirmed' : 'done') : outcome === 'declined' ? 'declined' : 'failed',
});

/**
 * The tool calls recorded with the answer itself. A write tool only proposed
 * something (the farmer has not tapped yet), so a successful propose_* call is
 * recorded as 'proposed'; the line written after the tap records done / declined
 * / failed. Read tools and failed calls keep their status.
 */
export const answerToolCalls = <T extends { name: string; status: string }>(calls: readonly T[] | undefined): { name: string; status: string }[] =>
  (calls ?? []).map((call) => (call.name.startsWith('propose_') && call.status === 'done' ? { ...call, status: 'proposed' } : call));

/** The outcome to show and record for a finished save. */
export const outcomeOf = (result: ProposalResult): ProposalOutcome => (result.ok ? 'done' : 'failed');
