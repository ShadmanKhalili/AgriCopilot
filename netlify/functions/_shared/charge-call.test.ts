import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./shared-limit.ts', () => ({ countGuestAddress: vi.fn(async () => 'ok'), guestAddressFull: vi.fn(async () => false) }));
vi.mock('./usage-quota.ts', () => ({
  chargeGlobalAiCall: vi.fn(async () => ({ ok: true, enabled: true })),
  countAiUsageToday: vi.fn(),
  globalCapKnownReached: vi.fn(() => false),
  recordAiUsage: vi.fn(),
}));

import { countGuestAddress, guestAddressFull } from './shared-limit.ts';
import { chargeGlobalAiCall, countAiUsageToday, globalCapKnownReached, recordAiUsage } from './usage-quota.ts';
import { chargeAiCall } from './charge-call.ts';

const input = { uid: 'u1', isGuest: true, idToken: 't', dayNumber: 20261224, kind: 'text' as const, limit: 10, ip: '203.0.113.9' };
let recorded = 0;

beforeEach(() => {
  vi.clearAllMocks();
  recorded = 0;
  vi.mocked(recordAiUsage).mockImplementation(async () => { recorded += 1; return true; });
  vi.mocked(countAiUsageToday).mockImplementation(async () => recorded);
});

describe('chargeAiCall', () => {
  it('lets a call through and charges each count once', async () => {
    expect(await chargeAiCall(input)).toEqual({ ok: true });
    expect(countGuestAddress).toHaveBeenCalledWith(true, '203.0.113.9');
    expect(chargeGlobalAiCall).toHaveBeenCalledTimes(1);
  });

  it('a burst past the allowance takes nothing from the shared budget or the address', async () => {
    const answers = await Promise.all(Array.from({ length: 300 }, () => chargeAiCall(input)));
    expect(answers.filter((a) => a.ok).length).toBeLessThanOrEqual(10);
    expect(vi.mocked(chargeGlobalAiCall).mock.calls.length).toBeLessThanOrEqual(10);
    expect(vi.mocked(countGuestAddress).mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('does not take a farmer call when the budget is already known to be used up', async () => {
    vi.mocked(globalCapKnownReached).mockReturnValueOnce(true);
    expect(await chargeAiCall(input)).toEqual({ ok: false, why: 'capacity' });
    expect(recordAiUsage).not.toHaveBeenCalled();
  });

  it('does not take a guest call when the address is already full', async () => {
    vi.mocked(guestAddressFull).mockResolvedValueOnce(true);
    expect(await chargeAiCall(input)).toEqual({ ok: false, why: 'address' });
    expect(recordAiUsage).not.toHaveBeenCalled();
  });

  it('refuses when a count cannot be written or read, and when the address is full', async () => {
    vi.mocked(recordAiUsage).mockResolvedValueOnce(false);
    expect(await chargeAiCall(input)).toEqual({ ok: false, why: 'busy' });
    vi.mocked(countAiUsageToday).mockResolvedValueOnce(null);
    expect(await chargeAiCall(input)).toEqual({ ok: false, why: 'busy' });
    vi.mocked(countGuestAddress).mockResolvedValueOnce('limited');
    expect(await chargeAiCall(input)).toEqual({ ok: false, why: 'address' });
    vi.mocked(countGuestAddress).mockResolvedValueOnce('unavailable');
    expect(await chargeAiCall(input)).toEqual({ ok: false, why: 'busy' });
    expect(chargeGlobalAiCall).not.toHaveBeenCalled();
  });
});
