import { describe, expect, it } from 'vitest';
import { CROP_BENCHMARKS } from '../data/cropBenchmarks';
import {
  EXPENSE_TO_BENCHMARK_ITEM,
  harvestDayOf,
  isSeasonHarvested,
  netWords,
  recentlyHarvested,
  seasonSummary,
  summarySpeech,
} from './seasonSummary';
import { EXPENSE_CATEGORIES } from './seasonMath';

const boro = CROP_BENCHMARKS.paddy_boro;
// One bigha = 33 decimals.
const base = {
  season: { crop: 'paddy_boro' },
  expenses: [] as Array<{ category: string; amount: number }>,
  sales: [] as Array<{ quantityMon: number; pricePerMon: number }>,
  benchmark: boro,
  landDecimals: 33,
};

describe('category mapping', () => {
  it('maps every expense category, with lease and other left out', () => {
    expect(Object.keys(EXPENSE_TO_BENCHMARK_ITEM).sort()).toEqual([...EXPENSE_CATEGORIES].sort());
    expect(EXPENSE_TO_BENCHMARK_ITEM.lease).toBeNull();
    expect(EXPENSE_TO_BENCHMARK_ITEM.other).toBeNull();
    expect(EXPENSE_TO_BENCHMARK_ITEM.pesticide).toBe('pesticide');
  });
});

describe('seasonSummary totals', () => {
  it('gives costs, sales and net', () => {
    const s = seasonSummary({
      ...base,
      expenses: [
        { category: 'seeds', amount: 1000 },
        { category: 'labor', amount: 9000 },
      ],
      sales: [{ quantityMon: 20, pricePerMon: 1200 }],
    });
    expect(s.costTotal).toBe(10000);
    expect(s.revenue).toBe(24000);
    expect(s.net).toBe(14000);
  });

  it('has no net without both costs and sales', () => {
    expect(seasonSummary({ ...base, sales: [{ quantityMon: 5, pricePerMon: 1000 }] }).net).toBeNull();
    expect(seasonSummary({ ...base, expenses: [{ category: 'seeds', amount: 1000 }] }).net).toBeNull();
  });
});

describe('cost comparison', () => {
  it('flags pesticide 30% over typical, in plain Bangla', () => {
    // typical pesticide for boro is 1800 per bigha: 2340 is +30%.
    const s = seasonSummary({ ...base, expenses: [{ category: 'pesticide', amount: 2340 }] });
    const row = s.categories.find((c) => c.item === 'pesticide');
    expect(row).toMatchObject({ actual: 2340, typical: 1800, pct: 30, flag: 'over' });
    expect(s.lessons[0].bn).toBe('কীটনাশকে সাধারণের চেয়ে ৩০% বেশি খরচ হয়েছে।');
    expect(s.lessons[0].en).toContain('30% more');
  });

  it('flags a cost 20% or more under, but not 19%', () => {
    const under = seasonSummary({ ...base, expenses: [{ category: 'fertilizer', amount: 3600 }] });
    expect(under.categories[0].flag).toBe('under'); // typical 4800, -25%
    const near = seasonSummary({ ...base, expenses: [{ category: 'fertilizer', amount: 3900 }] });
    expect(near.categories[0].flag).toBe('ok'); // -18.75%
    expect(near.lessons).toHaveLength(0);
  });

  it('scales typical costs by the plot size', () => {
    const s = seasonSummary({ ...base, landDecimals: 66, expenses: [{ category: 'seeds', amount: 2400 }] });
    expect(s.categories[0]).toMatchObject({ typical: 2400, flag: 'ok' });
  });

  it('does not compare lease, other or categories with no cost', () => {
    const s = seasonSummary({
      ...base,
      expenses: [
        { category: 'lease', amount: 50000 },
        { category: 'other', amount: 9000 },
      ],
    });
    expect(s.categories).toEqual([]);
    expect(s.lessons).toEqual([]);
    expect(s.costTotal).toBe(59000);
  });

  it('ignores a tiny absolute difference', () => {
    // transport typical 1200; 1500 is +25% but only 300 taka: flagged. 1400 is +17%.
    expect(seasonSummary({ ...base, expenses: [{ category: 'transport', amount: 1500 }] }).categories[0].flag).toBe('over');
    const small = { ...CROP_BENCHMARKS.paddy_boro, perBighaCosts: { ...boro.perBighaCosts, transport: 400 } };
    expect(seasonSummary({ ...base, benchmark: small, expenses: [{ category: 'transport', amount: 600 }] }).categories[0].flag).toBe('ok');
  });

  it('leaves the comparison out with no land size or no benchmark', () => {
    const exp = [{ category: 'pesticide', amount: 5000 }];
    expect(seasonSummary({ ...base, landDecimals: null, expenses: exp }).categories).toEqual([]);
    expect(seasonSummary({ ...base, landDecimals: 0, expenses: exp }).lessons).toEqual([]);
    expect(seasonSummary({ ...base, benchmark: null, expenses: exp }).categories).toEqual([]);
  });
});

