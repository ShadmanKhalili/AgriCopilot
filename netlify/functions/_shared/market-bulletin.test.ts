import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const safeFetchMock = vi.fn();
const readStoredMock = vi.fn();
const saveStoredMock = vi.fn();
const readPageMock = vi.fn();

vi.mock('./bulletin-store.ts', () => ({
  readStoredBulletin: () => readStoredMock(),
  saveStoredBulletin: (bulletin: unknown) => saveStoredMock(bulletin),
}));

vi.mock('./safe-url.ts', () => ({
  safeFetch: (...args: unknown[]) => safeFetchMock(...args),
  readTextWithLimit: async (response: Response) => response.text(),
}));

vi.mock('./pdf-text.ts', () => ({ readFirstPage: (pdf: Uint8Array) => readPageMock(pdf) }));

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

import { isRecentPriceDay, priceSource, SHEET_LIST_PAGE } from './price-source.ts';

/** The department's real sheet of 24 December 2026. */
const SHEET = JSON.parse(readFileSync(new URL('./__fixtures__/dam-sheet-2026-12-24.json', import.meta.url), 'utf8')).map(
  ([text, x, y, width]: [string, number, number, number]) => ({ text, x, y, width })
);
const FILES = 'https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/x/b/y/o/office-dam/';
const NOW = '2026-12-24T12:00:00Z';

const listPage = (...rows: Array<[day: string, url: string]>) =>
  `<table>${rows.map(([day, url]) => `<tr><td>১</td><td>${day}</td><td><a href="${url}">দেখুন</a></td></tr>`).join('')}</table>`;

/** Answers each address with its page; anything else is a 404. */
const site = (pages: Record<string, string>) =>
  safeFetchMock.mockImplementation(async (url: string) => (url in pages ? new Response(pages[url]) : new Response('', { status: 404 })));
const workingSite = () =>
  site({ [SHEET_LIST_PAGE]: listPage(['২৪-১২-২০২৬', `${FILES}24.pdf`]), [`${FILES}24.pdf`]: 'pdf' });
const fetched = () => safeFetchMock.mock.calls.map((call) => call[0]);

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
  readPageMock.mockReset().mockResolvedValue(SHEET);
  readStoredMock.mockReset().mockResolvedValue(null);
  saveStoredMock.mockReset().mockResolvedValue(true);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
});

describe('the hourly read', () => {
  it('does not open the same sheet twice, only confirms it is still the newest', async () => {
    workingSite();
    const first = await loadMarketBulletin();
    readStoredMock.mockResolvedValue({ source: first.source, sourceUrl: first.sourceUrl, fetchedAt: first.fetchedAt, bulletinDate: first.bulletinDate, items: first.items });
    safeFetchMock.mockClear();
    vi.setSystemTime(new Date('2026-12-24T13:00:00Z'));
    const again = await loadMarketBulletin();
    expect(fetched()).toEqual([SHEET_LIST_PAGE]);
    expect(again.items).toEqual(first.items);
    expect(again).toMatchObject({ stale: false, bulletinDate: '2026-12-24', fetchedAt: '2026-12-24T13:00:00.000Z' });

    site({ [SHEET_LIST_PAGE]: listPage(['২৪-১২-২০২৬', `${FILES}24b.pdf`]), [`${FILES}24b.pdf`]: 'pdf' });
    await loadMarketBulletin();
    expect(fetched()).toContain(`${FILES}24b.pdf`);
  });
});

describe('refreshMarketBulletinInBackground', () => {
  it('stores the refreshed bulletin so the next request is served fresh', async () => {
    // An old copy, past the one-hour window but inside the 24-hour stale window.
    vi.setSystemTime(new Date('2026-12-24T09:00:00Z'));
    rememberMarketBulletin(oldPayload());
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));

    expect(getFreshMarketBulletin()).toBeNull();
    expect(getStaleMarketBulletin()?.fetchedAt).toBe('2020-01-01T00:00:00.000Z');

    workingSite();
    refreshMarketBulletinInBackground();
    await vi.waitFor(() => expect(getFreshMarketBulletin()).not.toBeNull());

    const fresh = getFreshMarketBulletin();
    expect(fresh?.fetchedAt).not.toBe('2020-01-01T00:00:00.000Z');
    expect(fresh?.itemCount).toBe(4);
    expect(fresh?.stale).toBe(false);
    expect(fresh?.bulletinDate).toBe('2026-12-24');
  });

  it('does not start a second fetch while one refresh is running', async () => {
    let release: (r: Response) => void = () => {};
    safeFetchMock.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve; }));

    refreshMarketBulletinInBackground();
    refreshMarketBulletinInBackground();
    refreshMarketBulletinInBackground();
    await vi.waitFor(() => expect(safeFetchMock).toHaveBeenCalledTimes(1));

    workingSite();
    release(new Response(listPage(['২৪-১২-২০২৬', `${FILES}24.pdf`])));
    await vi.waitFor(() => expect(getFreshMarketBulletin()).not.toBeNull());
    expect(fetched()).toEqual([SHEET_LIST_PAGE, `${FILES}24.pdf`]);
  });

  it('keeps the old copy when the refresh fails, and can try again later', async () => {
    vi.setSystemTime(new Date('2026-12-24T09:00:00Z'));
    rememberMarketBulletin(oldPayload());
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));

    safeFetchMock.mockResolvedValue(new Response('down', { status: 503 }));
    refreshMarketBulletinInBackground();
    // Two attempts (retry has a 700 ms real pause).
    await vi.waitFor(() => expect(safeFetchMock).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getStaleMarketBulletin()?.fetchedAt).toBe('2020-01-01T00:00:00.000Z');

    workingSite();
    refreshMarketBulletinInBackground();
    await vi.waitFor(() => expect(getFreshMarketBulletin()).not.toBeNull());
  });
});

