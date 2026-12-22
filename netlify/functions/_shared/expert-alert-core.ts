/**
 * Phase 15 item 4: tell experts that a new request has arrived
 * (POST /api/expert-alert, docs/PHASE15_REAL_DATA_SPEC.md).
 *
 * The app creates the request itself (`consultations/{id}`, see
 * src/services/expertService.ts) and then calls this, fire-and-forget. The
 * server checks the request is real and fresh, marks it `alertedAt` so it is
 * never announced twice, and sends a short phone notification to the experts
 * who can take it.
 *
 * Who is told: the same rule the app uses to list requests to an expert. A
 * request names one expert (`expertId`), and the expert inbox lists exactly
 * the requests with their uid (`watchExpertConsultations`). So that expert is
 * told, if their public profile is still `active`. Only when a request names
 * no expert (not possible under today's rules, kept as a safety net) are all
 * active experts told, at most `MAX_FALLBACK_EXPERTS`.
 *
 * Rules kept here:
 *   - Token, then App Check, then the limits, then the body.
 *   - The request must exist, belong to the caller, be at most 10 minutes old,
 *     still be `requested` and not alerted yet. A request that is not the
 *     caller's looks exactly like one that does not exist.
 *   - `alertedAt` is written by the server only (rules keep clients off it),
 *     with an update-time precondition so two calls cannot both send.
 *   - The notification says crop and district at most, never the farmer's
 *     name, phone, words or place below district. Both are already on the
 *     listable request the expert can read.
 *   - Error details never reach the caller and are never logged with ids.
 */

import type { PushMessage } from './push-send.ts';

/** How old a request may be and still be announced. */
export const ALERT_WINDOW_MS = 10 * 60 * 1000;
/** A clock a little ahead on the phone must not make a fresh request "from the future". */
const CLOCK_SKEW_MS = 2 * 60 * 1000;
/** Experts told when a request names no expert. */
export const MAX_FALLBACK_EXPERTS = 30;
/** Calls per uid an hour. */
export const ALERTS_PER_UID_PER_HOUR = 10;
/** Calls per IP an hour. Higher than per uid: many farmers share one carrier address. */
export const ALERTS_PER_IP_PER_HOUR = 30;
/** Largest body accepted. */
export const MAX_ALERT_BODY_BYTES = 512;
/** Where a tap on the notification opens: the Experts tab, which is the inbox for an expert. */
export const EXPERT_INBOX_URL = '/#expert-hub';

export interface ExpertAlertDeps {
  authenticate: (request: Request) => Promise<{ user: { uid: string } | null; reason?: string }>;
  verifyAppCheck: (request: Request) => Promise<{ ok: boolean }>;
  adminFetch: (path: string, init?: RequestInit) => Promise<Response>;
  sendPushToUser: (uid: string, message: PushMessage) => Promise<number>;
  pushConfigured: () => boolean;
  clientIp: (request: Request) => string | null;
  /** This uid's calls this hour, counted across every server instance; null when it cannot be read. */
  countAlert?: (uid: string) => Promise<number | null>;
  now?: () => number;
}

const jsonResponse = (status: number, payload: unknown): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

// ---------------------------------------------------------------------------
// Hourly counters per warm instance, like ip-limit.ts: a cheap first floor.
// `countAlert` is the count shared by every instance.

const HOUR_MS = 60 * 60 * 1000;
const counters = new Map<string, { startedAt: number; count: number }>();
let lastSweep = 0;

/** Count one call for `key`. False once the hour's allowance is used. An empty key is always allowed. */
export const countHourly = (key: string, limit: number, now: number): boolean => {
  if (!key) return true;
  if (now - lastSweep > HOUR_MS) {
    lastSweep = now;
    for (const [k, w] of counters) if (now - w.startedAt >= HOUR_MS) counters.delete(k);
  }
  const window = counters.get(key);
  if (!window || now - window.startedAt >= HOUR_MS) {
    counters.set(key, { startedAt: now, count: 1 });
    return limit >= 1;
  }
  window.count += 1;
  return window.count <= limit;
};

export const __resetExpertAlertLimitsForTests = (): void => {
  counters.clear();
  lastSweep = 0;
};

// ---------------------------------------------------------------------------
// Pure pieces.

/** Firestore auto ids are 20 letters and digits; a guest's request is `{uid}_g1` or `_g2` (guestConsultations.ts). */
const REQUEST_ID = /^[A-Za-z0-9_-]{1,140}$/;

/** `{ requestId }` from the raw body, or null. */
export const parseAlertBody = (raw: string): string | null => {
  if (!raw || raw.length > MAX_ALERT_BODY_BYTES) return null;
  try {
    const body = JSON.parse(raw);
    const id = body && typeof body === 'object' ? body.requestId : null;
    return typeof id === 'string' && REQUEST_ID.test(id) ? id : null;
  } catch {
    return null;
  }
};