describe('yield and price', () => {
  it('compares yield per bigha when harvest and land are known', () => {
    // typical boro: 0.65 x 33 = 21.5 mon per bigha.
    const s = seasonSummary({ ...base, season: { crop: 'paddy_boro', harvestMon: 12 } });
    expect(s.yield).toMatchObject({ perBigha: 12, typicalPerBigha: 21.5, flag: 'under' });
    expect(s.lessons[0].bn).toContain('ফলন সাধারণের চেয়ে ৪৪% কম');
  });

  it('leaves yield out with no harvest or no land', () => {
    expect(seasonSummary(base).yield).toBeNull();
    expect(seasonSummary({ ...base, landDecimals: null, season: { crop: 'paddy_boro', harvestMon: 20 } }).yield).toBeNull();
  });

  it('notes a low sale price', () => {
    const s = seasonSummary({ ...base, sales: [{ quantityMon: 10, pricePerMon: 800 }] });
    expect(s.price?.flag).toBe('under');
    expect(s.lessons[0].bn).toContain('বিক্রির গড় দাম সাধারণের চেয়ে');
  });
});

describe('lessons', () => {
  it('keeps at most three, biggest gap first', () => {
    const s = seasonSummary({
      ...base,
      season: { crop: 'paddy_boro', harvestMon: 10 },
      expenses: [
        { category: 'pesticide', amount: 3600 }, // +100%
        { category: 'fertilizer', amount: 9600 }, // +100%
        { category: 'irrigation', amount: 8250 }, // +50%
        { category: 'labor', amount: 12000 }, // +33%
      ],
      sales: [{ quantityMon: 8, pricePerMon: 1150 }],
    });
    expect(s.lessons).toHaveLength(3);
    expect(s.lessons[0].bn).toContain('১০০%');
  });
});

describe('harvest day and recent harvest', () => {
  const day = (harvestDate: string, id = 'a') => ({ id, harvestDate, updatedAt: '2026-01-01T00:00:00.000Z' });

  it('knows which seasons are harvested', () => {
    expect(isSeasonHarvested({ stage: 'harvested' })).toBe(true);
    expect(isSeasonHarvested({ harvestDate: '2026-11-20' })).toBe(true);
    expect(isSeasonHarvested({ harvestDate: 'soon', stage: 'growing' })).toBe(false);
  });

  it('uses the harvest date, else the day it was marked harvested (Dhaka)', () => {
    expect(harvestDayOf(day('2026-11-20'))).toBe('2026-11-20');
    // 19:00 UTC on 25 Nov is 01:00 on 26 Nov in Dhaka.
    expect(harvestDayOf({ id: 'b', stage: 'harvested', updatedAt: '2026-11-25T19:00:00.000Z' })).toBe('2026-11-26');
    expect(harvestDayOf({ id: 'c', stage: 'growing' })).toBeNull();
  });

  it('picks a harvest within 21 days, not 22, not in the future', () => {
    const today = '2026-12-02';
    expect(recentlyHarvested([day('2026-11-11')], today)?.id).toBe('a'); // 21 days
    expect(recentlyHarvested([day('2026-11-10')], today)).toBeNull(); // 22 days
    expect(recentlyHarvested([day('2026-12-05')], today)).toBeNull();
    expect(recentlyHarvested([], today)).toBeNull();
  });

  it('prefers the newest harvest', () => {
    const list = [day('2026-11-15', 'old'), day('2026-11-28', 'new')];
    expect(recentlyHarvested(list, '2026-12-02')?.id).toBe('new');
  });
});

describe('words', () => {
  it('words profit and loss with Bangla numerals', () => {
    expect(netWords(14000, 'bn')).toMatchObject({ word: 'লাভ', amount: '৳১৪,০০০', tone: 'profit' });
    expect(netWords(-2500, 'bn')).toMatchObject({ word: 'ক্ষতি', amount: '৳২,৫০০', tone: 'loss' });
    expect(netWords(null, 'bn')).toBeNull();
  });

  it('reads out a summary', () => {
    const s = seasonSummary({
      ...base,
      expenses: [{ category: 'pesticide', amount: 2340 }],
      sales: [{ quantityMon: 20, pricePerMon: 1200 }],
    });
    const text = summarySpeech(s, 'বোরো ধান', 'bn');
    expect(text).toContain('বোরো ধান');
    expect(text).toContain('লাভ');
    expect(text).toContain('কীটনাশকে সাধারণের চেয়ে ৩০% বেশি');
  });
});
