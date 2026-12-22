import { nextGuestConsultationId } from '../../../src/utils/guestConsultations';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALERTS_PER_UID_PER_HOUR,
  EXPERT_INBOX_URL,
  MAX_FALLBACK_EXPERTS,
  __resetExpertAlertLimitsForTests,
  checkEligibility,
  countHourly,
  expertAlertMessage,
  handleExpertAlertRequest,
  parseAlertBody,
  safeLabel,
  type ExpertAlertDeps,
} from './expert-alert-core';

const NOW = Date.parse('2026-12-05T06:00:00.000Z');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const DOC_NAME = 'projects/p/databases/(default)/documents/consultations/abc123';

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const requestDoc = (overrides: Record<string, any> = {}) => {
  const fields: Record<string, any> = {
    farmerId: { stringValue: 'farmer1' },
    farmerName: { stringValue: 'Rahim Mia' },
    expertId: { stringValue: 'expert1' },
    status: { stringValue: 'requested' },
    createdAt: { stringValue: minutesAgo(1) },
    consentRevoked: { booleanValue: false },
    crop: { stringValue: 'ধান' },
    district: { stringValue: 'খুলনা' },
    upazila: { stringValue: 'ডুমুরিয়া' },
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete fields[key];
    else fields[key] = value;
  }
  return { name: DOC_NAME, updateTime: '2026-12-05T05:59:00.000000Z', fields };
};

interface Setup {
  doc?: any;
  readStatus?: number;
  commitOk?: boolean[];
  expertStatus?: string;
  fallback?: string[];
  user?: { uid: string } | null;
  appCheck?: boolean;
  push?: boolean;
}

const setup = (s: Setup = {}) => {
  const commits: any[] = [];
  const commitOk = [...(s.commitOk ?? [true])];
  const adminFetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    if (path.startsWith('/documents/consultations/')) {
      if (s.readStatus) return jsonRes(s.readStatus, {});
      return jsonRes(200, s.doc ?? requestDoc());
    }
    if (path === '/documents:commit') {
      commits.push(JSON.parse(String(init.body)));
      return jsonRes(commitOk.shift() ?? true ? 200 : 400, {});
    }
    if (path.startsWith('/documents/experts_public/')) {
      return jsonRes(200, { fields: { status: { stringValue: s.expertStatus ?? 'active' } } });
    }
    if (path === '/documents:runQuery') {
      return jsonRes(
        200,
        (s.fallback ?? []).map((uid) => ({ document: { name: `projects/p/databases/d/documents/experts_public/${uid}` } }))
      );
    }
    return jsonRes(404, {});
  });
  const sendPushToUser = vi.fn(async () => 1);
  const deps: ExpertAlertDeps = {
    authenticate: async () => ({ user: s.user === undefined ? { uid: 'farmer1' } : s.user }),
    verifyAppCheck: async () => ({ ok: s.appCheck ?? true }),
    adminFetch,
    sendPushToUser,
    pushConfigured: () => s.push ?? true,
    clientIp: () => '203.0.113.9',
    now: () => NOW,
  };
  return { deps, adminFetch, sendPushToUser, commits };
};

const post = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/expert-alert', {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });

beforeEach(() => __resetExpertAlertLimitsForTests());

describe('parseAlertBody', () => {
  it('accepts a plain Firestore id', () => {
    expect(parseAlertBody('{"requestId":"Ab12Cd34Ef56Gh78Ij90"}')).toBe('Ab12Cd34Ef56Gh78Ij90');
  });
  it('accepts the fixed id of a guest request', () => {
    const id = nextGuestConsultationId('Ab12Cd34Ef56Gh78Ij90Kl12Mn34', []);
    expect(parseAlertBody(JSON.stringify({ requestId: id }))).toBe('Ab12Cd34Ef56Gh78Ij90Kl12Mn34_g1');
  });
  it('refuses paths, empty, odd types and junk', () => {
    expect(parseAlertBody('{"requestId":"a/b"}')).toBeNull();
    expect(parseAlertBody('{"requestId":""}')).toBeNull();
    expect(parseAlertBody('{"requestId":5}')).toBeNull();
    expect(parseAlertBody('not json')).toBeNull();
    expect(parseAlertBody('')).toBeNull();
  });
});