export interface RequestDoc {
  farmerId?: unknown;
  expertId?: unknown;
  status?: unknown;
  createdAt?: unknown;
  alertedAt?: unknown;
  consentRevoked?: unknown;
  crop?: unknown;
  district?: unknown;
}

export type Eligibility = 'ok' | 'not_found' | 'not_eligible';

/** Whether this caller may announce this request now. */
export const checkEligibility = (doc: RequestDoc | null, uid: string, nowMs: number): Eligibility => {
  if (!doc || typeof doc.farmerId !== 'string' || doc.farmerId !== uid) return 'not_found';
  if (doc.alertedAt !== undefined && doc.alertedAt !== null) return 'not_eligible';
  if (doc.status !== 'requested' || doc.consentRevoked === true) return 'not_eligible';
  const created = typeof doc.createdAt === 'string' ? Date.parse(doc.createdAt) : NaN;
  if (!Number.isFinite(created)) return 'not_eligible';
  if (created > nowMs + CLOCK_SKEW_MS || nowMs - created > ALERT_WINDOW_MS) return 'not_eligible';
  return 'ok';
};

/**
 * A short, safe label: letters, combining marks (Bangla vowel signs), spaces
 * and hyphens only, at most 24 characters. Digits and symbols go, so a phone
 * number or a link typed into the crop box never reaches a notification.
 */
export const safeLabel = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[^\p{L}\p{M} -]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
    .trim();
};

/** The notification: crop and district at most. */
export const expertAlertMessage = (doc: RequestDoc, requestId: string): PushMessage => {
  const parts = [safeLabel(doc.crop), safeLabel(doc.district)].filter(Boolean);
  const detail = parts.join(' · ');
  return {
    titleBn: detail ? `নতুন প্রশ্ন: ${detail}` : 'নতুন প্রশ্ন এসেছে',
    titleEn: detail ? `New question: ${detail}` : 'A new question has arrived',
    bodyBn: 'একজন কৃষক আপনার পরামর্শ চেয়েছেন। দেখতে চাপুন।',
    bodyEn: 'A farmer has asked for your advice. Tap to open.',
    url: EXPERT_INBOX_URL,
    tag: `expert-request-${requestId}`,
  };
};

// ---------------------------------------------------------------------------
// Firestore steps (admin REST).

const stringField = (fields: any, key: string): string | undefined => {
  const value = fields?.[key];
  if (!value || typeof value !== 'object') return undefined;
  if (typeof value.stringValue === 'string') return value.stringValue;
  if (typeof value.timestampValue === 'string') return value.timestampValue;
  return undefined;
};

