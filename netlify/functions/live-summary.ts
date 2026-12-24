import type { Config } from '@netlify/functions';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { authenticate } from './_shared/auth.ts';
import { verifyAppCheck } from './_shared/app-check.ts';
import { countGuestAddress } from './_shared/shared-limit.ts';
import { aiCallsPerIpPerMinute, checkIpRateLimit, extractClientIp } from './_shared/ip-limit.ts';
import {
  DAILY_CAPACITY_ERROR,
  chargeGlobalAiCall,
  countAiUsageToday,
  dailyAiLimit,
  dailyLimitMessage,
  getUserPlan,
  recordAiUsage,
  utcDayNumber,
} from './_shared/usage-quota.ts';
import { recordModerationEvent } from './_shared/moderation-events.ts';
import {
  SAFETY_BLOCK_CODE,
  SAFETY_BLOCK_MESSAGE,
  SERVER_SAFETY_SETTINGS,
  SERVER_SAFETY_SETTINGS_WITHOUT_JAILBREAK,
  detectSafetyBlockInChunk,
  detectSafetyBlockInError,
  isJailbreakCategoryRejection,
} from './_shared/safety-policy.ts';
import { ASSISTANT_MODEL } from './_shared/assistant-core.ts';
import {
  LIVE_SUMMARY_RESPONSE_SCHEMA,
  MAX_LIVE_SUMMARY_BYTES,
  runLiveSummary,
  validateLiveSummaryRequest,
  type LiveChargeOutcome,
  type LiveSummaryDeps,
} from './_shared/live-summary.ts';

/**
 * Phase 12: POST /api/live-summary — a short note about a finished live video
 * or voice session (docs/PHASE12_LIVE_TOOLS_SPEC.md). Pure logic and tests:
 * _shared/live-summary.ts.
 *
 * Same doors as the assistant: a Firebase ID token, App Check, a per-IP
 * ceiling, the daily allowance (one `text` unit, charged right before the one
 * model call, never for an invalid body) and the app-wide daily cap. The
 * transcript is not stored here and nothing about it is logged. The AI text is
 * used only when it passes every check; otherwise the rule summary is returned
 * (`source: 'rules'`).
 */

export const config: Config = {
  path: '/api/live-summary',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

/** The model, from AI_ASSISTANT_MODEL when it names a Gemini model. */
const MODEL = /^gemini-[a-z0-9.\-]+$/i.test(process.env.AI_ASSISTANT_MODEL || '')
  ? String(process.env.AI_ASSISTANT_MODEL)
  : ASSISTANT_MODEL;

/** Same thinking setting and fallback as the assistant: LOW on Gemini 3, dropped once if rejected. */
const THINKING_CONFIG = /^gemini-3/i.test(MODEL) ? { thinkingLevel: ThinkingLevel.LOW } : null;
let thinkingConfigDisabledForInstance = false;
let jailbreakCategoryDisabledForInstance = false;

const isThinkingConfigRejection = (error: any): boolean => {
  const status = Number(error?.status ?? error?.code);
  const message = String(error?.message || '');
  return (status === 400 || /INVALID_ARGUMENT/i.test(message)) && /thinking/i.test(message);
};

const jsonResponse = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const BUSY = 'The AI service is busy. Please try again in a moment.';

/** One JSON summary from Gemini. Throws on any failure; never logs the text. */
const geminiSummary =
  (apiKey: string): LiveSummaryDeps['generate'] =>
  async (prompt, timeoutMs) => {
    const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: Math.max(1, timeoutMs) } });
    const run = async () => {
      const response = await client.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
        config: {
          systemInstruction: prompt.system,
          temperature: 0.2,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json',
          responseSchema: LIVE_SUMMARY_RESPONSE_SCHEMA as any,
          safetySettings: (jailbreakCategoryDisabledForInstance
            ? SERVER_SAFETY_SETTINGS_WITHOUT_JAILBREAK
            : SERVER_SAFETY_SETTINGS) as any,
          ...(THINKING_CONFIG && !thinkingConfigDisabledForInstance ? { thinkingConfig: THINKING_CONFIG } : {}),
          abortSignal: AbortSignal.timeout(Math.max(1, timeoutMs)),
        },
      });
      const block = detectSafetyBlockInChunk(response);
      if (block) return { raw: '', blocked: block, model: MODEL };
      const parts: any[] = response.candidates?.[0]?.content?.parts ?? [];
      // Thought parts are the model's working, never the answer.
      const text = parts
        .filter((p) => typeof p?.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('');
      return { raw: text, model: MODEL };
    };
    try {
      return await run();
    } catch (error: any) {
      const block = detectSafetyBlockInError(error);
      if (block) return { raw: '', blocked: block, model: MODEL };
      if (!jailbreakCategoryDisabledForInstance && isJailbreakCategoryRejection(error)) {
        jailbreakCategoryDisabledForInstance = true;
        return run();
      }
      if (THINKING_CONFIG && !thinkingConfigDisabledForInstance && isThinkingConfigRejection(error)) {
        thinkingConfigDisabledForInstance = true;
        console.warn('[live-summary] The upstream rejected the thinking level; retrying with the model default.');
        return run();
      }
      throw new Error('model_failed');
    }
  };

