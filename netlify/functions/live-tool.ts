import type { Config } from '@netlify/functions';
import { authenticate } from './_shared/auth.ts';
import { verifyAppCheck } from './_shared/app-check.ts';
import { extractClientIp } from './_shared/ip-limit.ts';
import { adminFetch, serviceAccountConfigured } from './_shared/service-account.ts';
import { loadFarmerFacts } from './_shared/farmer-context.ts';
import { fetchWeatherFeed, getBulletin, getShopDivisions } from './_shared/farm-feeds.ts';
import { LIVE_FACTS_TIMEOUT_MS, countLiveToolCall, handleLiveToolRequest } from './_shared/live-tools.ts';

/**
 * Phase 12: POST /api/live-tool — runs ONE tool call from a Gemini Live
 * session for the verified uid (docs/PHASE12_LIVE_TOOLS_SPEC.md). Core:
 * _shared/live-tools.ts (same executors as /api/assistant).
 *
 * Same doors as /api/assistant (ID token, App Check; guests allowed), but no
 * Gemini call and no AI quota charge: the Live session was charged when its
 * token was minted. Calls are capped per IP a minute and per uid a day
 * (server-only `liveUsage` counter). Write tools only return a proposal card; nothing is saved
 * here. Error details never reach the caller.
 */

export const config: Config = {
  path: '/api/live-tool',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export default async (request: Request, _context?: unknown): Promise<Response> =>
  handleLiveToolRequest(request, {
    authenticate,
    verifyAppCheck,
    loadFacts: (uid) => loadFarmerFacts(uid, { adminFetch, timeoutMs: LIVE_FACTS_TIMEOUT_MS }),
    // Without a service account there is no counter to read; only the per-IP limits apply.
    ...(serviceAccountConfigured() ? { countToolCall: (uid: string) => countLiveToolCall(adminFetch, uid) } : {}),
    adminFetch,
    fetchWeatherFeed,
    getBulletin: () => getBulletin(),
    getShopPrices: getShopDivisions,
    clientIp: (req) => extractClientIp(req),
  });
