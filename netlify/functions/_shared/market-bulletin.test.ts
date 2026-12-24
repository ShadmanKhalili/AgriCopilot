import { beforeEach, describe, expect, it, vi } from 'vitest';

const safeFetchMock = vi.fn();
const readStoredMock = vi.fn();
const saveStoredMock = vi.fn();

vi.mock('./bulletin-store.ts', () => ({
  readStoredBulletin: () => readStoredMock(),
  saveStoredBulletin: (bulletin: unknown) => saveStoredMock(bulletin),
}));

vi.mock('./safe-url.ts', () => ({
  safeFetch: (...args: unknown[]) => safeFetchMock(...args),
  readTextWithLimit: async () => '<html>bulletin</html>',
}));

vi.mock('./market-prices.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./market-prices.ts')>();
  return {
    ...original,
    parseBulletin: () => [{ name: 'পেঁয়াজ - দেশী', low: 50, high: 60, changePct: 0, direction: 'flat' }],
  };
});

import {
  getFreshMarketBulletin,
  getMarketBulletin,
  getStaleMarketBulletin,
  loadMarketBulletin,
  REQUEST_BUDGET_MS,
  SCHEDULED_BUDGET_MS,
  refreshMarketBulletinInBackground,
  rememberMarketBulletin,
  resetMarketBulletinCacheForTests,
  type BulletinPayload,
} from './market-bulletin.ts';

import { isRecentPriceDay, priceSource } from './price-source.ts';

const oldPayload = (): BulletinPayload => ({
  source: 'test',
  sourceUrl: 'https://example.test',
  fetchedAt: '2020-01-01T00:00:00.000Z',
  stale: false,
  items: [],
  matched: [],
  missing: [],
  itemCount: 0,
});

beforeEach(() => {
  priceSource.paused = false;
  resetMarketBulletinCacheForTests();
  safeFetchMock.mockReset();
  readStoredMock.mockReset().mockResolvedValue(null);
  saveStoredMock.mockReset().mockResolvedValue(true);
  vi.useRealTimers();
});

describe('refreshMarketBulletinInBackground', () => {
  it('stores the refreshed bulletin so the next request is served fresh', async () => {
    // An old copy, past the one-hour window but inside the 24-hour stale window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T00:00:00Z'));
    rememberMarketBulletin(oldPayload());
    vi.setSystemTime(new Date('2026-11-28T03:00:00Z'));

    expect(getFreshMarketBulletin()).toBeNull();
    expect(getStaleMarketBulletin()?.fetchedAt).toBe('2020-01-01T00:00:00.000Z');

    safeFetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    refreshMarketBulletinInBackground();
    await vi.waitFor(() => expect(getFreshMarketBulletin()).not.toBeNull());

    const fresh = getFreshMarketBulletin();
    expect(fresh?.fetchedAt).not.toBe('2020-01-01T00:00:00.000Z');
    expect(fresh?.itemCount).toBe(1);
    expect(fresh?.stale).toBe(false);
    // The test page prints no date: unknown, never the fetch day.
    expect(fresh?.bulletinDate).toBeNull();
  });

  it('does not start a second fetch while one refresh is running', async () => {
    let release: (r: Response) => void = () => {};
    safeFetchMock.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve; }));

    refreshMarketBulletinInBackground();
    refreshMarketBulletinInBackground();
    refreshMarketBulletinInBackground();
    await vi.waitFor(() => expect(safeFetchMock).toHaveBeenCalledTimes(1));

    release(new Response('ok', { status: 200 }));
    await vi.waitFor(() => expect(getFreshMarketBulletin()).not.toBeNull());
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the old copy when the refresh fails, and can try again later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T00:00:00Z'));
    rememberMarketBulletin(oldPayload());
    vi.setSystemTime(new Date('2026-11-28T03:00:00Z'));

    safeFetchMock.mockResolvedValue(new Response('down', { status: 503 }));
    refreshMarketBulletinInBackground();
    // Two attempts (retry has a 700 ms real pause).
    await vi.waitFor(() => expect(safeFetchMock).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getStaleMarketBulletin()?.fetchedAt).toBe('2020-01-01T00:00:00.000Z');

    safeFetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    refreshMarketBulletinInBackground();
    await vi.waitFor(() => expect(getFreshMarketBulletin()).not.toBeNull());
  });
});

