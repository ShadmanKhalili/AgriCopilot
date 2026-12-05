import { describe, expect, it, vi } from 'vitest';
import {
  dhakaDay,
  runPriceSnapshot,
  sameItems,
  snapshotDay,
  snapshotItems,
  type SnapshotBulletin,
} from './price-history.ts';
import { toFirestoreValue } from './service-account.ts';

const item = (name: string, low: number, high: number) => ({ name, low, high, changePct: 0, direction: 'flat' as const });

const bulletin = (over: Partial<SnapshotBulletin> = {}): SnapshotBulletin => ({
  bulletinDate: null,
  fetchedAt: '2026-12-05T06:15:00.000Z',
  matched: [
    { id: 'faridpur_onion', found: true, item: item('পেঁয়াজ', 50, 60) },
    { id: 'pabna_chili', found: true, item: item('কাঁচা মরিচ', 80, 100) },
    { id: 'dhaka_egg', found: true, item: item('ডিম', 45, 50) },
    { id: 'sugar', found: false, item: null },
  ],
  ...over,
});

// 06:15 UTC on 5 Dec = 12:15 in Dhaka on 5 Dec.
const NOW = new Date('2026-12-05T06:15:00.000Z');

type Call = { path: string; init?: RequestInit };

/** A fake admin REST endpoint: a store of days, and a log of calls. */
const fakeAdmin = (stored: Record<string, Record<string, { low: number; high: number; unit: string }>> = {}, opts: { failRead?: boolean; failWrite?: number } = {}) => {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const doc = (id: string) => ({
    name: `projects/p/databases/d/documents/priceHistory/${id}`,
    fields: { date: toFirestoreValue(id), items: toFirestoreValue(stored[id]) },
  });
  const adminFetch = vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    const method = init?.method ?? 'GET';
    if (path === '/documents:runQuery') {
      const q = JSON.parse(String(init?.body)).structuredQuery;
      if (q.where) {
        // Prune query: days on or before the cutoff in the reference value.
        const cutoff = String(q.where.fieldFilter.value.referenceValue).split('/').pop()!;
        return json(Object.keys(stored).sort().filter((id) => id <= cutoff).map((id) => ({ document: doc(id) })));
      }
      if (opts.failRead) return json({ error: 'x' }, 500);
      const ids = Object.keys(stored).sort().reverse().slice(0, q.limit);
      return json(ids.length ? ids.map((id) => ({ document: doc(id) })) : [{ readTime: 'x' }]);
    }
    const id = path.split('?')[0].split('/').pop()!;
    if (method === 'PATCH') {
      if (opts.failWrite) return json({ error: 'x' }, opts.failWrite);
      if (stored[id]) return json({ error: { status: 'ALREADY_EXISTS' } }, 409);
      const body = JSON.parse(String(init?.body));
      stored[id] = Object.fromEntries(
        Object.entries(body.fields.items.mapValue.fields).map(([k, v]: [string, any]) => [
          k,
          {
            low: Number(v.mapValue.fields.low.integerValue ?? v.mapValue.fields.low.doubleValue),
            high: Number(v.mapValue.fields.high.integerValue ?? v.mapValue.fields.high.doubleValue),
            unit: v.mapValue.fields.unit.stringValue,
          },
        ])
      );
      return json({});
    }
    if (method === 'DELETE') {
      delete stored[id];
      return json({});
    }
    return json({}, 404);
  });
  return { adminFetch, calls, stored };
};

describe('pure parts', () => {
  it('dhakaDay is UTC+6', () => {
    expect(dhakaDay(new Date('2026-12-04T17:59:00Z'))).toBe('2026-12-04');
    expect(dhakaDay(new Date('2026-12-04T18:00:00Z'))).toBe('2026-12-05');
  });

  it('snapshotItems keeps found, sane prices, with units', () => {
    const items = snapshotItems([
      ...bulletin().matched,
      { id: 'bad', found: true, item: item('x', 10, 5) },
      { id: 'Bad-Id', found: true, item: item('x', 1, 2) },
    ]);
    expect(items).toEqual({
      faridpur_onion: { low: 50, high: 60, unit: 'kg' },
      pabna_chili: { low: 80, high: 100, unit: 'kg' },
      dhaka_egg: { low: 45, high: 50, unit: 'hali' },
    });
  });

  it('snapshotDay prefers the bulletin date, never a future one', () => {
    expect(snapshotDay('2026-12-04', NOW)).toEqual({ date: '2026-12-04', dateSource: 'bulletin' });
    expect(snapshotDay('2026-12-09', NOW)).toEqual({ date: '2026-12-05', dateSource: 'fetch' });
    expect(snapshotDay(null, NOW)).toEqual({ date: '2026-12-05', dateSource: 'fetch' });
  });

  it('sameItems compares keys, low and high', () => {
    const a = { x: { low: 1, high: 2, unit: 'kg' } };
    expect(sameItems(a, { x: { low: 1, high: 2, unit: 'kg' } })).toBe(true);
    expect(sameItems(a, { x: { low: 1, high: 3, unit: 'kg' } })).toBe(false);
    expect(sameItems(a, { y: { low: 1, high: 2, unit: 'kg' } })).toBe(false);
    expect(sameItems(null, a)).toBe(false);
  });
});

