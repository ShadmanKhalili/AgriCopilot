import { describe, expect, it } from 'vitest';
import type { BulletinPrice, OfficialBulletin } from '../../services/marketPrices';
import type { PriceHistoryDoc } from '../../../netlify/functions/_shared/price-trend';
import { buildPriceStrip, priceRangeText, priceStripSourceLine, trendWords } from './priceStripView';

const price = (id: string, low: number, high: number, name = id): BulletinPrice => ({
  id,
  label: id,
  name,
  low,
  high,
  changePct: null,
  direction: 'flat',
});

const bulletin = (prices: BulletinPrice[], bulletinDate: string | null = null): OfficialBulletin => ({
  source: 'DAM',
  sourceUrl: 'https://example.invalid',
  fetchedAt: '2026-12-05T04:00:00Z',
  stale: false,
  bulletinDate,
  itemCount: prices.length,
  prices,
  missing: [],
});

const FULL = bulletin([
  price('pabna_chili', 80, 120),
  price('faridpur_onion', 70, 80),
  price('dinajpur_rice', 50, 55),
  price('dhaka_egg', 45, 50),
]);

/** One stored day per `step` days, ending on `end`, with a mid price from `mid(i)`. */
const history = (commodity: string, days: number, step: number, end: string, mid: (i: number) => number): PriceHistoryDoc[] => {
  const endMs = Date.parse(`${end}T00:00:00Z`);
  const out: PriceHistoryDoc[] = [];
  for (let i = 0; i < days; i += 1) {
    const date = new Date(endMs - (days - 1 - i) * step * 86400000).toISOString().slice(0, 10);
    const m = mid(i);
    out.push({ date, items: { [commodity]: { low: m - 2, high: m + 2, unit: 'kg' } } });
  }
  return out;
};

