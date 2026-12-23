/**
 * Phase 12: tools in a Gemini Live session (docs/PHASE12_LIVE_TOOLS_SPEC.md).
 *
 * - `LIVE_TOOL_DECLARATIONS`: the exact tool list the Live token locks
 *   (`live-token.ts`): the Phase 9 read tools, the Phase 10 `propose_*` tools
 *   and `open_screen`, i.e. `/api/assistant`'s `TOOL_DECLARATIONS`. The Live
 *   API takes the same function-declaration format, so nothing is converted.
 * - `handleLiveToolRequest`: the core of `POST /api/live-tool`. The browser
 *   receives a `toolCall` from Gemini and asks the server to run it; the
 *   server runs it through the same executors as `/api/assistant`
 *   (`createAssistantTools`), for the verified uid only, and returns what the
 *   browser sends back to Gemini plus the card / button to show.
 *
 * This file makes no Gemini call and charges no AI quota (the Live session was
 * charged when its token was minted), but calls are metered: a per-IP minute
 * limit in this process and a per-uid daily cap on a server-only counter
 * (`liveUsage/{uid}_{day}.toolCalls`). Write tools never write: they return a
 * proposal the farmer confirms with a tap. Error details never reach the
 * caller. Every dependency (auth, App Check, Firestore, feeds) is injected so
 * the core is tested without the network; `live-tool.ts` wires the real ones.
 */

import {
  collectSources,
  roundCoord,
  validateTodayReading,
  type AssistantLang,
  type AssistantProposal,
  type AssistantSource,
  type OpenScreen,
  type TodayReading,
  type ToolDeclaration,
  type ToolResult,
  type ToolRunner,
} from './assistant-core.ts';
import { TOOL_DECLARATIONS, createAssistantTools, type AssistantToolContext, type AssistantToolDeps } from './assistant-tools.ts';
import { isToolArgError } from './assistant-actions.ts';
import { dhakaDay, type FarmerFacts } from './farmer-context.ts';
import { checkIpRateLimit } from './ip-limit.ts';
import { incrementAdminCounter, liveUsageDocPath, type AdminFetchLike } from './usage-quota.ts';

// ---------------------------------------------------------------------------
// The locked tool list
// ---------------------------------------------------------------------------

/** A deep copy, so the token params can never share (or change) the assistant's objects. */
const copyDeclarations = (list: ToolDeclaration[], nonBlocking = false): ToolDeclaration[] =>
  JSON.parse(JSON.stringify(list)).map((decl: ToolDeclaration) =>
    nonBlocking ? { ...decl, behavior: 'NON_BLOCKING' as const } : decl
  );

/**
 * The tools a Live session gets: `/api/assistant`'s list in the same order,
 * marked `NON_BLOCKING` so Gemini 4 Live accepts them in both Fast Default and
 * Deeper Thinking modes without blocking conversation audio.
 */
export const LIVE_TOOL_DECLARATIONS: ToolDeclaration[] = copyDeclarations(TOOL_DECLARATIONS, true);

export const LIVE_TOOL_NAMES: readonly string[] = LIVE_TOOL_DECLARATIONS.map((d) => d.name);

/** A fresh copy for each token, for `liveConnectConstraints.config.tools`. */
export const liveToolsConfig = (): Array<{ functionDeclarations: ToolDeclaration[] }> => [
  { functionDeclarations: copyDeclarations(LIVE_TOOL_DECLARATIONS) },
];

// ---------------------------------------------------------------------------
// The request
// ---------------------------------------------------------------------------

export const MAX_LIVE_TOOL_BODY_BYTES = 16 * 1024;
export const MAX_LIVE_TOOL_ARGS_BYTES = 4 * 1024;
export const MAX_FARMER_TEXTS = 3;
export const MAX_FARMER_TEXT_CHARS = 2000;
/**
 * The whole call after the body is read (daily counter, farmer facts and the
 * tool together) gets this long, so the server answers within about 6.5 s and
 * well before the client gives up at 8 s.
 */