/** The request's fields we use, plus its update time, or null when it does not exist. */
const readRequest = async (
  adminFetch: ExpertAlertDeps['adminFetch'],
  id: string
): Promise<{ doc: RequestDoc; updateTime: string; name: string } | null> => {
  const response = await adminFetch(`/documents/consultations/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('read_failed');
  const data: any = await response.json();
  if (typeof data?.name !== 'string' || typeof data?.updateTime !== 'string') return null;
  const fields = data.fields || {};
  const doc: RequestDoc = {
    farmerId: stringField(fields, 'farmerId'),
    expertId: stringField(fields, 'expertId'),
    status: stringField(fields, 'status'),
    createdAt: stringField(fields, 'createdAt'),
    crop: stringField(fields, 'crop'),
    district: stringField(fields, 'district'),
    consentRevoked: fields.consentRevoked?.booleanValue === true,
    // Present at all (any type) counts as alerted.
    alertedAt: 'alertedAt' in fields ? true : undefined,
  };
  return { doc, updateTime: data.updateTime, name: data.name };
};

/**
 * Set `alertedAt`, only if nobody changed the request since it was read.
 * True when this call won the mark.
 */
const markAlerted = async (
  adminFetch: ExpertAlertDeps['adminFetch'],
  name: string,
  updateTime: string,
  nowMs: number
): Promise<boolean> => {
  const response = await adminFetch('/documents:commit', {
    method: 'POST',
    body: JSON.stringify({
      writes: [
        {
          update: { name, fields: { alertedAt: { stringValue: new Date(nowMs).toISOString() } } },
          updateMask: { fieldPaths: ['alertedAt'] },
          currentDocument: { updateTime },
        },
      ],
    }),
  });
  return response.ok;
};

/** Is this expert's public profile active? False on any failure. */
const isActiveExpert = async (adminFetch: ExpertAlertDeps['adminFetch'], uid: string): Promise<boolean> => {
  try {
    const response = await adminFetch(`/documents/experts_public/${encodeURIComponent(uid)}`);
    if (!response.ok) return false;
    const data: any = await response.json();
    return data?.fields?.status?.stringValue === 'active';
  } catch {
    return false;
  }
};

/** Up to `MAX_FALLBACK_EXPERTS` active experts. Empty on failure. */
const activeExperts = async (adminFetch: ExpertAlertDeps['adminFetch']): Promise<string[]> => {
  try {
    const response = await adminFetch('/documents:runQuery', {
      method: 'POST',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'experts_public' }],
          where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'active' } } },
          limit: MAX_FALLBACK_EXPERTS,
        },
      }),
    });
    if (!response.ok) return [];
    const rows: any = await response.json();
    if (!Array.isArray(rows)) return [];
    return rows
      .map((row) => row?.document?.name)
      .filter((name): name is string => typeof name === 'string')
      .map((name) => name.slice(name.lastIndexOf('/') + 1))
      .slice(0, MAX_FALLBACK_EXPERTS);
  } catch {
    return [];
  }
};

/** The experts to tell about this request (never the farmer themself). */
export const recipientsFor = async (
  adminFetch: ExpertAlertDeps['adminFetch'],
  doc: RequestDoc
): Promise<string[]> => {
  const farmer = typeof doc.farmerId === 'string' ? doc.farmerId : '';
  const named = typeof doc.expertId === 'string' ? doc.expertId : '';
  if (named) {
    return named !== farmer && (await isActiveExpert(adminFetch, named)) ? [named] : [];
  }
  return (await activeExperts(adminFetch)).filter((uid) => uid && uid !== farmer);
};

// ---------------------------------------------------------------------------
// The handler.

export const handleExpertAlertRequest = async (request: Request, deps: ExpertAlertDeps): Promise<Response> => {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method Not Allowed' });

  // 1. Who is asking.
  const { user } = await deps.authenticate(request);
  if (!user) return jsonResponse(401, { error: 'unauthorized' });
  const appCheck = await deps.verifyAppCheck(request);
  if (!appCheck.ok) return jsonResponse(401, { error: 'app_check' });

  // 2. How often.
  const nowMs = (deps.now ?? Date.now)();
  const ip = deps.clientIp(request);
  if (!countHourly(`uid|${user.uid}`, ALERTS_PER_UID_PER_HOUR, nowMs) ||
      !countHourly(ip ? `ip|${ip}` : '', ALERTS_PER_IP_PER_HOUR, nowMs)) {
    return jsonResponse(429, { error: 'rate_limited' });
  }

  const shared = deps.countAlert ? await deps.countAlert(user.uid).catch(() => null) : null;
  if (shared !== null && shared > ALERTS_PER_UID_PER_HOUR) return jsonResponse(429, { error: 'rate_limited' });

  // 3. The body.
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_ALERT_BODY_BYTES) return jsonResponse(400, { error: 'bad_request' });
  let raw = '';
  try {
    raw = await request.text();
  } catch {
    return jsonResponse(400, { error: 'bad_request' });
  }
  const requestId = parseAlertBody(raw);
  if (!requestId) return jsonResponse(400, { error: 'bad_request' });

  // Nothing to send with: leave the request unmarked.
  if (!deps.pushConfigured()) return jsonResponse(200, { ok: true });

  try {
    // 4. The request, and the mark. One retry when the request changed between
    //    the read and the mark (e.g. the farmer's app touched it).
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const found = await readRequest(deps.adminFetch, requestId);
      const eligible = checkEligibility(found?.doc ?? null, user.uid, nowMs);
      if (eligible === 'not_found') return jsonResponse(404, { error: 'not_found' });
      if (eligible !== 'ok' || !found) return jsonResponse(409, { error: 'not_eligible' });
      if (!(await markAlerted(deps.adminFetch, found.name, found.updateTime, nowMs))) continue;

      // 5. Who to tell, and tell them. A failed send is not retried.
      const recipients = await recipientsFor(deps.adminFetch, found.doc);
      const message = expertAlertMessage(found.doc, requestId);
      let next = 0;
      const worker = async () => {
        while (next < recipients.length) {
          const uid = recipients[next++];
          await deps.sendPushToUser(uid, message).catch(() => 0);
        }
      };
      await Promise.all(Array.from({ length: Math.min(5, recipients.length) }, worker));
      console.log(`[expert-alert] request announced to ${recipients.length} expert(s).`);
      return jsonResponse(200, { ok: true });
    }
    return jsonResponse(409, { error: 'not_eligible' });
  } catch {
    console.warn('[expert-alert] could not announce a request.');
    return jsonResponse(500, { error: 'Something went wrong.' });
  }
};