describe('loadMarketBulletin', () => {
  it('gives the slow government site its whole budget, not the 8 s default of safeFetch', async () => {
    workingSite();
    await loadMarketBulletin();
    for (const call of safeFetchMock.mock.calls) expect(call[2].timeoutMs).toBe(REQUEST_BUDGET_MS);
    safeFetchMock.mockClear();
    await loadMarketBulletin({ budgetMs: SCHEDULED_BUDGET_MS });
    for (const call of safeFetchMock.mock.calls) expect(call[2].timeoutMs).toBe(SCHEDULED_BUDGET_MS);
    // The app gives up at 20 s; Netlify stops a scheduled function at 30 s.
    expect(REQUEST_BUDGET_MS).toBeGreaterThan(14_000);
    expect(REQUEST_BUDGET_MS).toBeLessThan(20_000);
    expect(SCHEDULED_BUDGET_MS).toBeLessThan(30_000);
  });

  it('saves what it read for everybody else, with the time it was read', async () => {
    workingSite();
    const payload = await loadMarketBulletin();
    expect(saveStoredMock).toHaveBeenCalledTimes(1);
    expect(saveStoredMock.mock.calls[0][0]).toMatchObject({ fetchedAt: payload.fetchedAt, items: payload.items, bulletinDate: '2026-12-24' });
  });

  it('saves nothing when the source fails', async () => {
    safeFetchMock.mockResolvedValue(new Response('down', { status: 503 }));
    await expect(loadMarketBulletin({ budgetMs: 3_000 })).rejects.toThrow('503');
    // Too little time left for a second attempt, so none was made.
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    expect(saveStoredMock).not.toHaveBeenCalled();
  });
});

describe('which sheet is used', () => {
  it('names the sheet itself as the source, with the day printed on it', async () => {
    workingSite();
    const payload = await loadMarketBulletin();
    expect(payload).toMatchObject({ sourceUrl: `${FILES}24.pdf`, bulletinDate: '2026-12-24', itemCount: 4 });
    expect(payload.matched.find((m) => m.id === 'faridpur_onion')?.item).toMatchObject({ nameEn: 'New onion', low: 26, high: 35 });
    // Only the department's own site needs its missing certificate.
    expect(safeFetchMock.mock.calls.map((call) => 'intermediateCa' in call[2])).toEqual([true, false]);
  });

  it('does not use a sheet whose own date differs from the list', async () => {
    // Listed as the 23rd, but the page inside is the 24th.
    site({ [SHEET_LIST_PAGE]: listPage(['২৩-১২-২০২৬', `${FILES}23.pdf`]), [`${FILES}23.pdf`]: 'pdf' });
    await expect(loadMarketBulletin({ budgetMs: 3_000 })).rejects.toThrow('No recent price sheet');
    expect(saveStoredMock).not.toHaveBeenCalled();
  });

  it('passes over a sheet it cannot read for the day before', async () => {
    vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
    site({
      [SHEET_LIST_PAGE]: listPage(['২৫-১২-২০২৬', `${FILES}scan.pdf`], ['২৪-১২-২০২৬', `${FILES}24.pdf`]),
      [`${FILES}scan.pdf`]: 'scan',
      [`${FILES}24.pdf`]: 'pdf',
    });
    readPageMock.mockRejectedValueOnce(new Error('not a PDF'));
    expect((await loadMarketBulletin()).bulletinDate).toBe('2026-12-24');
  });

  it('never opens an old sheet or a file kept anywhere else', async () => {
    site({
      [SHEET_LIST_PAGE]: listPage(['২৪-১২-২০২৬', 'https://evil.test/office-dam/24.pdf'], ['২০-১২-২০২৬', `${FILES}20.pdf`]),
      'https://dam.gov.bd/': '<p>nothing here</p>',
    });
    await expect(loadMarketBulletin({ budgetMs: 3_000 })).rejects.toThrow('No recent price sheet');
    expect(fetched()).toEqual([SHEET_LIST_PAGE, 'https://dam.gov.bd/']);
  });

  it("finds the new year's list from the department's home page", async () => {
    const moved = '/pages/monthly-reports/wholesale-and-retail-market-prices-of-onions-and-potatoes-new1-abc';
    site({
      [SHEET_LIST_PAGE]: listPage(['২০-১২-২০২৬', `${FILES}20.pdf`]),
      'https://dam.gov.bd/': `<a href="${moved}">দর</a>`,
      [`https://dam.gov.bd${moved}`]: listPage(['২৪-১২-২০২৬', `${FILES}24.pdf`]),
      [`${FILES}24.pdf`]: 'pdf',
    });
    expect((await loadMarketBulletin()).bulletinDate).toBe('2026-12-24');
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
    workingSite();
    const { payload, cached } = await getMarketBulletin();
    expect(cached).toBe(false);
    expect(payload.stale).toBe(false);
    // The next visitor on this instance needs neither the store nor the source.
    readStoredMock.mockClear();
    expect((await getMarketBulletin()).cached).toBe(true);
    expect(readStoredMock).not.toHaveBeenCalled();
    expect(fetched()).toEqual([SHEET_LIST_PAGE, `${FILES}24.pdf`]);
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
