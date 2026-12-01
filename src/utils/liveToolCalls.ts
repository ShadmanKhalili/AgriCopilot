/**
 * Phase 12: the pure parts of tools in a live session (docs/PHASE12_LIVE_TOOLS_SPEC.md).
 *
 * Gemini Live asks the browser to run a tool with a `toolCall` message and
 * takes the answer with `session.sendToolResponse`. The browser does not run
 * the tool itself: it asks the server (`POST /api/live-tool`, see
 * services/liveTools.ts) and hands the result back. Everything that can be
 * decided without a network or React lives here so it is tested on its own:
 *
 *  - reading the SDK messages (`readToolCalls`, `readCancelledIds`);
 *  - the per-session cap on calls (`planToolCalls`, MAX_LIVE_TOOL_CALLS);
 *  - the request the server gets (`buildLiveToolRequest`, `recentFarmerTexts`);
 *  - the answer sent back (`toFunctionResponses`) and the server's answer
 *    checked strictly (`parseLiveToolResponse`).
 *
 * Nothing here throws. A message that is not shaped like a tool message is
 * simply ignored.
 */

import {
  ASSISTANT_SOURCES,
  type AssistantLang,
  type AssistantProposal,
  type AssistantSource,
  type AssistantToday,
  type OpenScreen,
} from '../constants/assistant';
import { cleanOpenScreen, cleanProposal } from './assistantProposal';

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Tool calls one live session may make. Calls over it are answered without a request. */
export const MAX_LIVE_TOOL_CALLS = 20;
/** The server refuses arguments over 4 KB of JSON. */
export const LIVE_TOOL_ARGS_MAX_BYTES = 4 * 1024;
/** The server refuses a body over 16 KB; stay a little under it. */
export const LIVE_TOOL_BODY_MAX_BYTES = 15_500;
/** The farmer's last utterances sent with a call (the server takes 3). */
export const LIVE_FARMER_TEXTS_MAX = 3;
/** One utterance, in characters (the server takes 2000). */
export const LIVE_FARMER_TEXT_MAX = 2000;
/** A tool name the app will pass on (the server checks it against its own list). */
const TOOL_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;
/** At most this many calls are read from one message. */
const MAX_CALLS_PER_MESSAGE = 20;

/** The answers the model gets when the app, not the server, decided the outcome. */
export const TOOL_UNAVAILABLE_RESPONSE = Object.freeze({ error: 'tool_unavailable' }) as Readonly<Record<string, unknown>>;
export const TOO_MANY_TOOL_CALLS_RESPONSE = Object.freeze({ error: 'too_many_tool_calls' }) as Readonly<Record<string, unknown>>;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The body of `POST /api/live-tool`. */
export interface LiveToolRequest {
  /** Must be one of the tools the Live token locked. */
  name: string;
  /** At most 4 KB as JSON. */
  args: Record<string, unknown>;
  lang: AssistantLang;
  /** The farmer's last 3 utterances or fewer, each up to 2000 characters, newest last. */
  farmerTexts: string[];
  location?: { lat: number; lon: number };
  today?: AssistantToday;
}

/** The answer of `POST /api/live-tool`. */
export interface LiveToolResponse {
  status: 'done' | 'failed';
  /** What goes back to Gemini as the function response (never holds a proposal id). */
  response: Record<string, unknown>;
  /** Present when a `propose_*` tool worked: the card to show. */
  proposal?: AssistantProposal;
  /** Present when `open_screen` worked: the button to show. */
  openScreen?: OpenScreen;
  sources: AssistantSource[];
}

/** One function call the model made. `id` is '' when Gemini sent none. */
export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

/** What `session.sendToolResponse` takes for one call. */
export interface LiveFunctionResponse {
  id?: string;
  name: string;
  response: Record<string, unknown>;
}

/** A turn of the live transcript. The farmer's role is 'user'; anything else is the assistant. */
export interface LiveTurn {
  role: string;
  text: string;
}