describe('loadMarketBulletin', () => {
  it('gives the slow government site its whole budget, not the 8 s default of safeFetch', async () => {
    safeFetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    await loadMarketBulletin();
    expect(safeFetchMock.mock.calls[0][2].timeoutMs).toBe(REQUEST_BUDGET_MS);
    await loadMarketBulletin({ budgetMs: SCHEDULED_BUDGET_MS });
    expect(safeFetchMock.mock.calls[1][2].timeoutMs).toBe(SCHEDULED_BUDGET_MS);
    // The app gives up at 20 s; Netlify stops a scheduled function at 30 s.
    expect(REQUEST_BUDGET_MS).toBeGreaterThan(14_000);
    expect(REQUEST_BUDGET_MS).toBeLessThan(20_000);
    expect(SCHEDULED_BUDGET_MS).toBeLessThan(30_000);
  });

  it('saves what it read for everybody else, with the time it was read', async () => {
    safeFetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    const payload = await loadMarketBulletin();
    expect(saveStoredMock).toHaveBeenCalledTimes(1);
    expect(saveStoredMock.mock.calls[0][0]).toMatchObject({ fetchedAt: payload.fetchedAt, items: payload.items, bulletinDate: null });
  });

  it('saves nothing when the source fails', async () => {
    safeFetchMock.mockResolvedValue(new Response('down', { status: 503 }));
    await expect(loadMarketBulletin({ budgetMs: 3_000 })).rejects.toThrow('503');
    // Too little time left for a second attempt, so none was made.
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    expect(saveStoredMock).not.toHaveBeenCalled();
  });
});

describe('getMarketBulletin', () => {
  const HOUR = 60 * 60 * 1000;
  const savedHoursAgo = (hours: number) => ({
    source: 'DAM',
    sourceUrl: 'https://example.test',
    fetchedAt: new Date(Date.now() - hours * HOUR).toISOString(),
    bulletinDate: null,
    items: [{ name: 'পেঁয়াজ - দেশী', low: 60, high: 64, changePct: null, direction: 'flat' }],
  });

  it('serves a recent saved copy without touching the government site', async () => {
    const saved = savedHoursAgo(1);
    readStoredMock.mockResolvedValue(saved);
    const { payload, cached } = await getMarketBulletin();
    expect(cached).toBe(true);
    expect(payload).toMatchObject({ stale: false, fetchedAt: saved.fetchedAt, itemCount: 1 });
    expect(payload.matched.some((entry) => entry.found && entry.item?.low === 60)).toBe(true);
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it('serves the last real prices, marked old and with their own time, when the site is down', async () => {
    const saved = savedHoursAgo(50);
    readStoredMock.mockResolvedValue(saved);
    safeFetchMock.mockRejectedValue(new Error('Request timed out'));
    const kept: Promise<void>[] = [];
    const { payload } = await getMarketBulletin((refresh) => kept.push(refresh));
    expect(payload).toMatchObject({ stale: true, fetchedAt: saved.fetchedAt });
    expect(kept).toHaveLength(1);
    await kept[0];
    expect(saveStoredMock).not.toHaveBeenCalled();
  });

  it('does not show prices older than a week, and never invents any', async () => {
    readStoredMock.mockResolvedValue(savedHoursAgo(24 * 8));
    safeFetchMock.mockResolvedValue(new Response('down', { status: 503 }));
    await expect(getMarketBulletin()).rejects.toThrow('503');
  });

  it('goes to the source when nothing is saved yet', async () => {
    safeFetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    const { payload, cached } = await getMarketBulletin();
    expect(cached).toBe(false);
    expect(payload.stale).toBe(false);
    // The next visitor on this instance needs neither the store nor the source.
    readStoredMock.mockClear();
    expect((await getMarketBulletin()).cached).toBe(true);
    expect(readStoredMock).not.toHaveBeenCalled();
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('while the price source is switched off', () => {
  beforeEach(() => {
    priceSource.paused = true;
  });

  it('answers at once, without the network and without the saved copy', async () => {
    readStoredMock.mockResolvedValue({ ...oldPayload(), fetchedAt: new Date().toISOString() });
    await expect(getMarketBulletin()).rejects.toThrow('switched off');
    await expect(loadMarketBulletin()).rejects.toThrow('switched off');
    expect(safeFetchMock).not.toHaveBeenCalled();
    expect(readStoredMock).not.toHaveBeenCalled();
  });
});

describe('isRecentPriceDay', () => {
  it('needs a printed date no more than three days old', () => {
    expect(isRecentPriceDay('2026-12-25', '2026-12-25')).toBe(true);
    expect(isRecentPriceDay('2026-12-22', '2026-12-25')).toBe(true);
    expect(isRecentPriceDay('2026-12-21', '2026-12-25')).toBe(false);
    expect(isRecentPriceDay('2026-12-26', '2026-12-25')).toBe(false);
    expect(isRecentPriceDay(null, '2026-12-25')).toBe(false);
    expect(isRecentPriceDay('', '2026-12-25')).toBe(false);
  });
});