export const LIVE_TOOL_TIMEOUT_MS = 6_000;
/** The farmer facts get at most this much of `LIVE_TOOL_TIMEOUT_MS`. */
export const LIVE_FACTS_TIMEOUT_MS = 2_000;
/** The daily counter write gets at most this much of it. */
export const LIVE_TOOL_COUNTER_TIMEOUT_MS = 1_000;
/** Per-uid `/api/live-tool` calls per UTC day (`LIVE_TOOL_DAILY_CALLS`, default 150). */
export const liveToolDailyCap = (): number => {
  const value = Math.trunc(Number(process.env.LIVE_TOOL_DAILY_CALLS));
  return Number.isFinite(value) && value > 0 ? Math.min(10_000, value) : 150;
};
/** Per-IP calls a minute, in-process (same as the Netlify config's rate limit). */
export const LIVE_TOOL_CALLS_PER_IP_PER_MINUTE = 60;

/**
 * The executors that read the farmer facts (`createAssistantTools`): the
 * season, money, area and task tools, and the weather tools when the request
 * has no location (the farm profile's point is used then). The others
 * (market price, disease lookup, proposals, open_screen) never need them.
 */
const WEATHER_TOOLS = new Set(['get_today_farm_actions', 'get_week_forecast']);
const FACTS_TOOLS = new Set(['get_my_season', 'get_my_money', 'get_area_warnings', 'get_open_tasks']);
export const liveToolNeedsFacts = (req: Pick<LiveToolRequest, 'name' | 'location'>): boolean =>
  FACTS_TOOLS.has(req.name) || (WEATHER_TOOLS.has(req.name) && !req.location);

export interface LiveToolRequest {
  name: string;
  args: Record<string, unknown>;
  lang: AssistantLang;
  /** The farmer's last ≤ 3 utterances (Live input transcription), newest last. */
  farmerTexts: string[];
  /** Rounded to 2 decimals. */
  location: { lat: number; lon: number } | null;
  /** A valid, recent client reading; null when absent or invalid (ignored, never a 400). */
  today: TodayReading | null;
}

export interface LiveToolResponse {
  status: 'done' | 'failed';
  /** What the client sends back to Gemini as the functionResponse `response`. */
  response: Record<string, unknown>;
  proposal?: AssistantProposal;
  openScreen?: OpenScreen;
  sources: AssistantSource[];
}

export type LiveToolValidation =
  | { ok: true; value: LiveToolRequest }
  | { ok: false; status: number; error: string; code?: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** Control characters out (newlines kept as spaces), NFC, trimmed. */
const tidy = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const bad = (error: string, code?: string): LiveToolValidation => ({ ok: false, status: 400, error, ...(code ? { code } : {}) });

/** Check a raw request body. Never throws. `nowMs` dates the `today` reading. */
export const validateLiveToolRequest = (raw: string, nowMs: number = Date.now()): LiveToolValidation => {
  if (typeof raw !== 'string' || raw.length === 0) return bad('Missing request body.');
  if (raw.length > MAX_LIVE_TOOL_BODY_BYTES * 4 || byteLength(raw) > MAX_LIVE_TOOL_BODY_BYTES) {
    return { ok: false, status: 413, error: 'That request is too large.' };
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad('Invalid JSON body.');
  }
  if (!isObject(body)) return bad('Invalid request.');

  if (body.lang !== 'bn' && body.lang !== 'en') return bad('Invalid lang.');
  const lang = body.lang;

  if (typeof body.name !== 'string' || !LIVE_TOOL_NAMES.includes(body.name)) return bad('Unknown tool.', 'unknown_tool');
  const name = body.name;

  let args: Record<string, unknown> = {};
  if (body.args !== undefined && body.args !== null) {
    if (!isObject(body.args)) return bad('Invalid args.');
    if (byteLength(JSON.stringify(body.args)) > MAX_LIVE_TOOL_ARGS_BYTES) return bad('The tool arguments are too large.');
    args = body.args;
  }

  const farmerTexts: string[] = [];
  if (body.farmerTexts !== undefined && body.farmerTexts !== null) {
    if (!Array.isArray(body.farmerTexts) || body.farmerTexts.length > MAX_FARMER_TEXTS) return bad('Invalid farmerTexts.');
    for (const t of body.farmerTexts) {
      if (typeof t !== 'string' || t.length > MAX_FARMER_TEXT_CHARS) return bad('Invalid farmerTexts.');
      const text = tidy(t);
      if (text) farmerTexts.push(text);
    }
  }

  let location: LiveToolRequest['location'] = null;
  if (body.location !== undefined && body.location !== null) {
    const loc = body.location;
    if (!isObject(loc) || !isFiniteNumber(loc.lat) || !isFiniteNumber(loc.lon)) return bad('Invalid location.');
    if (Math.abs(loc.lat) > 90 || Math.abs(loc.lon) > 180) return bad('Invalid location.');
    location = { lat: roundCoord(loc.lat), lon: roundCoord(loc.lon) };
  }

  const today = body.today === undefined || body.today === null ? null : validateTodayReading(body.today, nowMs);

  return { ok: true, value: { name, args, lang, farmerTexts, location, today } };
};

// ---------------------------------------------------------------------------
// Running one tool
// ---------------------------------------------------------------------------

class TimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'TimeoutError';
  }
}

