/**
 * Phase 12: the short note about a finished live video or voice session
 * (docs/PHASE12_LIVE_TOOLS_SPEC.md).
 *
 * When a session ends, `saveLiveSummary`
 *   1. asks the server for a summary (POST /api/live-summary: one text unit of
 *      the farmer's day, one Gemini call, numbers checked against the turns),
 *      and builds the same rule summary here when the call fails. A screen that
 *      already has its own AI summary of the session (the video screen's dossier)
 *      hands that text over (`summary`) or says there is none (`endpoint:
 *      false`): then no request is made, so one session costs one AI call;
 *   2. appends it to the Krishi Sathi conversation (main thread, channel
 *      'live', "লাইভ ভিডিও: …" / "লাইভ কল: …", the tool outcomes as toolCalls);
 *   3. records a timeline event ('voice_consultation', AI-generated, unverified).
 *
 * A session without a farmer turn has nothing to sum up and is skipped.
 * `saveLiveSummary` never throws; a failure in one step never stops the other.
 *
 * `ruleLiveSummary` and `actionLabel` are a copy of the ones in
 * netlify/functions/_shared/live-summary.ts. Keep the two in step.
 */

import { ensureAiSession, getAppCheckHeader } from '../firebase';
import { ASSISTANT_NAME } from '../constants/assistant';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { recordFarmerInteractionEvent } from '../utils/farmerProfiler';
import { isSafetyBlockError } from '../utils/safetyBlock';
import { appendMessage, getOrCreateMainThread } from './assistantThreads';

// ---------------------------------------------------------------------------
// Limits and types (the server's, see _shared/live-summary.ts)
// ---------------------------------------------------------------------------

export const LIVE_SUMMARY_MAX_BYTES = 24 * 1024;
/** The body is kept under this, a little below the server's limit. */
const BODY_BUDGET_BYTES = 22 * 1024;
export const LIVE_SUMMARY_MAX_TURNS = 40;
export const LIVE_SUMMARY_TURN_CHARS = 1000;
export const LIVE_SUMMARY_MAX_ACTIONS = 10;
export const LIVE_SUMMARY_MAX_CHARS = 400;
/** The server's model call may take 6 s; the charge and the token come on top. */
export const LIVE_SUMMARY_TIMEOUT_MS = 15_000;
/** A write to the farmer's account waits this long for the server before it is called "not saved". */
const WRITE_TIMEOUT_MS = 8000;
/** The same session handed over twice within this time is saved once. */
const DUPLICATE_WINDOW_MS = 120_000;

export type LiveSummaryLang = 'bn' | 'en';
export type LiveSummaryKind = 'video' | 'voice';
export type LiveSummaryActionStatus = 'done' | 'declined' | 'failed' | 'proposed';

export interface LiveSummaryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface LiveSummaryAction {
  name: string;
  status: LiveSummaryActionStatus;
}

/** The body of POST /api/live-summary. */
export interface LiveSummaryRequest {
  lang: LiveSummaryLang;
  kind: LiveSummaryKind;
  turns: LiveSummaryTurn[];
  actions: LiveSummaryAction[];
}

export interface LiveSummaryResult {
  summary: string;
  source: 'ai' | 'rules';
}

// ---------------------------------------------------------------------------
// Tidying (pure)
// ---------------------------------------------------------------------------

const byteLength = (value: string): number => new TextEncoder().encode(value).length;

/** A backslash, `u` and 4 hex digits, built from char codes so no invisible character is ever typed into this file. */
const uEsc = (code: number): string => String.fromCharCode(92) + 'u' + code.toString(16).padStart(4, '0');
const uRange = (from: number, to: number): string => `${uEsc(from)}-${uEsc(to)}`;
/** Control, zero-width (not ZWJ / ZWNJ, which Bangla needs) and direction-override characters. */
const UNWANTED = new RegExp(
  `[${uRange(0, 0x1f)}${uRange(0x7f, 0x9f)}${uEsc(0x200b)}${uEsc(0x2028)}${uEsc(0x2029)}${uRange(0x202a, 0x202e)}${uRange(0x2066, 0x2069)}${uEsc(0xfeff)}]`,
  'g',
);

