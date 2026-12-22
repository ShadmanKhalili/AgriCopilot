import type { Config } from '@netlify/functions';
import { authenticate } from './_shared/auth.ts';
import { verifyAppCheck } from './_shared/app-check.ts';
import { extractClientIp } from './_shared/ip-limit.ts';
import { adminFetch, serviceAccountConfigured } from './_shared/service-account.ts';
import { countThisHour } from './_shared/shared-limit.ts';
import { pushConfigured, sendPushToUser } from './_shared/push-send.ts';
import { handleExpertAlertRequest } from './_shared/expert-alert-core.ts';

/**
 * Phase 15: POST /api/expert-alert — `{ requestId }`. Tells the expert(s) who
 * can take a new request with one short phone notification (crop and district
 * at most). Core and rules: _shared/expert-alert-core.ts.
 *
 * Same doors as the other functions (ID token, App Check), Netlify's per-IP
 * limit below, and in-function hourly limits per uid and per IP. Each request
 * is announced once (`alertedAt`, written here only). No AI call, no charge.
 * Error details never reach the caller.
 */

export const config: Config = {
  path: '/api/expert-alert',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export default async (request: Request, _context?: unknown): Promise<Response> =>
  handleExpertAlertRequest(request, {
    authenticate,
    verifyAppCheck,
    adminFetch,
    sendPushToUser: (uid, message) => sendPushToUser(uid, message),
    pushConfigured,
    clientIp: (req) => extractClientIp(req),
    ...(serviceAccountConfigured() ? { countAlert: (uid: string) => countThisHour(adminFetch, uid, 'expertAlert') } : {}),
  });