describe('checkEligibility', () => {
  const base = { farmerId: 'u1', status: 'requested', createdAt: minutesAgo(2), consentRevoked: false };
  it('allows a fresh own request', () => {
    expect(checkEligibility(base, 'u1', NOW)).toBe('ok');
  });
  it('hides another farmer’s request as not found', () => {
    expect(checkEligibility(base, 'u2', NOW)).toBe('not_found');
    expect(checkEligibility(null, 'u1', NOW)).toBe('not_found');
  });
  it('refuses old, future, alerted, moved-on or revoked requests', () => {
    expect(checkEligibility({ ...base, createdAt: minutesAgo(11) }, 'u1', NOW)).toBe('not_eligible');
    expect(checkEligibility({ ...base, createdAt: minutesAgo(-5) }, 'u1', NOW)).toBe('not_eligible');
    expect(checkEligibility({ ...base, alertedAt: true }, 'u1', NOW)).toBe('not_eligible');
    expect(checkEligibility({ ...base, status: 'accepted' }, 'u1', NOW)).toBe('not_eligible');
    expect(checkEligibility({ ...base, consentRevoked: true }, 'u1', NOW)).toBe('not_eligible');
    expect(checkEligibility({ ...base, createdAt: 'yesterday' }, 'u1', NOW)).toBe('not_eligible');
  });
});

describe('message', () => {
  it('says crop and district only, and opens the expert inbox', () => {
    const m = expertAlertMessage({ crop: 'ধান', district: 'খুলনা', farmerId: 'x' } as any, 'abc');
    expect(m.titleBn).toBe('নতুন প্রশ্ন: ধান · খুলনা');
    expect(m.url).toBe(EXPERT_INBOX_URL);
    expect(JSON.stringify(m)).not.toContain('x"');
  });
  it('falls back to a plain line when the farmer shared neither', () => {
    expect(expertAlertMessage({ crop: '', district: '' }, 'abc').titleBn).toBe('নতুন প্রশ্ন এসেছে');
  });
  it('strips digits, links and symbols from typed labels', () => {
    expect(safeLabel('Rice 01711-000000')).toBe('Rice -');
    expect(safeLabel('ধান http://x.y')).toBe('ধান http x y');
    expect(safeLabel('a'.repeat(50))).toHaveLength(24);
    expect(safeLabel(42)).toBe('');
  });
});

describe('countHourly', () => {
  it('allows up to the limit in an hour, then resets', () => {
    for (let i = 0; i < 3; i += 1) expect(countHourly('k', 3, NOW)).toBe(true);
    expect(countHourly('k', 3, NOW)).toBe(false);
    expect(countHourly('k', 3, NOW + 60 * 60 * 1000)).toBe(true);
  });
});