/** One tidy line: no control characters, single spaces. Same as the server's. */
const tidy = (value: unknown): string =>
  typeof value === 'string' ? value.normalize('NFC').replace(UNWANTED, ' ').replace(/\s+/g, ' ').trim() : '';

/** Cut to `max` UTF-16 units without leaving half a surrogate pair or a dangling virama / joiner. */
const sliceSafe = (text: string, max: number): string => {
  let cut = text.slice(0, max);
  while (cut.length > 0) {
    const last = cut.charCodeAt(cut.length - 1);
    const highSurrogate = last >= 0xd800 && last <= 0xdbff;
    if (highSurrogate || last === 0x09cd || last === 0x200d || last === 0x200c) cut = cut.slice(0, -1);
    else break;
  }
  return cut;
};

/** `text` as it is when it fits; else cut at a word with "…". */
const clip = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const head = sliceSafe(text, Math.max(1, max - 1));
  const space = head.lastIndexOf(' ');
  const base = space >= max * 0.5 ? head.slice(0, space) : head;
  return `${base.replace(/[\s,;:।.!?-]+$/u, '')}…`;
};

const stripEnd = (text: string): string => text.replace(/[\s।.!?;:,…]+$/u, '').trim();

/** The first sentence of `text` (up to । . ! ? followed by a space or the end). */
const firstSentence = (text: string): string => {
  const match = /^[\s\S]*?[।.!?](?=\s|$)/u.exec(text);
  return (match ? match[0] : text).trim();
};

// ---------------------------------------------------------------------------
// The request (pure)
// ---------------------------------------------------------------------------

const FIRST_TURNS_KEPT = 8;

const roleOf = (role: unknown): 'user' | 'assistant' => (role === 'user' || role === 'farmer' ? 'user' : 'assistant');

/**
 * The turns for the summary: tidied, empty ones dropped, pieces of one
 * speaker's run joined (Live transcription arrives in small pieces), each cut to
 * 1000 characters. More than 40: the first 8 and the last 32 are kept, so both
 * what the farmer first asked and how it ended are there.
 */
export const summaryTurns = (turns: readonly { role: string; text: string }[] | null | undefined): LiveSummaryTurn[] => {
  const merged: LiveSummaryTurn[] = [];
  for (const turn of Array.isArray(turns) ? turns : []) {
    if (!turn) continue;
    const text = tidy(turn.text);
    if (!text) continue;
    const role = roleOf(turn.role);
    const last = merged[merged.length - 1];
    if (last && last.role === role) last.text = `${last.text} ${text}`;
    else merged.push({ role, text });
  }
  const clipped = merged.map((t) => ({ role: t.role, text: sliceSafe(t.text, LIVE_SUMMARY_TURN_CHARS).trim() }));
  if (clipped.length <= LIVE_SUMMARY_MAX_TURNS) return clipped;
  return [...clipped.slice(0, FIRST_TURNS_KEPT), ...clipped.slice(clipped.length - (LIVE_SUMMARY_MAX_TURNS - FIRST_TURNS_KEPT))];
};

const ACTION_NAME_RE = /^[A-Za-z0-9_.-]{1,60}$/;

const mapActionStatus = (status: unknown): LiveSummaryActionStatus | null => {
  switch (status) {
    case 'done':
    case 'confirmed': // kept on the phone until the signal returns: the farmer did save it
      return 'done';
    case 'declined':
    case 'failed':
    case 'proposed':
      return status;
    default:
      return null;
  }
};

/** The actions the server accepts: a known status, a plain name, at most 10 (the latest). */
export const summaryActions = (actions: readonly { name: string; status: string }[] | null | undefined): LiveSummaryAction[] => {
  const out: LiveSummaryAction[] = [];
  for (const action of Array.isArray(actions) ? actions : []) {
    const name = typeof action?.name === 'string' ? action.name.trim() : '';
    const status = mapActionStatus(action?.status);
    if (ACTION_NAME_RE.test(name) && status) out.push({ name, status });
  }
  return out.slice(-LIVE_SUMMARY_MAX_ACTIONS);
};