export default async (request: Request, _context?: unknown): Promise<Response> => {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method Not Allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return jsonResponse(500, { error: 'AI service is not configured.' });

  // 1. Who is asking.
  const { user, reason } = await authenticate(request);
  if (!user) {
    return jsonResponse(401, {
      error: reason === 'missing_token' ? 'Sign in to use the assistant.' : 'Your session has expired. Please sign in again.',
    });
  }
  const appCheck = await verifyAppCheck(request);
  if (!appCheck.ok) return jsonResponse(401, { error: 'app_check' });

  const idToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const clientIp = extractClientIp(request);

  // 2. Per-IP ceiling (shared with the AI proxy's limit).
  const ipLimit = checkIpRateLimit(clientIp, aiCallsPerIpPerMinute(), 'ai-proxy');
  if (!ipLimit.allowed) {
    return jsonResponse(429, {
      error: 'Too many AI requests from this connection. Please wait a minute and try again.',
      code: 'ip_limit',
      retryAfterSeconds: ipLimit.retryAfterSeconds,
    });
  }
  // The same for guest accounts, counted across every server instance.
  const guestAddress = await countGuestAddress(user.isGuest, clientIp);
  if (guestAddress === 'limited') {
    return jsonResponse(429, {
      error: 'Too many guest AI requests from this connection. Please sign in, or try again in an hour.',
      code: 'ip_limit',
    });
  }
  if (guestAddress === 'unavailable') return jsonResponse(503, { error: BUSY });

  // 3. The body: a bad one is refused before anything is charged.
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_LIVE_SUMMARY_BYTES) {
    return jsonResponse(413, { error: 'That request is too large.' });
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return jsonResponse(400, { error: 'Invalid request body.' });
  }
  const checked = validateLiveSummaryRequest(raw);
  if (checked.ok === false) return jsonResponse(checked.status, { error: checked.error });
  const req = checked.value;

  // 4. Today's allowance, before any work.
  const dayNumber = utcDayNumber();
  const plan = await getUserPlan(user.uid, idToken, user.isGuest);
  const limit = dailyAiLimit(plan);
  const used = await countAiUsageToday(user.uid, idToken, dayNumber);
  if (used === null) return jsonResponse(503, { error: BUSY });
  if (used >= limit) return jsonResponse(429, { error: dailyLimitMessage(plan), limit, used });

  // One `text` unit and one global call, charged before the model call.
  const charge = async (): Promise<LiveChargeOutcome> => {
    const global = await chargeGlobalAiCall('text', 1, undefined, user.isGuest);
    if (!global.ok) return { ok: false, status: 503, error: DAILY_CAPACITY_ERROR, code: DAILY_CAPACITY_ERROR };
    const reserved = await recordAiUsage(user.uid, idToken, dayNumber, 'text');
    if (!reserved) return { ok: false, status: 503, error: BUSY };
    const usedNow = await countAiUsageToday(user.uid, idToken, dayNumber);
    if (usedNow === null) return { ok: false, status: 503, error: BUSY };
    if (usedNow > limit) return { ok: false, status: 429, error: dailyLimitMessage(plan), limit, used: usedNow };
    return { ok: true };
  };

  const outcome = await runLiveSummary(req, { charge, generate: geminiSummary(apiKey) });

  switch (outcome.kind) {
    case 'ok':
      return jsonResponse(200, outcome.response);
    case 'charge_failed': {
      const { status, error, code, limit: l, used: u } = outcome.outcome;
      return jsonResponse(status, {
        error,
        ...(code ? { code } : {}),
        ...(l !== undefined ? { limit: l } : {}),
        ...(u !== undefined ? { used: u } : {}),
      });
    }
    case 'blocked':
      // 400 with code SAFETY_BLOCK, as in /api/assistant.
      await recordModerationEvent(user.uid, idToken, dayNumber, {
        surface: 'text',
        reason: outcome.block.reason,
        category: outcome.block.category,
        model: outcome.model,
        severity: outcome.block.severity,
      });
      return jsonResponse(400, { error: SAFETY_BLOCK_MESSAGE, code: SAFETY_BLOCK_CODE });
  }
  return jsonResponse(500, { error: 'Something went wrong.' });
};
