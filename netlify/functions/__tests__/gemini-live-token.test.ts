import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.fn();

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    authTokens = { create };
  },
}));

vi.mock('../_shared/auth.ts', () => ({
  extractBearerTokenFromHeader: (h?: string) => (h ? h.replace(/^Bearer /, '') : null),
  verifyIdToken: vi.fn(async () => ({ uid: 'u1', isGuest: false })),
}));

vi.mock('../_shared/usage-quota.ts', () => ({
  countAiUsageToday: vi.fn(async () => 0),
  dailyAiLimit: vi.fn(() => 100),
  dailyLimitMessage: vi.fn(() => 'daily limit'),
  dailyLiveSessionLimit: vi.fn(() => 10),
  getUserPlan: vi.fn(async () => 'free'),
  recordAiUsage: vi.fn(async () => true),
  utcDayNumber: vi.fn(() => 20000),
  chargeGlobalAiCall: vi.fn(async () => ({ ok: true, enabled: false })),
}));

// The farmer's records on the server (Firestore REST as the service account).
const adminFetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response('{}', { status: 404 }));
vi.mock('../_shared/service-account.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../_shared/service-account.ts')>()),
  adminFetch: (path: string, init?: RequestInit) => adminFetch(path, init),
}));

import { handler } from '../gemini-live-token.ts';
import { __resetLiveTokenLocksForTests } from '../_shared/live-token.ts';

/** Each test has its own address, so the per-minute limit of one never reaches the next. */
let testNumber = 0;
const call = (body: unknown, method = 'POST') =>
  (handler as any)(
    {
      httpMethod: method,
      headers: { authorization: 'Bearer id-token', 'x-nf-client-connection-ip': `203.0.113.${testNumber}` },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      isBase64Encoded: false,
    },
    {}
  );