/**
 * The request body, or null when the session has no farmer turn. The body is
 * kept under the server's 24 KB (Bangla letters take 3 bytes each): turns are
 * cut shorter, then turns from the middle are dropped.
 */
export const buildLiveSummaryRequest = (input: {
  lang: string;
  kind: string;
  turns: readonly { role: string; text: string }[] | null | undefined;
  actions?: readonly { name: string; status: string }[] | null;
}): LiveSummaryRequest | null => {
  const lang: LiveSummaryLang = input.lang === 'en' ? 'en' : 'bn';
  const kind: LiveSummaryKind = input.kind === 'voice' ? 'voice' : 'video';
  const actions = summaryActions(input.actions);
  let turns = summaryTurns(input.turns);
  if (!turns.some((t) => t.role === 'user')) return null;

  const make = (cap: number): LiveSummaryRequest => ({
    lang,
    kind,
    turns: turns.map((t) => ({ role: t.role, text: cap >= LIVE_SUMMARY_TURN_CHARS ? t.text : sliceSafe(t.text, cap).trim() })),
    actions,
  });
  const size = (req: LiveSummaryRequest): number => byteLength(JSON.stringify(req));

  let cap = LIVE_SUMMARY_TURN_CHARS;
  let request = make(cap);
  while (size(request) > BODY_BUDGET_BYTES && cap > 120) {
    cap = Math.max(120, Math.floor(cap * 0.8));
    request = make(cap);
  }
  while (size(request) > BODY_BUDGET_BYTES && turns.length > 3) {
    turns = [...turns.slice(0, Math.floor(turns.length / 2)), ...turns.slice(Math.floor(turns.length / 2) + 1)];
    request = make(cap);
  }
  if (!request.turns.some((t) => t.role === 'user' && t.text) || size(request) > LIVE_SUMMARY_MAX_BYTES) return null;
  return { ...request, turns: request.turns.filter((t) => t.text) };
};

// ---------------------------------------------------------------------------
// Rule summary (a copy of the server's, for when the request fails)
// ---------------------------------------------------------------------------

/** What a tool name is called to the farmer. Unknown names get a generic word. */
const ACTION_LABELS: Record<string, { bn: string; en: string }> = {
  add_reminder: { bn: 'রিমাইন্ডার', en: 'reminder' },
  log_cost: { bn: 'খরচ', en: 'cost' },
  log_sale: { bn: 'বিক্রি', en: 'sale' },
  set_sowing_date: { bn: 'লাগানোর তারিখ', en: 'planting date' },
  remember_fact: { bn: 'মনে রাখার কথা', en: 'note' },
};
const GENERIC_LABEL = { bn: 'কাজ', en: 'action' } as const;

export const actionLabel = (name: string, lang: LiveSummaryLang): string => {
  const key = String(name || '').replace(/^propose_/, '');
  return (ACTION_LABELS[key] ?? GENERIC_LABEL)[lang];
};

const STATUS_LEAD: Record<LiveSummaryActionStatus, { bn: string; en: string }> = {
  done: { bn: 'সেভ হয়েছে', en: 'Saved' },
  proposed: { bn: 'সেভের প্রস্তাব দেওয়া হয়েছে', en: 'Offered to save' },
  declined: { bn: 'আপনি সেভ করেননি', en: 'You chose not to save' },
  failed: { bn: 'সেভ করা যায়নি', en: 'Could not save' },
};
const STATUS_ORDER: LiveSummaryActionStatus[] = ['done', 'proposed', 'declined', 'failed'];

/**
 * The fallback summary: what the farmer first asked, the first sentence of the
 * assistant's last answer, and what was saved or offered. At most 400
 * characters, every word from the turns or from the fixed wording.
 */
