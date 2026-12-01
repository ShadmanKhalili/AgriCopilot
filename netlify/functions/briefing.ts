import type { Config } from '@netlify/functions';
import { authenticate } from './_shared/auth.ts';
import { verifyAppCheck } from './_shared/app-check.ts';
import { extractClientIp } from './_shared/ip-limit.ts';
import { adminFetch } from './_shared/service-account.ts';
import { loadFarmerFacts } from './_shared/farmer-context.ts';
import { fetchWeatherFeed, getBulletin } from './_shared/farm-feeds.ts';
import {
  MAX_BRIEFING_REQUEST_BYTES,
  briefingForRequest,
  readStoredBriefing,
  validateBriefingRequest,
} from './_shared/briefing-job.ts';

/**
 * Phase 11: POST /api/briefing — today's briefing for Home
 * (docs/PHASE11_HOME_BRIEFING_SPEC.md).
 *
 * Returns `{ briefing, stored }`: today's stored briefing (made by the morning
 * job, `briefing-daily.ts`) when it exists in the asked language, else a
 * rule-built one made now from the farmer facts and today's weather. That one
 * is not saved, so the morning job can still make the real one.
 *
 * No AI is ever called here and nothing is charged against the farmer's daily
 * AI allowance. Same doors as the assistant: a Firebase ID token (anonymous
 * guests allowed) and App Check; Netlify's rate limit per IP. The body
 * (`{ lang, location?, today? }`, at most 4 KB) is checked in
 * `validateBriefingRequest`; a `today` reading that fails
 * `validateTodayReading` is ignored, never a 400.
 */

export const config: Config = {
  path: '/api/briefing',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

const jsonResponse = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export default async (request: Request, _context?: unknown): Promise<Response> => {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method Not Allowed' });

  // 1. Who is asking.
  const { user, reason } = await authenticate(request);
  if (!user) {
    return jsonResponse(401, {
      error: reason === 'missing_token' ? 'Sign in to see your briefing.' : 'Your session has expired. Please sign in again.',
    });
  }
  const appCheck = await verifyAppCheck(request);
  if (!appCheck.ok) return jsonResponse(401, { error: 'app_check' });

  // 2. The body.
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BRIEFING_REQUEST_BYTES) {
    return jsonResponse(400, { error: 'Request is too large.' });
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return jsonResponse(400, { error: 'Invalid request body.' });
  }
  // `today` goes through validateTodayReading inside; a bad reading is ignored.
  const checked = validateBriefingRequest(raw, Date.now());
  if (checked.ok === false) return jsonResponse(400, { error: checked.error });

  // 3. Stored, else rule-built now. Each part that fails is simply left out.
  try {
    const clientIp = extractClientIp(request);
    const result = await briefingForRequest(
      {
        now: () => new Date(),
        readStored: (uid, date) => readStoredBriefing(adminFetch, uid, date),
        loadFacts: (uid, timeoutMs) => loadFarmerFacts(uid, { adminFetch, timeoutMs }),
        fetchWeatherFeed: fetchWeatherFeed(clientIp),
        getBulletin,
      },
      user.uid,
      checked.value
    );
    return jsonResponse(200, result);
  } catch {
    console.warn('[briefing] could not build a briefing.');
    return jsonResponse(500, { error: 'Something went wrong.' });
  }
};
