import { CROP_COMMODITIES } from './assistant-tools.ts';
import { CROP_TO_COMMODITY } from './price-trend.ts';
import { describe, expect, it } from 'vitest';
import type { PriceHistoryDoc } from './price-trend.ts';
import {
  commodityForCrop,
  historyPoints,
  isStorableCrop,
  priceTrend,
  sellHint,
  type PricePoint,
} from './price-trend.ts';

const day = (offset: number): string =>
  new Date(Date.parse('2026-12-05T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10);

/** One point a day from `from` days ago up to today, mid price from `price(i)`. */
const series = (from: number, price: (daysAgo: number) => number): PricePoint[] => {
  const out: PricePoint[] = [];
  for (let ago = from; ago >= 0; ago--) {
    const mid = price(ago);
    out.push({ date: day(-ago), low: mid - 5, high: mid + 5 });
  }
  return out;
};

const TODAY = '2026-12-05';

describe('priceTrend', () => {
  it('returns unknown and no latest for no points', () => {
    const t = priceTrend([], TODAY);
    expect(t).toMatchObject({ latest: null, direction: 'unknown', enoughData: false, points: 0 });
  });

  it('needs 5 points spanning 10 days', () => {
    const four = series(12, () => 100).filter((_, i) => i % 4 === 0); // 4 points over 12 days
    expect(priceTrend(four, TODAY).enoughData).toBe(false);
    const fiveShort = series(4, () => 100);
    const t = priceTrend(fiveShort, TODAY);
    expect(t.points).toBe(5);
    expect(t.enoughData).toBe(false);
    expect(t.direction).toBe('unknown');
    expect(priceTrend(series(10, () => 100), TODAY).enoughData).toBe(true);
  });

  it('measures a rise over 14 days', () => {
    const t = priceTrend(series(20, (ago) => (ago >= 14 ? 100 : 108)), TODAY);
    expect(t.latest).toMatchObject({ date: TODAY, mid: 108 });
    expect(t.change14d).toBe(8);
    expect(t.change30d).toBeNull();
    expect(t.direction).toBe('up');
  });

  it('calls ±5% flat and below -5% down', () => {
    expect(priceTrend(series(20, (ago) => (ago >= 14 ? 100 : 104)), TODAY).direction).toBe('flat');
    expect(priceTrend(series(20, (ago) => (ago >= 14 ? 100 : 95)), TODAY).direction).toBe('flat');
    expect(priceTrend(series(20, (ago) => (ago >= 14 ? 100 : 90)), TODAY).direction).toBe('down');
  });

  it('measures 30 days and falls back to it without a 2-week point', () => {
    const points = series(35, (ago) => (ago >= 30 ? 100 : 120));
    expect(priceTrend(points, TODAY).change30d).toBe(20);
    // Only today, the last 5 days, and 30 days ago: no point 10-21 days back.
    const gappy = points.filter((p) => p.date >= day(-4) || p.date === day(-30));
    const t = priceTrend(gappy, TODAY);
    expect(t.change14d).toBeNull();
    expect(t.change30d).toBe(20);
    expect(t.direction).toBe('up');
  });

  it('ignores future days, days older than 60, bad and backwards prices, and duplicates', () => {
    const t = priceTrend(
      [
        { date: day(1), low: 1, high: 2 },
        { date: day(-61), low: 1, high: 2 },
        { date: 'nope', low: 1, high: 2 },
        { date: day(-1), low: 10, high: 5 },
        { date: day(-2), low: Number.NaN, high: 5 },
        { date: day(0), low: 9, high: 11 },
        { date: day(0), low: 19, high: 21 },
      ],
      TODAY
    );
    expect(t.points).toBe(1);
    expect(t.latest).toMatchObject({ date: TODAY, mid: 20 });
  });
});

describe('historyPoints', () => {
  it('picks one commodity, skips bad entries, sorts by date', () => {
    const points = historyPoints(
      [
        { date: '2026-12-03', items: { faridpur_onion: { low: 50, high: 60, unit: 'kg' } } },
        { date: '2026-12-01', items: { faridpur_onion: { low: 40, high: 50, unit: 'kg' } } },
        { date: '2026-12-02', items: { pabna_chili: { low: 80, high: 100, unit: 'kg' } } },
        { date: '2026-12-04', items: { faridpur_onion: { low: 70, high: 60, unit: 'kg' } } },
      ],
      'faridpur_onion'
    );
    expect(points.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-03']);
  });
});

describe('crops', () => {
  it('maps crops to the bulletin and knows which keep', () => {
    expect(commodityForCrop('onion')).toBe('faridpur_onion');
    expect(commodityForCrop('Potato')).toBe('munshiganj_potato');
    // No source for these: never rice for paddy.
    expect(commodityForCrop('paddy')).toBeNull();
    expect(commodityForCrop('chili')).toBeNull();
    expect(commodityForCrop(null)).toBeNull();
    expect(isStorableCrop('potato')).toBe(true);
    expect(isStorableCrop('onion')).toBe(true);
    expect(isStorableCrop('tomato')).toBe(false);
    expect(isStorableCrop('chili')).toBe(false);
    expect(isStorableCrop('brinjal')).toBe(false);
  });
});

describe('sellHint', () => {
  const up = priceTrend(series(20, (ago) => (ago >= 14 ? 100 : 108)), TODAY);
  const down = priceTrend(series(20, (ago) => (ago >= 14 ? 100 : 90)), TODAY);
  const flat = priceTrend(series(20, () => 100), TODAY);

  it('up + storable: may consider waiting, and says the price can fall again', () => {
    const hint = sellHint({ trend: up, storable: true });
    expect(hint.tone).toBe('info');
    expect(hint.text.bn).toBe(
      'দাম গত ২ সপ্তাহে ৮% বেড়েছে। ভালোভাবে রাখা গেলে কিছুদিন অপেক্ষা করার কথা ভাবতে পারেন। দাম আবার কমতেও পারে।'
    );
    expect(hint.text.en).toContain('can also fall again');
  });

  it('down: suggests not delaying', () => {
    const hint = sellHint({ trend: down, storable: true });
    expect(hint.tone).toBe('warn');
    expect(hint.text.bn.startsWith('দাম কমছে; বিক্রির পরিকল্পনা থাকলে দেরি না করাই ভালো হতে পারে।')).toBe(true);
    expect(hint.text.bn).toContain('১০% কমেছে');
  });

  it('flat: no reason to rush or wait', () => {
    expect(sellHint({ trend: flat, storable: true }).text.bn).toContain('প্রায় একই');
  });

  it('not storable: says so and gives the trend only, no waiting advice', () => {
    const hint = sellHint({ trend: up, storable: false });
    expect(hint.text.bn.startsWith('এই ফসল বেশিদিন রাখা যায় না।')).toBe(true);
    expect(hint.text.bn).toContain('৮% বেড়েছে');
    expect(hint.text.bn).not.toContain('অপেক্ষা');
  });

  it('not enough data: says how many days there are', () => {
    const hint = sellHint({ trend: priceTrend(series(2, () => 100), TODAY), storable: true });
    expect(hint.tone).toBe('neutral');
    expect(hint.text.bn).toBe('এখনো যথেষ্ট দামের তথ্য জমেনি (৩ দিনের তথ্য আছে)।');
  });

  it('adds the local farmer-reported price when given', () => {
    const hint = sellHint({ trend: flat, storable: true, localPrice: { avgPerMon: 1250, farmers: 4 } });
    expect(hint.text.bn).toContain('৳১,২৫০');
  });

  it('never says the price will rise', () => {
    for (const trend of [up, down, flat]) {
      for (const storable of [true, false]) {
        const { bn, en } = sellHint({ trend, storable }).text;
        expect(bn).not.toMatch(/বাড়বে|বাড়তে পারে/);
        expect(en).not.toMatch(/will rise|will go up|likely to rise/i);
      }
    }
  });
});

describe('stale prices', () => {
  const days = (start: string, n: number, step: number, price: (i: number) => number) =>
    Array.from({ length: n }, (_, i) => {
      const d = new Date(Date.parse(`${start}T00:00:00Z`) + i * step * 86400000).toISOString().slice(0, 10);
      return { date: d, low: price(i), high: price(i) + 2 };
    });

  it('gives no trend when the newest price is more than 10 days old', () => {
    const points = days('2026-10-01', 8, 3, (i) => 40 + i * 4); // last point 2026-10-22, rising
    const fresh = priceTrend(points, '2026-10-25');
    expect(fresh.stale).toBe(false);
    expect(fresh.direction).toBe('up');

    const old = priceTrend(points, '2026-11-20');
    expect(old.stale).toBe(true);
    expect(old.direction).toBe('unknown');
    const hint = sellHint({ trend: old, storable: true });
    expect(hint.text.bn).toContain('নতুন দাম জমেনি');
    expect(hint.text.en).toContain('2026-10-22');
    expect(hint.text.bn).not.toContain('বেড়েছে');
  });
});

describe('a bulletin that stopped updating', () => {
  const day = (n: number, low: number, dateSource: 'bulletin' | 'fetch' = 'fetch'): PriceHistoryDoc => ({
    date: `2026-12-${String(n).padStart(2, '0')}`,
    dateSource,
    items: { a: { low, high: low + 5, unit: 'kg' }, b: { low: 50, high: 60, unit: 'kg' }, c: { low: 70, high: 80, unit: 'kg' } },
  });
  it('keeps only the first of 5 or more identical fetch days, so the price goes stale', () => {
    const docs = [day(1, 30), day(2, 40), ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map((n) => day(n, 40))];
    const points = historyPoints(docs, 'a');
    expect(points.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-02']);
    expect(priceTrend(points, '2026-12-20').stale).toBe(true);
  });
  it('leaves short runs, moving prices and dated bulletins alone', () => {
    expect(historyPoints([1, 2, 3, 4].map((n) => day(n, 40)), 'a')).toHaveLength(4);
    expect(historyPoints([1, 2, 3, 4, 5, 6].map((n) => day(n, 40 + n)), 'a')).toHaveLength(6);
    expect(historyPoints([1, 2, 3, 4, 5, 6].map((n) => day(n, 40, 'bulletin')), 'a')).toHaveLength(6);
  });
});

describe('one trend, one kind of goods', () => {
  it('starts again when the line changes from last season\'s stock to the new harvest', () => {
    const on = (date: string, low: number, line: string): PriceHistoryDoc => ({
      date,
      dateSource: 'bulletin',
      items: { faridpur_onion: { low, high: low + 10, unit: 'kg', line } },
    });
    const days = [on('2026-12-19', 36, 'Onion'), on('2026-12-20', 32, 'Onion'), on('2026-12-21', 25, 'New onion'), on('2026-12-22', 26, 'New onion')];
    expect(historyPoints(days, 'faridpur_onion').map((p) => p.date)).toEqual(['2026-12-21', '2026-12-22']);
  });
});

describe('CROP_TO_COMMODITY', () => {
  it('agrees with the bulletin lines the assistant uses for the same crop', () => {
    for (const [crop, commodity] of Object.entries(CROP_TO_COMMODITY)) {
      expect(CROP_COMMODITIES[crop], crop).toContain(commodity);
    }
  });
});