export const ruleLiveSummary = (input: { lang: LiveSummaryLang; turns: LiveSummaryTurn[]; actions: LiveSummaryAction[] }): string => {
  const bn = input.lang !== 'en';
  const firstFarmer = input.turns.find((t) => t.role === 'user' && tidy(t.text).length > 0);
  const lastAssistant = [...input.turns].reverse().find((t) => t.role === 'assistant' && tidy(t.text).length > 0);

  const parts: string[] = [];
  const dot = bn ? '।' : '.';

  // The actions first (fixed wording, so they are never the part that is cut).
  const actionParts: string[] = [];
  for (const status of STATUS_ORDER) {
    const labels: string[] = [];
    for (const a of input.actions) {
      if (a.status !== status) continue;
      const label = actionLabel(a.name, input.lang);
      if (!labels.includes(label)) labels.push(label);
    }
    if (labels.length > 0) actionParts.push(`${STATUS_LEAD[status][bn ? 'bn' : 'en']}: ${labels.join(', ')}${dot}`);
  }
  const actionsText = actionParts.join(' ');

  const askedLead = bn ? 'আপনি জানতে চেয়েছিলেন' : 'You asked';
  const saidLead = bn ? `${ASSISTANT_NAME.bn} বলেছে` : `${ASSISTANT_NAME.en} said`;
  const sep = actionsText ? ' ' : '';
  // What is left for the two quotes once the fixed wording is counted.
  const fixed = `${askedLead}: ${dot} ${saidLead}: ${dot}`.length + (actionsText ? actionsText.length + sep.length : 0);
  const room = Math.max(0, LIVE_SUMMARY_MAX_CHARS - fixed);
  const question = firstFarmer ? stripEnd(tidy(firstFarmer.text)) : '';
  const answer = lastAssistant ? stripEnd(firstSentence(tidy(lastAssistant.text))) : '';

  // Split the room: the question gets up to 45 %, the answer the rest (and what the question left unused).
  const questionRoom = answer ? Math.floor(room * 0.45) : room;
  const questionText = clip(question, questionRoom);
  const answerRoom = Math.max(0, room - questionText.length);
  const answerText = answer ? clip(answer, answerRoom) : '';

  if (questionText) parts.push(`${askedLead}: ${questionText}${dot}`);
  if (answerText && answerRoom >= 8) parts.push(`${saidLead}: ${answerText}${dot}`);
  if (actionsText) parts.push(actionsText);
  const out = parts.join(' ').trim();
  return out.length > LIVE_SUMMARY_MAX_CHARS ? clip(out, LIVE_SUMMARY_MAX_CHARS) : out;
};

// ---------------------------------------------------------------------------
// The server's answer (pure)
// ---------------------------------------------------------------------------

/** Past-tense claims that something was saved (the same words as the assistant's check). */
const SAVED_CLAIM_BN =
  /সেভ\s*(হয়েছে|হয়ে\s*(গেছে|গিয়েছে)|করা\s*(হয়েছে|হলো)|করেছি|করে\s*(দিয়েছি|রেখেছি))|সংরক্ষণ\s*করা\s*হয়েছে|সংরক্ষিত\s*হয়েছে|সংরক্ষণ\s*করেছি|লিখে\s*(রেখেছি|নিয়েছি)|লিপিবদ্ধ\s*(করা\s*হয়েছে|করেছি)|(যোগ|রেকর্ড)\s*(করা\s*হয়েছে|করেছি)/;