beforeEach(() => {
  testNumber += 1;
  process.env.GEMINI_API_KEY = 'test-key';
  create.mockReset();
  adminFetch.mockReset();
  adminFetch.mockImplementation(async () => new Response('{}', { status: 404 }));
  __resetLiveTokenLocksForTests();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('gemini-live-token handler', () => {
  it('refuses a non-POST method', async () => {
    const res = await call({}, 'GET');
    expect(res.statusCode).toBe(405);
  });

  it('answers a Gemini failure with a generic message and never echoes the raw error', async () => {
    create.mockRejectedValue(new Error('PERMISSION_DENIED: key AIzaSySECRET123 has been suspended'));
    const res = await call({ kind: 'video', mode: 'quick', lang: 'en' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/AIzaSy|SECRET|suspended|PERMISSION_DENIED/);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('LIVE_FAILED');
    expect(body.error).toBe('Could not start the live session. Please try again.');
  });

  it('answers in Bangla when the caller asks for it', async () => {
    create.mockRejectedValue(new Error('boom'));
    const res = await call({ kind: 'voice', lang: 'bn' });
    expect(JSON.parse(res.body).error).toMatch(/[ঀ-৿]/);
  });

  it('returns the token for a valid request and passes the locked constraints to Gemini', async () => {
    create.mockResolvedValue({ name: 'auth_tokens/xyz' });
    const res = await call({ kind: 'video', mode: 'quick', lang: 'bn', farmContext: 'Rice' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).token).toBe('auth_tokens/xyz');
    const params = create.mock.calls[0][0];
    expect(params.config.liveConnectConstraints.config.systemInstruction).toContain('Rice');
    expect(params.config.lockAdditionalFields).toContain('tools');
  });

  it('locks the server tool list in the token and says so', async () => {
    create.mockResolvedValue({ name: 'auth_tokens/xyz' });
    const res = await call({ kind: 'video', mode: 'quick', lang: 'bn' });
    expect(JSON.parse(res.body).tools).toBe(true);
    const params = create.mock.calls[0][0];
    expect(params.config.liveConnectConstraints.config.tools[0].functionDeclarations.length).toBeGreaterThan(5);
    expect(params.config.lockAdditionalFields).toContain('tools');
  });

  it('mints without tools when the body asks for tools: false', async () => {
    create.mockResolvedValue({ name: 'auth_tokens/xyz' });
    const res = await call({ kind: 'video', mode: 'quick', lang: 'bn', tools: false });
    expect(JSON.parse(res.body).tools).toBe(false);
    expect(create.mock.calls[0][0].config.liveConnectConstraints.config.tools).toBeUndefined();
  });

  it('builds the farm context from the server records, the client text only as fallback', async () => {
    create.mockResolvedValue({ name: 'auth_tokens/xyz' });
    adminFetch.mockImplementation(async (path: string) =>
      path === '/documents/users/u1/farm_profile/main'
        ? new Response(
            JSON.stringify({
              name: 'projects/p/databases/(default)/documents/users/u1/farm_profile/main',
              fields: { mainCrop: { stringValue: 'potato' } },
            }),
            { status: 200 }
          )
        : new Response('{}', { status: 404 })
    );
    await call({ kind: 'video', mode: 'quick', lang: 'en', farmContext: 'Client says jute' });
    const text = create.mock.calls[0][0].config.liveConnectConstraints.config.systemInstruction;
    expect(text).toContain('FARMER CONTEXT');
    expect(text).toMatch(/potato/i);
    expect(text).not.toContain('Client says jute');
  });

  it('locks compression but not session resumption in the token', async () => {
    create.mockResolvedValue({ name: 'auth_tokens/xyz' });
    await call({ kind: 'video', mode: 'quick', lang: 'bn' });
    const params = create.mock.calls[0][0];
    const cfg = params.config.liveConnectConstraints.config;
    expect(cfg.contextWindowCompression.slidingWindow).toBeDefined();
    expect(cfg.sessionResumption).toBeUndefined();
    expect(params.config.lockAdditionalFields).not.toContain('sessionResumption');
  });

  it('rejects invalid JSON and bad inputs without calling Gemini', async () => {
    const bad = await call('{not json');
    expect(bad.statusCode).toBe(400);
    const missingKind = await call({ mode: 'quick' });
    expect(missingKind.statusCode).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses an oversized body', async () => {
    const res = await call({ kind: 'video', farmContext: 'x'.repeat(20_000) });
    expect(res.statusCode).toBe(413);
    expect(create).not.toHaveBeenCalled();
  });

  it('charges the app-wide cap only for a request that passed every check', async () => {
    const quota = await import('../_shared/usage-quota.ts');
    (quota.chargeGlobalAiCall as any).mockClear();
    create.mockResolvedValue({ name: 'auth_tokens/t1' });
    await call({ kind: 'nonsense' });
    await call({ kind: 'video', farmContext: 'x'.repeat(20_000) });
    (quota.countAiUsageToday as any).mockResolvedValueOnce(100_000).mockResolvedValueOnce(100_000);
    expect((await call({ kind: 'video' })).statusCode).toBe(429);
    expect(quota.chargeGlobalAiCall).not.toHaveBeenCalled();
    expect((await call({ kind: 'video' })).statusCode).toBe(200);
    expect(quota.chargeGlobalAiCall).toHaveBeenCalledTimes(1);
  });

  it('mints at most the daily allowance when many requests arrive at the same moment', async () => {
    const quota = await import('../_shared/usage-quota.ts');
    (quota.chargeGlobalAiCall as any).mockClear();
    create.mockResolvedValue({ name: 'auth_tokens/t1' });
    let recorded = 0;
    (quota.dailyLiveSessionLimit as any).mockReturnValue(1);
    (quota.recordAiUsage as any).mockImplementation(async () => { recorded += 1; return true; });
    (quota.countAiUsageToday as any).mockImplementation(async () => { const now = recorded; await Promise.resolve(); return now; });
    const answers = await Promise.all(Array.from({ length: 10 }, () => call({ kind: 'video' })));
    expect(answers.filter((r: any) => r.statusCode === 200).length).toBeLessThanOrEqual(1);
    expect((quota.chargeGlobalAiCall as any).mock.calls.length).toBeLessThanOrEqual(1);
    (quota.dailyLiveSessionLimit as any).mockReturnValue(10);
    (quota.recordAiUsage as any).mockImplementation(async () => true);
    (quota.countAiUsageToday as any).mockImplementation(async () => 0);
  });

  it('answers 503 without minting a token when the app-wide daily cap is used up', async () => {
    const quota = await import('../_shared/usage-quota.ts');
    (quota.chargeGlobalAiCall as any).mockResolvedValueOnce({ ok: false, reason: 'daily_capacity', count: 10, cap: 10 });
    const res = await call({ kind: 'video', lang: 'en' });
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).code).toBe('daily_capacity');
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a missing App Check token when enforcement is on', async () => {
    process.env.APP_CHECK_MODE = 'enforce';
    process.env.APP_CHECK_PROJECT_NUMBER = '123';
    try {
      const res = await call({ kind: 'video', lang: 'en' });
      expect(res.statusCode).toBe(401);
      expect(JSON.parse(res.body).code).toBe('app_check');
      expect(create).not.toHaveBeenCalled();
    } finally {
      delete process.env.APP_CHECK_MODE;
      delete process.env.APP_CHECK_PROJECT_NUMBER;
    }
  });
});
