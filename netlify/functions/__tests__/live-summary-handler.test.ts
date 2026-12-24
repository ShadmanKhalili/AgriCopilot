import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateContent = vi.fn();

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  ThinkingLevel: { LOW: 'LOW' },
}));
vi.mock('../_shared/auth.ts', () => ({ authenticate: vi.fn() }));
vi.mock('../_shared/app-check.ts', () => ({ verifyAppCheck: vi.fn() }));
vi.mock('../_shared/ip-limit.ts', () => ({
  aiCallsPerIpPerMinute: vi.fn(() => 30),
  checkIpRateLimit: vi.fn(() => ({ allowed: true })),
  extractClientIp: vi.fn(() => '1.2.3.4'),
}));
vi.mock('../_shared/moderation-events.ts', () => ({ recordModerationEvent: vi.fn(async () => {}) }));
vi.mock('../_shared/usage-quota.ts', () => ({
  DAILY_CAPACITY_ERROR: 'daily_capacity',
  chargeGlobalAiCall: vi.fn(),
  countAiUsageToday: vi.fn(),
  dailyAiLimit: vi.fn(() => 10),
  dailyLimitMessage: vi.fn(() => 'daily limit'),
  getUserPlan: vi.fn(async () => 'free'),
  globalCapKnownReached: vi.fn(() => false),
  recordAiUsage: vi.fn(),
  utcDayNumber: vi.fn(() => 20000),
}));

import * as auth from '../_shared/auth.ts';
import * as appCheck from '../_shared/app-check.ts';
import * as quota from '../_shared/usage-quota.ts';
import { recordModerationEvent } from '../_shared/moderation-events.ts';
import handler from '../live-summary.ts';

const goodBody = {
  lang: 'bn',
  kind: 'video',
  turns: [
    { role: 'user', text: 'আমার ধানের পাতা হলুদ হচ্ছে, কী করব?' },
    { role: 'assistant', text: 'এটি নাইট্রোজেনের অভাব হতে পারে। জমিতে ইউরিয়া সার দিন।' },
  ],
  actions: [{ name: 'propose_add_reminder', status: 'done' }],
};

const call = (body: unknown, init: RequestInit = {}) =>
  handler(
    new Request('http://localhost/api/live-summary', {
      method: 'POST',
      headers: { authorization: 'Bearer tok' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      ...init,
    })
  );

const aiText = (summary: string) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary }) }] } }] });

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-key';
  generateContent.mockReset();
  vi.mocked(auth.authenticate).mockResolvedValue({ user: { uid: 'u1', isGuest: false } as any, reason: undefined } as any);
  vi.mocked(appCheck.verifyAppCheck).mockResolvedValue({ ok: true } as any);
  vi.mocked(quota.countAiUsageToday).mockReset().mockResolvedValue(0);
  vi.mocked(quota.recordAiUsage).mockReset().mockResolvedValue(true);
  vi.mocked(quota.chargeGlobalAiCall).mockReset().mockResolvedValue({ ok: true, enabled: true } as any);
  vi.mocked(recordModerationEvent).mockClear();
});