describe('runPriceSnapshot', () => {
  it('stores a new day under the bulletin date, created only if absent', async () => {
    const admin = fakeAdmin();
    const result = await runPriceSnapshot({
      loadBulletin: async () => bulletin({ bulletinDate: '2026-12-05' }),
      adminFetch: admin.adminFetch,
      now: () => NOW,
    });
    expect(result).toMatchObject({ status: 'saved', date: '2026-12-05', dateSource: 'bulletin', items: 3 });
    const write = admin.calls.find((c) => c.init?.method === 'PATCH')!;
    expect(write.path).toBe('/documents/priceHistory/2026-12-05?currentDocument.exists=false');
    const fields = JSON.parse(String(write.init?.body)).fields;
    expect(fields.date).toEqual({ stringValue: '2026-12-05' });
    expect(fields.dateSource).toEqual({ stringValue: 'bulletin' });
    expect(admin.stored['2026-12-05'].faridpur_onion).toEqual({ low: 50, high: 60, unit: 'kg' });
  });

  it('skips a day already stored, without writing', async () => {
    const admin = fakeAdmin({ '2026-12-05': { faridpur_onion: { low: 1, high: 2, unit: 'kg' } } });
    const result = await runPriceSnapshot({ loadBulletin: async () => bulletin(), adminFetch: admin.adminFetch, now: () => NOW });
    expect(result.status).toBe('duplicate');
    expect(admin.calls.some((c) => c.init?.method === 'PATCH')).toBe(false);
  });

  it('treats a lost create race as a duplicate', async () => {
    const admin = fakeAdmin({}, { failWrite: 409 });
    const result = await runPriceSnapshot({ loadBulletin: async () => bulletin(), adminFetch: admin.adminFetch, now: () => NOW });
    expect(result.status).toBe('duplicate');
  });

  it('without a printed date, uses the Dhaka day but skips an unchanged page', async () => {
    const yesterday = snapshotItems(bulletin().matched);
    const admin = fakeAdmin({ '2026-12-04': yesterday });
    const same = await runPriceSnapshot({ loadBulletin: async () => bulletin(), adminFetch: admin.adminFetch, now: () => NOW });
    expect(same.status).toBe('unchanged');

    const changed = bulletin();
    changed.matched[0] = { id: 'faridpur_onion', found: true, item: item('পেঁয়াজ', 52, 62) };
    const saved = await runPriceSnapshot({ loadBulletin: async () => changed, adminFetch: admin.adminFetch, now: () => NOW });
    expect(saved).toMatchObject({ status: 'saved', date: '2026-12-05', dateSource: 'fetch' });
  });

  it('does not store an undated page when the last day cannot be read', async () => {
    const admin = fakeAdmin({}, { failRead: true });
    const result = await runPriceSnapshot({ loadBulletin: async () => bulletin(), adminFetch: admin.adminFetch, now: () => NOW });
    expect(result.status).toBe('read_failed');
    expect(admin.calls.some((c) => c.init?.method === 'PATCH')).toBe(false);
  });

  it('prunes days older than 400 days after saving', async () => {
    const admin = fakeAdmin({
      '2025-10-30': { x: { low: 1, high: 2, unit: 'kg' } },
      '2025-11-01': { x: { low: 1, high: 2, unit: 'kg' } },
      '2025-11-02': { x: { low: 1, high: 2, unit: 'kg' } },
      '2026-12-04': { x: { low: 1, high: 2, unit: 'kg' } },
    });
    const result = await runPriceSnapshot({ loadBulletin: async () => bulletin(), adminFetch: admin.adminFetch, now: () => NOW });
    expect(result.status).toBe('saved');
    // 2026-12-05 minus 400 days = 2025-10-31.
    expect(result.pruned).toBe(1);
    expect(Object.keys(admin.stored).sort()).toEqual(['2025-11-01', '2025-11-02', '2026-12-04', '2026-12-05']);
  });

  it('never throws: fetch failure, empty bulletin, write failure, a throwing admin', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const admin = fakeAdmin();
    await expect(
      runPriceSnapshot({ loadBulletin: async () => { throw new Error('down'); }, adminFetch: admin.adminFetch, now: () => NOW })
    ).resolves.toMatchObject({ status: 'fetch_failed' });
    await expect(
      runPriceSnapshot({ loadBulletin: async () => bulletin({ matched: [] }), adminFetch: admin.adminFetch, now: () => NOW })
    ).resolves.toMatchObject({ status: 'no_items' });
    await expect(
      runPriceSnapshot({ loadBulletin: async () => bulletin(), adminFetch: fakeAdmin({}, { failWrite: 500 }).adminFetch, now: () => NOW })
    ).resolves.toMatchObject({ status: 'write_failed' });
    await expect(
      runPriceSnapshot({
        loadBulletin: async () => bulletin({ bulletinDate: '2026-12-05' }),
        adminFetch: async () => { throw new Error('network'); },
        now: () => NOW,
      })
    ).resolves.toMatchObject({ status: 'write_failed', date: '2026-12-05' });
    warn.mockRestore();
  });
});