const SAVED_CLAIM_EN =
  /\b(i|we)\s*(have\s*|'ve\s*)?(saved|recorded|logged|noted)\b|\b(has|have|had)\s+been\s+(saved|recorded|logged|added)\b|\b(was|is\s+now|is\s+already)\s+(saved|recorded|logged)\b|\b(saved|recorded|logged)\s+(it|that|this|your)\b/i;
const SAVED_NEGATED = /হয়নি|করিনি|করেননি|(^|[\s,])না([\s,।?!]|$)|\b(not|no|nothing|never)\b|n't/i;

/** True when `summary` says something was saved although no action ended as saved. */
const claimsSavedWithoutASave = (summary: string, actions: readonly LiveSummaryAction[]): boolean => {
  if (actions.some((a) => a.status === 'done')) return false;
  return summary
    .split(/(?<=[।.!?\n])/)
    .some((sentence) => (SAVED_CLAIM_BN.test(sentence) || SAVED_CLAIM_EN.test(sentence)) && !SAVED_NEGATED.test(sentence));
};

/**
 * The answer of POST /api/live-summary, or null when it is not usable (no text,
 * over 400 characters, an unknown source, or text that says something was saved
 * when no card was saved: only the farmer's tap saves). The caller then uses
 * the rule summary.
 */
export const parseLiveSummaryResponse = (data: unknown, actions: readonly LiveSummaryAction[] = []): LiveSummaryResult | null => {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const summary = tidy(d.summary);
  if (!summary || summary.length > LIVE_SUMMARY_MAX_CHARS) return null;
  if (d.source !== 'ai' && d.source !== 'rules') return null;
  if (d.source === 'ai' && claimsSavedWithoutASave(summary, actions)) return null;
  return { summary, source: d.source };
};

/** Digits of any script as ASCII, so "৫০০" and "500" are the same number. */
const asciiDigits = (text: string): string => text.replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09e6));

/** The numbers in `text` ("1,500" is 1500), as ASCII strings. */
const numbersIn = (text: string): string[] =>
  (asciiDigits(text).match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''));

/**
 * A summary the caller already has (the video screen's own AI summary), made fit
 * for the chat line: tidied, cut to 400 characters, and refused (null) when it
 * says something was saved although no card was, or holds a number the chat did
 * not say (every number must come from the turns, as the server checks too).
 * The caller then uses the rule summary.
 */
export const checkGivenSummary = (
  text: unknown,
  turns: readonly LiveSummaryTurn[],
  actions: readonly LiveSummaryAction[] = [],
): string | null => {
  const summary = tidy(text);
  if (!summary) return null;
  if (claimsSavedWithoutASave(summary, actions)) return null;
  const said = new Set(numbersIn(turns.map((t) => t.text).join(' ')));
  if (numbersIn(summary).some((n) => !said.has(n))) return null;
  return summary.length > LIVE_SUMMARY_MAX_CHARS ? clip(summary, LIVE_SUMMARY_MAX_CHARS) : summary;
};

/** The line saved in the Krishi Sathi conversation. */
export const liveSummaryChatText = (kind: LiveSummaryKind, lang: LiveSummaryLang, summary: string): string => {
  const lead = lang === 'en' ? (kind === 'voice' ? 'Live call' : 'Live video') : kind === 'voice' ? 'লাইভ কল' : 'লাইভ ভিডিও';
  return `${lead}: ${summary}`.slice(0, 4000);
};

// ---------------------------------------------------------------------------
// The call
// ---------------------------------------------------------------------------

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** What asking the server came to: the summary, or none; `blocked` when the safety policy refused the chat. */
export interface LiveSummaryFetch {
  result: LiveSummaryResult | null;
  blocked: boolean;
}

/**
 * Ask the server for the summary. `result` is null on any failure (offline, no
 * token, timeout, an error status such as the daily limit, an unusable answer);
 * `blocked` is true only for the safety refusal (400, code SAFETY_BLOCK).
 */
export async function requestLiveSummary(request: LiveSummaryRequest): Promise<LiveSummaryFetch> {
  if (isOffline()) return { result: null, blocked: false };
  try {
    const idToken = await ensureAiSession();
    const response = await fetchWithTimeout('/api/live-summary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        // {} unless App Check is configured; never throws or waits more than a few seconds.
        ...(await getAppCheckHeader()),
      },
      body: JSON.stringify(request),
      timeoutMs: LIVE_SUMMARY_TIMEOUT_MS,
      retries: 0,
    });
    if (!response.ok) {
      let blocked = false;
      if (response.status === 400) {
        try {
          blocked = isSafetyBlockError(await readJsonWithTimeout<unknown>(response, 5000));
        } catch {
          // Not JSON: an ordinary failure.
        }
      }
      return { result: null, blocked };
    }
    const data = await readJsonWithTimeout<unknown>(response, LIVE_SUMMARY_TIMEOUT_MS);
    return { result: parseLiveSummaryResponse(data, request.actions), blocked: false };
  } catch {
    return { result: null, blocked: false };
  }
}