export const failedToolResponse = (): LiveToolResponse => ({
  status: 'failed',
  response: { ...TOOL_UNAVAILABLE_RESPONSE },
  sources: [],
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const byteLength = (value: string): number => new TextEncoder().encode(value).length;

/** A backslash, `u` and 4 hex digits, built from char codes so no invisible character is ever typed into this file. */
const uEsc = (code: number): string => String.fromCharCode(92) + 'u' + code.toString(16).padStart(4, '0');
const uRange = (from: number, to: number): string => `${uEsc(from)}-${uEsc(to)}`;

/** Control characters and the line / paragraph separators. */
const CONTROL = new RegExp(`[${uRange(0, 0x1f)}${uRange(0x7f, 0x9f)}${uEsc(0x2028)}${uEsc(0x2029)}]+`, 'g');

/** One tidy line: no control characters, single spaces. */
export const tidyText = (value: unknown): string =>
  typeof value === 'string' ? value.normalize('NFC').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim() : '';

/** The last `max` characters of `text`, never starting in the middle of a surrogate pair. */
const tailText = (text: string, max: number): string => {
  if (text.length <= max) return text;
  let cut = text.slice(text.length - max);
  const first = cut.charCodeAt(0);
  if (first >= 0xdc00 && first <= 0xdfff) cut = cut.slice(1);
  return cut.trim();
};

// ---------------------------------------------------------------------------
// Reading the SDK messages
// ---------------------------------------------------------------------------

/**
 * True when the message is about tools (a call, or a cancellation, even an
 * empty one). Such a message carries no audio or text.
 */
export const isToolMessage = (message: unknown): boolean => {
  if (!isRecord(message)) return false;
  return isRecord(message.toolCall) || isRecord(message.toolCallCancellation);
};

/**
 * The calls in `message.toolCall.functionCalls`. A call without a usable name is
 * left out, so is a repeated id; `args` is always a plain object.
 */
export const readToolCalls = (message: unknown): LiveToolCall[] => {
  if (!isRecord(message) || !isRecord(message.toolCall)) return [];
  const list = message.toolCall.functionCalls;
  if (!Array.isArray(list)) return [];
  const out: LiveToolCall[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (out.length >= MAX_CALLS_PER_MESSAGE) break;
    if (!isRecord(entry)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!TOOL_NAME_RE.test(name)) continue;
    const id = typeof entry.id === 'string' ? entry.id : '';
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    out.push({ id, name, args: isRecord(entry.args) ? entry.args : {} });
  }
  return out;
};

/** The ids in `message.toolCallCancellation.ids` (strings only). */
export const readCancelledIds = (message: unknown): string[] => {
  if (!isRecord(message) || !isRecord(message.toolCallCancellation)) return [];
  const ids = message.toolCallCancellation.ids;
  if (!Array.isArray(ids)) return [];
  return ids.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, 100);
};

// ---------------------------------------------------------------------------
// The cap
// ---------------------------------------------------------------------------

/**
 * Split `calls` into the ones that may run and the ones over the session cap.
 * `used` is how many calls the session has run so far; `used` in the answer is
 * the new total (only the calls that may run are counted).
 */
export const planToolCalls = (
  calls: readonly LiveToolCall[],
  used: number,
  max: number = MAX_LIVE_TOOL_CALLS,
): { run: LiveToolCall[]; rejected: LiveToolCall[]; used: number } => {
  const start = Number.isFinite(used) && used > 0 ? Math.floor(used) : 0;
  const room = Math.max(0, max - start);
  const run = calls.slice(0, room);
  const rejected = calls.slice(room);
  return { run: [...run], rejected: [...rejected], used: start + run.length };
};

// ---------------------------------------------------------------------------
// The request
// ---------------------------------------------------------------------------

/**
 * The farmer's last `count` utterances, oldest first (newest last).
 *
 * Live input transcription arrives in small pieces, so one sentence can be many
 * turns (the screens keep the pieces in one turn with `appendTranscriptChunk`,
 * which is the right way; this also copes with turns that were not merged). An
 * utterance is a run of farmer turns with nothing the assistant said in
 * between. This matters because the server checks every number the model passes
 * against these words (an amount split over three pieces would never be found).
 *
 * How two pieces are joined, so a number is never torn apart:
 *  - a piece that carries its own space at the joint keeps it ("আজ" + " ৯০০");
 *  - a digit followed by a digit (or by a digit and a "," or ".") is one number
 *    ("৫০" + "০ টাকা" is "৫০০ টাকা", "১," + "০০০" is "১,০০০");
 *  - anything else gets one space between the words.
 *
 * The farmer's role is 'user' (or 'farmer'); any other role is the assistant.
 * Each utterance is tidied and cut to 2000 characters (the end is kept, since
 * the latest words are the ones that matter).
 */
const DIGIT_END = /[0-9০-৯][.,]?$/;
const DIGIT_START = /^[0-9০-৯]/;

/** One transcription piece with control characters turned into spaces, but its edge spaces kept. */
const rawPiece = (value: unknown): string => (typeof value === 'string' ? value.normalize('NFC').replace(CONTROL, ' ') : '');

const joinPieces = (head: string, piece: string): string => {
  if (/\s$/.test(head) || /^\s/.test(piece)) return head + piece;
  if (DIGIT_END.test(head) && DIGIT_START.test(piece)) return head + piece;
  return `${head} ${piece}`;
};

export const recentFarmerTexts = (turns: readonly LiveTurn[] | null | undefined, count: number = LIVE_FARMER_TEXTS_MAX): string[] => {
  const utterances: string[] = [];
  let farmerIsSpeaking = false;
  for (const turn of Array.isArray(turns) ? turns : []) {
    if (!turn || typeof turn !== 'object') continue;
    const piece = rawPiece(turn.text);
    if (!piece.trim()) continue;
    if (turn.role === 'user' || turn.role === 'farmer') {
      if (farmerIsSpeaking && utterances.length > 0) utterances[utterances.length - 1] = joinPieces(utterances[utterances.length - 1], piece);
      else utterances.push(piece);
      farmerIsSpeaking = true;
    } else {
      farmerIsSpeaking = false;
    }
  }
  const take = Math.max(0, Math.min(Math.floor(count), LIVE_FARMER_TEXTS_MAX));
  if (take === 0) return [];
  return utterances
    .map(tidyText)
    .filter(Boolean)
    .slice(-take)
    .map((text) => tailText(text, LIVE_FARMER_TEXT_MAX));
};

/** A position as the request carries it: 2 decimals, or undefined when it is not usable. Accepts {lat, lon} or {latitude, longitude}. */
export const requestPosition = (value: unknown): { lat: number; lon: number } | undefined => {
  if (!isRecord(value)) return undefined;
  const lat = typeof value.lat === 'number' ? value.lat : value.latitude;
  const lon = typeof value.lon === 'number' ? value.lon : value.longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number') return undefined;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
};

const safeJson = (value: unknown): string | null => {
  try {
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
};

/**
 * The request for one call, or null when the arguments cannot be sent (over 4 KB
 * or not JSON). The whole body is kept under the server's 16 KB: if it is too
 * big the oldest utterances go first, then the last one is cut from its start.
 */
export const buildLiveToolRequest = (input: {
  call: Pick<LiveToolCall, 'name' | 'args'>;
  lang: AssistantLang;
  farmerTexts?: readonly string[];
  location?: unknown;
  today?: AssistantToday;
}): LiveToolRequest | null => {
  const argsJson = safeJson(input.call.args);
  if (argsJson === null || byteLength(argsJson) > LIVE_TOOL_ARGS_MAX_BYTES) return null;

  const position = requestPosition(input.location);
  let texts = (input.farmerTexts ?? [])
    .map((t) => tailText(tidyText(t), LIVE_FARMER_TEXT_MAX))
    .filter(Boolean)
    .slice(-LIVE_FARMER_TEXTS_MAX);

  const make = (farmerTexts: string[]): LiveToolRequest => ({
    name: input.call.name,
    args: input.call.args,
    lang: input.lang === 'en' ? 'en' : 'bn',
    farmerTexts,
    ...(position ? { location: position } : {}),
    ...(input.today ? { today: input.today } : {}),
  });

  const size = (req: LiveToolRequest): number => {
    const json = safeJson(req);
    return json === null ? Number.POSITIVE_INFINITY : byteLength(json);
  };

  let request = make(texts);
  while (size(request) > LIVE_TOOL_BODY_MAX_BYTES) {
    if (texts.length > 1) {
      texts = texts.slice(1);
    } else if (texts.length === 1 && texts[0].length > 200) {
      texts = [tailText(texts[0], Math.floor(texts[0].length * 0.8))];
    } else if (texts.length === 1) {
      texts = [];
    } else {
      return null;
    }
    request = make(texts);
  }
  return request;
};

// ---------------------------------------------------------------------------
// The answer
// ---------------------------------------------------------------------------

/**
 * The server's answer, checked. Anything that is not shaped like one is a failed
 * call with `{ error: 'tool_unavailable' }`. A proposal or screen that does not
 * pass the same strict checks as in the assistant is dropped (and the call
 * counts as failed, so the model is not told a card is on the screen).
 */
export const parseLiveToolResponse = (data: unknown): LiveToolResponse => {
  if (!isRecord(data)) return failedToolResponse();
  const status = data.status === 'done' ? 'done' : 'failed';
  const response = isRecord(data.response) ? data.response : null;
  if (!response) return failedToolResponse();

  const sources: AssistantSource[] = [];
  if (Array.isArray(data.sources)) {
    for (const s of data.sources) {
      if ((ASSISTANT_SOURCES as readonly unknown[]).includes(s) && !sources.includes(s as AssistantSource)) {
        sources.push(s as AssistantSource);
      }
    }
  }

  if (status === 'failed') return { status, response, sources };

  const out: LiveToolResponse = { status, response, sources };
  if (data.proposal !== undefined && data.proposal !== null) {
    const proposal = cleanProposal(data.proposal);
    if (!proposal) return { status: 'failed', response: { error: 'proposal_unavailable' }, sources: [] };
    out.proposal = proposal;
  }
  if (data.openScreen !== undefined && data.openScreen !== null) {
    const openScreen = cleanOpenScreen(data.openScreen);
    if (!openScreen) return { status: 'failed', response: { error: 'screen_unavailable' }, sources: [] };
    out.openScreen = openScreen;
  }
  return out;
};

/**
 * The function responses for `session.sendToolResponse`: one per result, in
 * order. A result without a name is dropped (Gemini cannot match it); a
 * response that is not an object becomes `{ error: 'tool_unavailable' }`; an
 * empty id is left out.
 */
export const toFunctionResponses = (
  results: readonly { id?: string; name: string; response: unknown }[],
): LiveFunctionResponse[] => {
  const out: LiveFunctionResponse[] = [];
  for (const result of results) {
    if (!result || typeof result.name !== 'string' || !result.name) continue;
    const response = isRecord(result.response) ? result.response : { ...TOOL_UNAVAILABLE_RESPONSE };
    out.push({
      ...(typeof result.id === 'string' && result.id ? { id: result.id } : {}),
      name: result.name,
      response,
    });
  }
  return out;
};