const withTimeout = async <T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeoutError());
    }, Math.max(1, ms));
  });
  try {
    return await Promise.race([Promise.resolve().then(() => fn(controller.signal)), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** A copy of `value` without any string equal to `secret` (the proposal id never goes to the model). */
const withoutValue = (value: unknown, secret: string): unknown => {
  if (typeof value === 'string') return value === secret ? undefined : value;
  if (Array.isArray(value)) return value.map((v) => withoutValue(v, secret)).filter((v) => v !== undefined);
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const kept = withoutValue(v, secret);
      if (kept !== undefined) out[k] = kept;
    }
    return out;
  }
  return value;
};

export interface RunLiveToolDeps {
  uid: string;
  /**
   * `loadFarmerFacts` for this uid. Called only when the tool reads facts
   * (`liveToolNeedsFacts`) and given at most `LIVE_FACTS_TIMEOUT_MS`; a throw
   * or a timeout is treated as no facts.
   */
  loadFacts: () => Promise<FarmerFacts>;
  toolDeps: AssistantToolDeps;
  /** Default `createAssistantTools`. */
  createTools?: (ctx: AssistantToolContext) => ToolRunner;
  /** The whole run, facts included (default `LIVE_TOOL_TIMEOUT_MS`). */
  timeoutMs?: number;
  /** Cap for the facts inside `timeoutMs` (default `LIVE_FACTS_TIMEOUT_MS`). */
  factsTimeoutMs?: number;
  /** The clock for the day used when no facts are loaded (default now). */
  nowMs?: number;
}

const FAILED_NOTE = 'This information could not be checked just now. Tell the farmer honestly; do not guess it.';

/** Run the one tool for the verified uid. Never throws; never returns error details. */
export const runLiveTool = async (req: LiveToolRequest, deps: RunLiveToolDeps): Promise<LiveToolResponse> => {
  const failed = (response: Record<string, unknown>): LiveToolResponse => ({ status: 'failed', response, sources: [] });
  try {
    const startedAt = Date.now();
    const budget = Math.max(1, deps.timeoutMs ?? LIVE_TOOL_TIMEOUT_MS);
    // Without facts, the day is still the Dhaka day (the proposal tools date their cards with it).
    const noFacts = (): FarmerFacts => ({ today: dhakaDay(new Date(deps.nowMs ?? Date.now())) });
    let facts: FarmerFacts = noFacts();
    if (liveToolNeedsFacts(req)) {
      try {
        facts = (await withTimeout(Math.min(budget, deps.factsTimeoutMs ?? LIVE_FACTS_TIMEOUT_MS), () => deps.loadFacts())) ?? noFacts();
      } catch {
        facts = noFacts();
      }
    }
    const remaining = Math.max(1, budget - (Date.now() - startedAt));
    const tools = (deps.createTools ?? createAssistantTools)({
      uid: deps.uid,
      lang: req.lang,
      facts: facts ?? {},
      location: req.location,
      reading: req.today,
      farmerTexts: req.farmerTexts,
      deps: deps.toolDeps,
    });

    let output: ToolResult;
    try {
      output = await withTimeout(remaining, (signal) => tools.run(req.name, req.args, signal));
    } catch (error) {
      if (isToolArgError(error)) {
        return failed({
          error: 'invalid_arguments',
          reason: String(error.reason).slice(0, 200),
          note: 'Nothing was proposed and nothing was saved. If a detail is missing or unclear, ask the farmer for it; never guess an amount, date or quantity.',
        });
      }
      return failed({ error: error instanceof TimeoutError ? 'timeout' : 'failed', note: FAILED_NOTE });
    }
    if (!isObject(output)) return failed({ error: 'failed', note: FAILED_NOTE });

    let proposal: AssistantProposal | undefined;
    let openScreen: OpenScreen | undefined;
    try {
      const made = tools.actions ? tools.actions() : null;
      proposal = Array.isArray(made?.proposals) ? made!.proposals[0] : undefined;
      openScreen = Array.isArray(made?.openScreens) ? made!.openScreens[0] : undefined;
    } catch {
      proposal = undefined;
      openScreen = undefined;
    }

    const response = (proposal ? withoutValue(output, proposal.id) : output) as Record<string, unknown>;
    return {
      status: 'done',
      response,
      ...(proposal ? { proposal } : {}),
      ...(openScreen ? { openScreen } : {}),
      sources: collectSources([output]),
    };
  } catch {
    return failed({ error: 'failed', note: FAILED_NOTE });
  }
};

// ---------------------------------------------------------------------------
// The endpoint core
// ---------------------------------------------------------------------------

export interface LiveToolHandlerDeps {
  authenticate: (request: Request) => Promise<{ user: { uid: string; isGuest?: boolean } | null; reason?: string }>;
  verifyAppCheck: (request: Request) => Promise<{ ok: boolean }>;
  /** `loadFarmerFacts(uid, { adminFetch, timeoutMs: 2500 })`. */
  loadFacts: (uid: string) => Promise<FarmerFacts>;
  adminFetch: AssistantToolDeps['adminFetch'];
  /** The weather feed for a point; the client IP is for the feed's own per-IP limit. */
  fetchWeatherFeed: (clientIp: string | null) => (lat: number, lon: number) => Promise<unknown>;
  getBulletin: AssistantToolDeps['getBulletin'];
  clientIp?: (request: Request) => string | null;
  /**
   * Count one call for this uid today and return the new count
   * (`countLiveToolCall`: an atomic increment on the server-only
   * `liveUsage/{uid}_{day}` doc, ≤ 1 s). null = the counter could not be
   * reached: a guest is refused, anyone else is allowed (the per-IP limit still applies).
   * Missing: no daily cap (tests, tools).
   */
  countToolCall?: (uid: string) => Promise<number | null>;
  createTools?: (ctx: AssistantToolContext) => ToolRunner;
  /** The whole call after the body is read: counter, facts and tool (default `LIVE_TOOL_TIMEOUT_MS`). */
  timeoutMs?: number;
  factsTimeoutMs?: number;
  now?: () => number;
}

/** `countToolCall` for the real server: the uid's `toolCalls` counter for today. */
export const countLiveToolCall = (adminFetch: AdminFetchLike, uid: string, when: Date = new Date()): Promise<number | null> =>
  incrementAdminCounter(adminFetch, liveUsageDocPath(uid, when), 'toolCalls', LIVE_TOOL_COUNTER_TIMEOUT_MS);

const DAILY_CAP_MESSAGE = {
  bn: 'আজ লাইভ সেশনে অনেকবার তথ্য দেখা হয়েছে। কাল আবার চেষ্টা করুন; লাইভ কথা বলা চালু থাকবে।',
  en: "Today's limit for live look-ups is used up. Please try again tomorrow; the live conversation still works.",
};
const COUNTER_DOWN_MESSAGE = {
  bn: 'এখন তথ্য দেখা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।',
  en: 'The look-up is busy. Please try again in a moment.',
};
const RATE_LIMIT_MESSAGE = {
  bn: 'এই সংযোগ থেকে অনেক অনুরোধ এসেছে। এক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।',
  en: 'Too many requests from this connection. Please wait a minute and try again.',
};

const jsonResponse = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/** POST /api/live-tool: auth, App Check, body, then the one tool. */
export const handleLiveToolRequest = async (request: Request, deps: LiveToolHandlerDeps): Promise<Response> => {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method Not Allowed' });
  try {
    const { user, reason } = await deps.authenticate(request);
    if (!user) {
      return jsonResponse(401, {
        error: reason === 'missing_token' ? 'Sign in to use the assistant.' : 'Your session has expired. Please sign in again.',
      });
    }
    const appCheck = await deps.verifyAppCheck(request);
    if (!appCheck.ok) return jsonResponse(401, { error: 'app_check' });

    let raw: string;
    try {
      raw = await request.text();
    } catch {
      return jsonResponse(400, { error: 'Invalid request body.' });
    }
    const checked = validateLiveToolRequest(raw, (deps.now ?? Date.now)());
    if (checked.ok === false) {
      return jsonResponse(checked.status, { error: checked.error, ...(checked.code ? { code: checked.code } : {}) });
    }
    const req = checked.value;
    const startedAt = Date.now();

    const clientIp = deps.clientIp ? deps.clientIp(request) : null;
    const ipLimit = checkIpRateLimit(clientIp, LIVE_TOOL_CALLS_PER_IP_PER_MINUTE, 'live-tool');
    if (!ipLimit.allowed) {
      return jsonResponse(429, {
        error: RATE_LIMIT_MESSAGE[req.lang],
        code: 'rate_limited',
        retryAfterSeconds: ipLimit.retryAfterSeconds,
      });
    }

    if (deps.countToolCall) {
      let count: number | null = null;
      try {
        count = await deps.countToolCall(user.uid);
      } catch {
        count = null;
      }
      if (count === null) {
        // Guest accounts are free to make, so an unknown count is not a pass for them.
        if (user.isGuest) return jsonResponse(503, { error: COUNTER_DOWN_MESSAGE[req.lang], code: 'busy' });
        console.warn('[live-tool] daily call counter unavailable; call allowed.');
      } else if (count > liveToolDailyCap()) {
        return jsonResponse(429, { error: DAILY_CAP_MESSAGE[req.lang], code: 'daily_limit' });
      }
    }

    const feed = deps.fetchWeatherFeed(clientIp);
    // A weather tool with a request location starts the feed in parallel with the facts.
    let early: { key: string; promise: Promise<unknown> } | null = null;
    if (WEATHER_TOOLS.has(req.name) && req.location && (!req.today || req.name === 'get_week_forecast')) {
      const promise = feed(req.location.lat, req.location.lon);
      promise.catch(() => {});
      early = { key: `${req.location.lat},${req.location.lon}`, promise };
    }

    const result = await runLiveTool(req, {
      uid: user.uid,
      loadFacts: () => deps.loadFacts(user.uid),
      toolDeps: {
        fetchWeatherFeed: (lat, lon) => (early && early.key === `${lat},${lon}` ? early.promise : feed(lat, lon)),
        getBulletin: deps.getBulletin,
        adminFetch: deps.adminFetch,
      },
      createTools: deps.createTools,
      // What is left of the call's budget after the counter.
      timeoutMs: Math.max(1, (deps.timeoutMs ?? LIVE_TOOL_TIMEOUT_MS) - (Date.now() - startedAt)),
      factsTimeoutMs: deps.factsTimeoutMs,
      ...(deps.now ? { nowMs: deps.now() } : {}),
    });
    return jsonResponse(200, result);
  } catch {
    return jsonResponse(500, { error: 'Something went wrong.' });
  }
};