describe('POST /api/live-summary', () => {
  it('answers 405 to a GET and 401 without a user or App Check', async () => {
    expect((await handler(new Request('http://localhost/api/live-summary'))).status).toBe(405);
    vi.mocked(auth.authenticate).mockResolvedValueOnce({ user: null, reason: 'missing_token' } as any);
    expect((await call(goodBody)).status).toBe(401);
    vi.mocked(appCheck.verifyAppCheck).mockResolvedValueOnce({ ok: false } as any);
    const r = await call(goodBody);
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'app_check' });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each([
    ['not JSON', 'nope', 400],
    ['no farmer turn', { ...goodBody, turns: [{ role: 'assistant', text: 'hello' }] }, 400],
    ['a bad status', { ...goodBody, actions: [{ name: 'a', status: 'saved' }] }, 400],
    ['too many turns', { ...goodBody, turns: Array.from({ length: 41 }, () => ({ role: 'user', text: 'x' })) }, 400],
  ])('charges nothing and calls no model for %s', async (_label, body, status) => {
    const r = await call(body);
    expect(r.status).toBe(status);
    expect(quota.chargeGlobalAiCall).not.toHaveBeenCalled();
    expect(quota.recordAiUsage).not.toHaveBeenCalled();
    expect(quota.countAiUsageToday).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('charges one text unit, then returns the AI summary', async () => {
    const summary = 'আপনি ধানের পাতা হলুদ হওয়ার কথা জানতে চেয়েছিলেন। রিমাইন্ডার সেভ হয়েছে।';
    generateContent.mockImplementation(async () => {
      // The charge has happened by the time the model is called.
      expect(quota.recordAiUsage).toHaveBeenCalledTimes(1);
      return aiText(summary);
    });
    const r = await call(goodBody);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ summary, source: 'ai' });
    expect(quota.chargeGlobalAiCall).toHaveBeenCalledWith('text', 1, undefined, false);
    expect(quota.recordAiUsage).toHaveBeenCalledWith('u1', 'tok', 20000, 'text');
    expect(generateContent).toHaveBeenCalledTimes(1);
    const config = generateContent.mock.calls[0][0].config;
    expect(config.responseMimeType).toBe('application/json');
    expect(config.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  });

  it('returns the rule summary when the AI text is refused or the model fails, still charged once', async () => {
    generateContent.mockResolvedValueOnce(aiText('৯৯৯ টাকা খরচ হয়েছে।'));
    let r = await call(goodBody);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ source: 'rules' });
    generateContent.mockRejectedValueOnce(new Error('boom secret detail'));
    r = await call(goodBody);
    expect(r.status).toBe(200);
    const json = await r.json();
    expect(json.source).toBe('rules');
    expect(JSON.stringify(json)).not.toContain('secret');
    expect(quota.recordAiUsage).toHaveBeenCalledTimes(2);
  });

  it('answers 429 with the limit when the daily allowance is used up, before any charge', async () => {
    vi.mocked(quota.countAiUsageToday).mockResolvedValue(10);
    const r = await call(goodBody);
    expect(r.status).toBe(429);
    expect(await r.json()).toMatchObject({ limit: 10, used: 10 });
    expect(quota.chargeGlobalAiCall).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('answers 503 daily_capacity when the global cap is reached, without calling the model', async () => {
    vi.mocked(quota.chargeGlobalAiCall).mockResolvedValue({ ok: false, reason: 'daily_capacity', count: 5, cap: 5 } as any);
    const r = await call(goodBody);
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ error: 'daily_capacity', code: 'daily_capacity' });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('takes none of the farmer\'s own calls when the app is already known to be out of budget', async () => {
    vi.mocked(quota.globalCapKnownReached).mockReturnValueOnce(true);
    const r = await call(goodBody);
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ code: 'daily_capacity' });
    expect(quota.recordAiUsage).not.toHaveBeenCalled();
  });

  it('answers 429 with the limit when the recount shows the limit passed', async () => {
    vi.mocked(quota.countAiUsageToday).mockResolvedValueOnce(9).mockResolvedValueOnce(11);
    const r = await call(goodBody);
    expect(r.status).toBe(429);
    expect(await r.json()).toMatchObject({ limit: 10, used: 11 });
    expect(quota.chargeGlobalAiCall).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('answers 503 when the usage counter or the reservation fails', async () => {
    vi.mocked(quota.countAiUsageToday).mockResolvedValueOnce(null);
    expect((await call(goodBody)).status).toBe(503);
    vi.mocked(quota.recordAiUsage).mockResolvedValueOnce(false);
    expect((await call(goodBody)).status).toBe(503);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('answers 400 SAFETY_BLOCK when the model blocks, and records the event without text', async () => {
    generateContent.mockResolvedValueOnce({ promptFeedback: { blockReason: 'SAFETY' }, candidates: [] });
    const r = await call(goodBody);
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ code: 'SAFETY_BLOCK' });
    expect(recordModerationEvent).toHaveBeenCalledTimes(1);
  });
});