/** The summary from the server, or null on any failure (see requestLiveSummary). */
export async function fetchLiveSummary(request: LiveSummaryRequest): Promise<LiveSummaryResult | null> {
  return (await requestLiveSummary(request)).result;
}

/** Reject when `promise` has not settled after `ms` (the write itself is not cancelled). */
const within = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

/**
 * Add one assistant message from a live session to the farmer's Krishi Sathi
 * conversation (the main thread, channel 'live'). Resolves true when it was
 * saved; never throws. Used for the session summary and for the line written
 * after the farmer answers a card.
 */
export async function appendLiveAssistantMessage(
  uid: string | null | undefined,
  lang: LiveSummaryLang,
  message: { text: string; toolCalls?: { name: string; status: string }[] },
): Promise<boolean> {
  if (!uid || !message.text.trim()) return false;
  try {
    const threadId = await within(getOrCreateMainThread(uid, lang), WRITE_TIMEOUT_MS);
    await within(
      appendMessage(uid, threadId, {
        role: 'assistant',
        text: message.text.trim().slice(0, 4000),
        channel: 'live',
        ...(message.toolCalls && message.toolCalls.length > 0 ? { toolCalls: message.toolCalls } : {}),
      }),
      WRITE_TIMEOUT_MS,
    );
    return true;
  } catch (error) {
    console.warn('Could not save the live message to the conversation:', error);
    return false;
  }
}

/** The farmer's timeline event for a finished live session. */
export const liveTimelineEvent = (input: {
  kind: LiveSummaryKind;
  lang: LiveSummaryLang;
  summary: string;
  actions: readonly LiveSummaryAction[];
}) => {
  const bn = input.lang !== 'en';
  const video = input.kind === 'video';
  const title = bn ? (video ? 'লাইভ ভিডিও পরামর্শ' : 'লাইভ ভয়েস কল') : video ? 'Live video consultation' : 'Live voice call';
  const method = bn
    ? `পদ্ধতি: ${video ? 'লাইভ ভিডিও' : 'লাইভ ভয়েস কল'} [AI-generated, unverified]`
    : `Method: ${video ? 'live video' : 'live voice call'} [AI-generated, unverified]`;
  const saved: string[] = [];
  for (const action of input.actions) {
    if (action.status !== 'done') continue;
    const label = actionLabel(action.name, input.lang);
    if (!saved.includes(label)) saved.push(label);
  }
  const keyFacts = [method, ...saved.map((label) => (bn ? `সেভ হয়েছে: ${label} [Farmer-confirmed]` : `Saved: ${label} [Farmer-confirmed]`))];
  return { title, summary: input.summary, keyFacts };
};

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

export interface SaveLiveSummaryInput {
  /** The signed-in farmer (a guest account has a uid too). Nothing is saved without one. */
  uid: string | null | undefined;
  lang: LiveSummaryLang;
  kind: LiveSummaryKind;
  /** The transcript, oldest first. The farmer's role is 'user'; 'model' and 'assistant' are the assistant. */
  turns: readonly { role: string; text: string }[];
  /** `useLiveTools().closeSession()`: the tool names and how the cards ended. */
  actions?: readonly { name: string; status: string }[];
  /**
   * The screen's own summary of this session (the video screen's dossier). It is
   * used instead of asking the server, so the session costs one AI call, not two.
   * It must pass the same checks as the server's text (no number the chat did not
   * say, no "saved" without a save, at most 400 characters); when it does not, the
   * rule summary is used. Never a request.
   */
  summary?: string;
  /**
   * `false`: never ask the server for the summary; use `summary`, or the rule
   * summary built here. Default true (the voice call asks).
   */
  endpoint?: boolean;
  /**
   * Record the timeline event ('voice_consultation', which also counts one
   * consultation on the farmer's profile). Default true. Pass false from a
   * screen that already records its own event for the session.
   */
  timeline?: boolean;
  fullName?: string;
}