describe('handleExpertAlertRequest', () => {
  it('marks the request and tells the named active expert, without personal data', async () => {
    const { deps, commits, sendPushToUser } = setup();
    const res = await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(commits).toHaveLength(1);
    const write = commits[0].writes[0];
    expect(write.updateMask.fieldPaths).toEqual(['alertedAt']);
    expect(write.currentDocument.updateTime).toBe('2026-12-05T05:59:00.000000Z');
    expect(sendPushToUser).toHaveBeenCalledTimes(1);
    const [uid, message] = sendPushToUser.mock.calls[0] as unknown as [string, any];
    expect(uid).toBe('expert1');
    const text = JSON.stringify(message);
    expect(text).not.toContain('Rahim');
    expect(text).not.toContain('ডুমুরিয়া');
    expect(text).not.toContain('farmer1');
  });

  it('refuses without a token or App Check, and other methods', async () => {
    expect((await handleExpertAlertRequest(post({ requestId: 'a' }), setup({ user: null }).deps)).status).toBe(401);
    expect((await handleExpertAlertRequest(post({ requestId: 'a' }), setup({ appCheck: false }).deps)).status).toBe(401);
    expect((await handleExpertAlertRequest(post(null, 'GET'), setup().deps)).status).toBe(405);
  });

  it('refuses a bad body', async () => {
    const { deps, adminFetch } = setup();
    expect((await handleExpertAlertRequest(post({ requestId: '../x' }), deps)).status).toBe(400);
    expect(adminFetch).not.toHaveBeenCalled();
  });

  it('answers 404 for a missing request or one that is not the caller’s, and sends nothing', async () => {
    const missing = setup({ readStatus: 404 });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), missing.deps)).status).toBe(404);
    const other = setup({ user: { uid: 'someoneElse' } });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), other.deps)).status).toBe(404);
    expect(other.commits).toHaveLength(0);
    expect(other.sendPushToUser).not.toHaveBeenCalled();
  });

  it('does not announce twice or announce an old request', async () => {
    const alerted = setup({ doc: requestDoc({ alertedAt: { stringValue: minutesAgo(1) } }) });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), alerted.deps)).status).toBe(409);
    const old = setup({ doc: requestDoc({ createdAt: { stringValue: minutesAgo(15) } }) });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), old.deps)).status).toBe(409);
    expect(alerted.sendPushToUser).not.toHaveBeenCalled();
    expect(old.sendPushToUser).not.toHaveBeenCalled();
  });

  it('sends nothing when the mark is lost twice (someone else announced it)', async () => {
    const { deps, sendPushToUser, commits } = setup({ commitOk: [false, false] });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps)).status).toBe(409);
    expect(commits).toHaveLength(2);
    expect(sendPushToUser).not.toHaveBeenCalled();
  });

  it('skips a paused expert but still marks the request', async () => {
    const { deps, sendPushToUser, commits } = setup({ expertStatus: 'paused' });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps)).status).toBe(200);
    expect(commits).toHaveLength(1);
    expect(sendPushToUser).not.toHaveBeenCalled();
  });

  it('falls back to all active experts (capped, never the farmer) when no expert is named', async () => {
    const many = Array.from({ length: 40 }, (_, i) => `e${i}`);
    const { deps, sendPushToUser } = setup({ doc: requestDoc({ expertId: undefined }), fallback: ['farmer1', ...many] });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps)).status).toBe(200);
    const uids = sendPushToUser.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(uids).not.toContain('farmer1');
    expect(uids.length).toBeLessThanOrEqual(MAX_FALLBACK_EXPERTS);
  });

  it('does nothing (and marks nothing) when push is not configured', async () => {
    const { deps, adminFetch } = setup({ push: false });
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps)).status).toBe(200);
    expect(adminFetch).not.toHaveBeenCalled();
  });

  it('limits calls per uid an hour', async () => {
    const { deps } = setup({ readStatus: 404 });
    for (let i = 0; i < ALERTS_PER_UID_PER_HOUR; i += 1) {
      expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps)).status).toBe(404);
    }
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps)).status).toBe(429);
  });

  it('also honours the count shared by every server', async () => {
    const { deps, adminFetch } = setup();
    const limited = { ...deps, countAlert: async () => ALERTS_PER_UID_PER_HOUR + 1 };
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), limited)).status).toBe(429);
    expect(adminFetch).not.toHaveBeenCalled();
    const unknown = { ...deps, countAlert: async () => null };
    expect((await handleExpertAlertRequest(post({ requestId: 'abc123' }), unknown)).status).toBe(200);
  });

  it('never leaks error details', async () => {
    const { deps } = setup({ readStatus: 500 });
    const res = await handleExpertAlertRequest(post({ requestId: 'abc123' }), deps);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Something went wrong.' });
  });
});