describe('buildPriceStrip', () => {
  it('returns null with no bulletin or an empty one, so the strip hides', () => {
    expect(buildPriceStrip({ bulletin: null, mainCrop: 'onion', today: '2026-12-05' })).toBeNull();
    expect(buildPriceStrip({ bulletin: bulletin([]), mainCrop: 'onion', today: '2026-12-05' })).toBeNull();
  });

  it('returns null when none of the chosen lines is listed', () => {
    const b = bulletin([price('dhaka_egg', 45, 50), price('sugar', 120, 130)]);
    expect(buildPriceStrip({ bulletin: b, mainCrop: null, today: '2026-12-05' })).toBeNull();
  });

  it('puts the main crop first, then staples, at most 3', () => {
    const view = buildPriceStrip({ bulletin: FULL, mainCrop: 'chili', today: '2026-12-05' })!;
    expect(view.items.map((i) => i.id)).toEqual(['pabna_chili', 'dinajpur_rice', 'faridpur_onion']);
    expect(view.items[0].mainCrop).toBe(true);
    expect(view.items[1].mainCrop).toBe(false);
  });

  it('uses rice for a paddy grower without repeating it', () => {
    const view = buildPriceStrip({ bulletin: FULL, mainCrop: 'paddy_boro', today: '2026-12-05' })!;
    expect(view.items.map((i) => i.id)).toEqual(['dinajpur_rice', 'faridpur_onion']);
    expect(view.items[0].mainCrop).toBe(true);
  });

  it('shows only staples when the main crop is not in the bulletin', () => {
    const view = buildPriceStrip({ bulletin: FULL, mainCrop: 'tomato', today: '2026-12-05' })!;
    expect(view.items.map((i) => i.id)).toEqual(['dinajpur_rice', 'faridpur_onion']);
    expect(view.items.every((i) => !i.mainCrop)).toBe(true);
  });

  it('shows potato only when the bulletin lists it', () => {
    const withPotato = bulletin([price('dinajpur_rice', 50, 55), price('munshiganj_potato', 25, 30)]);
    expect(buildPriceStrip({ bulletin: withPotato, mainCrop: null, today: '2026-12-05' })!.items.map((i) => i.id)).toEqual([
      'dinajpur_rice',
      'munshiganj_potato',
    ]);
  });

  it('skips a line with bad numbers', () => {
    const b = bulletin([price('dinajpur_rice', Number.NaN, 55), price('faridpur_onion', 80, 70), price('munshiganj_potato', 25, 30)]);
    expect(buildPriceStrip({ bulletin: b, mainCrop: null, today: '2026-12-05' })!.items.map((i) => i.id)).toEqual(['munshiganj_potato']);
  });

  it('keeps the bulletin date only when it is a real YYYY-MM-DD', () => {
    expect(buildPriceStrip({ bulletin: bulletin([price('dinajpur_rice', 50, 55)], '2026-12-05'), mainCrop: null, today: '2026-12-05' })!.bulletinDate).toBe('2026-12-05');
    expect(buildPriceStrip({ bulletin: bulletin([price('dinajpur_rice', 50, 55)], null), mainCrop: null, today: '2026-12-05' })!.bulletinDate).toBeNull();
    const old = { ...bulletin([price('dinajpur_rice', 50, 55)]) } as OfficialBulletin;
    delete (old as Partial<OfficialBulletin>).bulletinDate;
    expect(buildPriceStrip({ bulletin: old, mainCrop: null, today: '2026-12-05' })!.bulletinDate).toBeNull();
  });

  it('gives no arrow without history or with too little', () => {
    const none = buildPriceStrip({ bulletin: FULL, mainCrop: 'onion', today: '2026-12-05' })!;
    expect(none.items.every((i) => i.trend === null)).toBe(true);
    const few = buildPriceStrip({
      bulletin: FULL,
      mainCrop: 'onion',
      history: history('faridpur_onion', 3, 1, '2026-12-05', () => 75),
      today: '2026-12-05',
    })!;
    expect(few.items[0].trend).toBeNull();
  });

  it('gives an arrow when there is enough recent history', () => {
    const rising = history('faridpur_onion', 8, 2, '2026-12-05', (i) => 60 + i * 3);
    const view = buildPriceStrip({ bulletin: FULL, mainCrop: 'onion', history: rising, today: '2026-12-05' })!;
    expect(view.items[0].id).toBe('faridpur_onion');
    expect(view.items[0].trend).toBe('up');
    expect(view.items[0].trendPeriod).toBe('14d');
    // Rice has no history in that set: no arrow.
    expect(view.items.find((i) => i.id === 'dinajpur_rice')!.trend).toBeNull();
  });

  it('gives no arrow when the newest stored day is stale', () => {
    const old = history('faridpur_onion', 8, 2, '2026-11-01', (i) => 60 + i * 3);
    const view = buildPriceStrip({ bulletin: FULL, mainCrop: 'onion', history: old, today: '2026-12-05' })!;
    expect(view.items[0].trend).toBeNull();
  });
});

describe('priceStripSourceLine', () => {
  it('names the bulletin date in Bangla numerals', () => {
    expect(priceStripSourceLine('2026-12-05', 'bn')).toBe('সরকারি দর, ৫ ডিসেম্বর');
    expect(priceStripSourceLine('2026-12-05', 'en')).toBe('Government price, 5 Dec');
  });
  it('says "latest" with no date when the date is unknown or bad', () => {
    expect(priceStripSourceLine(null, 'bn')).toBe('সর্বশেষ সরকারি দর');
    expect(priceStripSourceLine('2026-13-40', 'bn')).toBe('সর্বশেষ সরকারি দর');
    expect(priceStripSourceLine('yesterday', 'en')).toBe('Latest government price');
  });
});

describe('priceRangeText', () => {
  it('writes a per-kg range in Bangla numerals', () => {
    expect(priceRangeText(50, 55, 'bn')).toBe('৳৫০–৫৫/কেজি');
    expect(priceRangeText(60, 60, 'bn')).toBe('৳৬০/কেজি');
    expect(priceRangeText(50.4, 54.6, 'en')).toBe('Tk 50–55/kg');
  });
});

describe('trendWords', () => {
  it('is empty without a trend', () => {
    expect(trendWords({ trend: null, trendPeriod: null }, 'bn')).toBe('');
  });
  it('says what the price did, not what it will do', () => {
    expect(trendWords({ trend: 'up', trendPeriod: '14d' }, 'bn')).toBe('গত ২ সপ্তাহে দাম বেড়েছে');
    expect(trendWords({ trend: 'down', trendPeriod: '30d' }, 'en')).toBe('price fell in about the last 30 days');
  });
});