export interface SaveLiveSummaryOutcome extends LiveSummaryResult {
  /** The line is in the Krishi Sathi conversation. */
  chat: boolean;
  /** The timeline event was recorded (false when skipped or it failed). */
  timeline: boolean;
}

const recentlySaved = new Map<string, number>();

/** For tests. */
export const resetLiveSummaryGuard = (): void => recentlySaved.clear();

const sessionKey = (uid: string, request: LiveSummaryRequest): string => {
  const first = request.turns[0];
  const last = request.turns[request.turns.length - 1];
  return [uid, request.kind, request.turns.length, first?.text, last?.text].join('|');
};

/**
 * Save the summary of a finished live session: ask the server (rule summary
 * when that fails), append it to the conversation, record the timeline event.
 * Resolves null when there was nothing to do (no account, no farmer turn, or
 * the same session handed over twice). Never throws.
 */
export async function saveLiveSummary(input: SaveLiveSummaryInput): Promise<SaveLiveSummaryOutcome | null> {
  try {
    const uid = typeof input?.uid === 'string' ? input.uid.trim() : '';
    if (!uid) return null;
    const request = buildLiveSummaryRequest({
      lang: input.lang,
      kind: input.kind,
      turns: input.turns,
      actions: input.actions,
    });
    if (!request) return null;

    // The stop button and the session end can both ask: save once.
    const now = Date.now();
    const key = sessionKey(uid, request);
    for (const [k, at] of recentlySaved) if (now - at > DUPLICATE_WINDOW_MS) recentlySaved.delete(k);
    if (recentlySaved.has(key)) return null;
    recentlySaved.set(key, now);

    let result: LiveSummaryResult | null = null;
    let blocked = false;
    if (typeof input.summary === 'string') {
      // The screen's own summary; when it is not fit, the rule summary below (no request).
      const given = checkGivenSummary(input.summary, request.turns, request.actions);
      if (given) result = { summary: given, source: 'ai' };
    } else if (input.endpoint !== false) {
      const fetched = await requestLiveSummary(request);
      result = fetched.result;
      blocked = fetched.blocked;
    }
    if (!result) {
      // After a safety block the chat's own words are not quoted back: only the
      // fixed wording about the actions, or nothing when there were none.
      const summary = ruleLiveSummary({
        lang: request.lang,
        turns: blocked ? [] : request.turns,
        actions: request.actions,
      });
      result = { summary, source: 'rules' };
    }
    if (!result.summary) return null;

    const toolCalls = request.actions.map((a) => ({ name: a.name, status: a.status }));
    const writeTimeline = input.timeline !== false;
    const [chat, timeline] = await Promise.all([
      appendLiveAssistantMessage(uid, request.lang, {
        text: liveSummaryChatText(request.kind, request.lang, result.summary),
        toolCalls,
      }),
      writeTimeline
        ? within(
            recordFarmerInteractionEvent({
              userId: uid,
              ...(input.fullName ? { fullName: input.fullName } : {}),
              eventType: 'voice_consultation',
              ...liveTimelineEvent({ kind: request.kind, lang: request.lang, summary: result.summary, actions: request.actions }),
              origin: 'ai_unverified',
              evidenceStatus: 'AI-generated, unverified',
            }),
            WRITE_TIMEOUT_MS,
          ).then(
            () => true,
            (error) => {
              console.warn('Could not record the live session in the timeline:', error);
              return false;
            },
          )
        : Promise.resolve(false),
    ]);
    return { ...result, chat, timeline };
  } catch (error) {
    console.warn('Could not save the live session summary:', error);
    return null;
  }
}
