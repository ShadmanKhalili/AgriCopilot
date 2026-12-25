import { describe, expect, it } from 'vitest';
import {
  EXPENSE_TO_BENCHMARK_ITEM,
  overPercent,
  overTypicalChecks,
  seasonForecast,
  type SeasonForecastInput,
} from './money-model.ts';
import { CROP_BENCHMARKS } from '../../../src/data/cropBenchmarks.ts';
import { EXPENSE_CATEGORIES } from '../../../src/utils/seasonMath.ts';
import { EXPENSE_TO_BENCHMARK_ITEM as FROM_SUMMARY } from '../../../src/utils/seasonSummary.ts';
import {
  forecastHeadline,
  forecastInputs,
  forecastSpeech,
  missingLine,
  overItemLines,
} from '../../../src/utils/seasonForecastView.ts';

const potato = CROP_BENCHMARKS.potato;
const onion = CROP_BENCHMARKS.onion;
const TODAY = '2026-12-05';
// One bigha = 33 decimals. Potato typical costs per bigha add up to 50,300.
const POTATO_TYPICAL_TOTAL = 2800 + 16000 + 8500 + 4000 + 4500 + 11000 + 3500;

const base = (over: Partial<SeasonForecastInput> = {}): SeasonForecastInput => ({
  season: { crop: 'potato', stage: 'growing', sowingDate: '2026-11-10' },
  expenses: [],
  sales: [],
  benchmark: potato,
  landDecimals: 33,
  today: TODAY,
  ...over,
});

describe('EXPENSE_TO_BENCHMARK_ITEM', () => {
  it('covers every category and is re-exported from seasonSummary', () => {
    expect(Object.keys(EXPENSE_TO_BENCHMARK_ITEM).sort()).toEqual([...EXPENSE_CATEGORIES].sort());
    expect(FROM_SUMMARY).toBe(EXPENSE_TO_BENCHMARK_ITEM);
  });
});

describe('seasonForecast: cost', () => {
  it('uses the typical total for the land with a ±10% band when little is spent', () => {
    const f = seasonForecast(base({ expenses: [{ category: 'seeds', amount: 5000 }] }));
    expect(f.costSoFar).toBe(5000);
    expect(f.expectedCost).toEqual({
      low: Math.round(POTATO_TYPICAL_TOTAL * 0.9),
      high: Math.round(POTATO_TYPICAL_TOTAL * 1.1),
    });
    expect(f.expectedCostSource).toBe('benchmark');
  });

  it('uses what is spent when it is already more than typical, never going below it', () => {
    const f = seasonForecast(base({ expenses: [{ category: 'labor', amount: 60000 }] }));
    expect(f.expectedCost).toEqual({ low: 60000, high: 66000 });
  });

  it('adds land rent (no typical figure) on top of the typical total', () => {
    const f = seasonForecast(base({ expenses: [{ category: 'lease', amount: 10000 }] }));
    const b = POTATO_TYPICAL_TOTAL + 10000;
    expect(f.expectedCost).toEqual({ low: Math.round(b * 0.9), high: Math.round(b * 1.1) });
  });

  it('collapses to the actual cost once harvested', () => {
    const f = seasonForecast(
      base({
        season: { crop: 'potato', stage: 'harvested', sowingDate: '2026-11-10', harvestMon: 70 },
        expenses: [{ category: 'seeds', amount: 20000 }],
      })
    );
    expect(f.harvested).toBe(true);
    expect(f.expectedCost).toEqual({ low: 20000, high: 20000 });
    expect(f.expectedCostSource).toBe('actual');
  });

  it('a harvest of zero is a failed crop, not a missing number', () => {
    const f = seasonForecast(
      base({
        season: { crop: 'potato', stage: 'harvested', sowingDate: '2026-11-10', harvestMon: 0 },
        expenses: [{ category: 'seeds', amount: 20000 }],
      })
    );
    expect(f.expectedYieldMon).toEqual({ low: 0, high: 0 });
    expect(f.expectedNet).toEqual({ low: -20000, high: -20000 });
    expect(f.missing).not.toContain('harvest');
  });

  it('a future harvest date does not count as harvested', () => {
    const f = seasonForecast(base({ season: { crop: 'potato', sowingDate: '2026-11-10', harvestDate: '2027-02-20' } }));
    expect(f.harvested).toBe(false);
  });

  it('leaves the cost (and the net) out with no land size', () => {
    const f = seasonForecast(base({ landDecimals: null, expenses: [{ category: 'seeds', amount: 100 }] }));
    expect(f.expectedCost).toBeNull();
    expect(f.expectedNet).toBeNull();
    expect(f.missing).toContain('land');
    expect(f.confidence).toBe('low');
  });
});

describe('seasonForecast: yield and price', () => {
  it('uses the planned yield with a ±15% band, labelled the farmer’s when changed from typical', () => {
    const f = seasonForecast(base({ season: { crop: 'potato', sowingDate: '2026-11-10', expectedYieldMon: 80 } }));
    expect(f.expectedYieldMon).toEqual({ low: 68, high: 92 });
    expect(f.expectedYieldSource).toBe('farmer');
  });

  it('calls an unchanged planned yield (benchmark × land) the typical figure', () => {
    const f = seasonForecast(base({ season: { crop: 'potato', sowingDate: '2026-11-10', expectedYieldMon: 72.6 } }));
    expect(f.expectedYieldSource).toBe('benchmark');
  });

  it('falls back to benchmark × land', () => {
    const f = seasonForecast(base());
    expect(f.expectedYieldMon).toEqual({ low: Math.round(72.6 * 0.85 * 10) / 10, high: Math.round(72.6 * 1.15 * 10) / 10 });
    expect(f.expectedYieldSource).toBe('benchmark');
  });

  it('price priority: sales, then the farmer, then local, then bulletin, then benchmark', () => {
    const sales = [{ quantityMon: 10, pricePerMon: 900 }];
    const season = { crop: 'potato', sowingDate: '2026-11-10', expectedPricePerMon: 1000 };
    const local = { perMon: 950, source: 'local' as const };
    const bulletin = { perMon: 1200, source: 'bulletin' as const };
    expect(seasonForecast(base({ season, sales, marketPrice: local })).pricePerMon).toEqual({ value: 900, source: 'sales' });
    expect(seasonForecast(base({ season, marketPrice: local })).pricePerMon).toEqual({ value: 1000, source: 'farmer' });
    const noFarmer = { crop: 'potato', sowingDate: '2026-11-10' };
    expect(seasonForecast(base({ season: noFarmer, marketPrice: local })).pricePerMon).toEqual({ value: 950, source: 'local' });
    expect(seasonForecast(base({ season: noFarmer, marketPrice: bulletin })).pricePerMon).toEqual({ value: 1200, source: 'bulletin' });
    expect(seasonForecast(base({ season: noFarmer })).pricePerMon).toEqual({ value: 850, source: 'benchmark' });
  });

  it('a planned price equal to the typical price is not the farmer’s own', () => {
    const season = { crop: 'potato', sowingDate: '2026-11-10', expectedPricePerMon: 850 };
    const f = seasonForecast(base({ season, marketPrice: { perMon: 1100, source: 'bulletin' } }));
    expect(f.pricePerMon).toEqual({ value: 1100, source: 'bulletin' });
  });
});

describe('seasonForecast: net', () => {
  it('is sales so far + unsold yield × price − cost, rounded to 100', () => {
    const f = seasonForecast(
      base({
        season: { crop: 'potato', sowingDate: '2026-11-10', expectedYieldMon: 80 },
        expenses: [{ category: 'seeds', amount: 16000 }],
      })
    );
    // yield 68..92 at ৳850, cost 45,270..55,330
    const low = Math.round((68 * 850 - Math.round(POTATO_TYPICAL_TOTAL * 1.1)) / 100) * 100;
    const high = Math.round((92 * 850 - Math.round(POTATO_TYPICAL_TOTAL * 0.9)) / 100) * 100;
    expect(f.expectedNet).toEqual({ low, high });
    expect(f.exact).toBe(false);
  });

  it('changes as costs are added', () => {
    const before = seasonForecast(base({ expenses: [{ category: 'seeds', amount: 1000 }] }));
    const after = seasonForecast(base({ expenses: [{ category: 'seeds', amount: 1000 }, { category: 'labor', amount: 60000 }] }));
    expect(after.expectedNet!.high).toBeLessThan(before.expectedNet!.high);
  });

  it('is exact once harvested, all sold and costs noted', () => {
    const f = seasonForecast(
      base({
        season: { crop: 'potato', stage: 'harvested', sowingDate: '2026-11-10', harvestMon: 70 },
        expenses: [{ category: 'seeds', amount: 20000 }, { category: 'labor', amount: 15000 }],
        sales: [{ quantityMon: 70, pricePerMon: 900 }],
      })
    );
    expect(f.exact).toBe(true);
    expect(f.expectedNet).toEqual({ low: 63000 - 35000, high: 63000 - 35000 });
    expect(f.confidence).toBe('high');
  });

  it('prices only the unsold part after a partial sale', () => {
    const f = seasonForecast(
      base({
        season: { crop: 'potato', stage: 'harvested', sowingDate: '2026-11-10', harvestMon: 70 },
        expenses: [{ category: 'seeds', amount: 20000 }],
        sales: [{ quantityMon: 20, pricePerMon: 1000 }],
      })
    );
    // 20,000 sold + 50 × 1,000 − 20,000
    expect(f.expectedNet).toEqual({ low: 50000, high: 50000 });
    expect(f.exact).toBe(false);
  });

  it('notes a harvested season with no harvest figure', () => {
    const f = seasonForecast(base({ season: { crop: 'potato', stage: 'harvested', sowingDate: '2026-11-10' } }));
    expect(f.missing).toContain('harvest');
  });

  it('with no benchmark and no plan there is no forecast, and nothing is guessed', () => {
    const f = seasonForecast(base({ season: { crop: 'jute', sowingDate: '2026-11-10' }, benchmark: null }));
    expect(f.expectedCost).toBeNull();
    expect(f.expectedYieldMon).toBeNull();
    expect(f.pricePerMon).toBeNull();
    expect(f.expectedNet).toBeNull();
    expect(f.missing).toEqual(expect.arrayContaining(['benchmark', 'costs', 'price', 'yield']));
  });

  it('ignores bad entries', () => {
    const f = seasonForecast(
      base({
        expenses: [{ category: 'seeds', amount: Number.NaN }, { category: 'seeds', amount: -5 }],
        sales: [{ quantityMon: 0, pricePerMon: 900 }],
      })
    );
    expect(f.costSoFar).toBe(0);
    expect(f.salesSoFar).toBe(0);
    expect(f.pricePerMon?.source).toBe('benchmark');
  });
});

describe('seasonForecast: cost checks', () => {
  it('flags an item at 120%+ of its typical full-season amount, never under', () => {
    const f = seasonForecast(
      base({
        expenses: [
          { category: 'fertilizer', amount: 8500 * 1.3 },
          { category: 'seeds', amount: 1000 },
          { category: 'lease', amount: 5000 },
        ],
      })
    );
    expect(f.costChecks).toEqual([
      { item: 'seeds', spent: 1000, typical: 16000, ratio: 0.06, flag: 'ok' },
      { item: 'fertilizer', spent: 11050, typical: 8500, ratio: 1.3, flag: 'over' },
    ]);
    expect(overTypicalChecks(f).map((c) => c.item)).toEqual(['fertilizer']);
    expect(overPercent(f.costChecks[1])).toBe(30);
  });

  it('flags exactly at 120%', () => {
    const f = seasonForecast(base({ expenses: [{ category: 'pesticide', amount: 5400 }] }));
    expect(f.costChecks[0].flag).toBe('over');
  });

  it('does not flag a tiny plot over a few taka', () => {
    const f = seasonForecast(base({ landDecimals: 1, expenses: [{ category: 'tillage', amount: 200 }] }));
    // typical tillage on 1 decimal = 85; 200 is 235% but only 115 taka over
    expect(f.costChecks[0].flag).toBe('ok');
  });

  it('has no checks without land or benchmark', () => {
    expect(seasonForecast(base({ landDecimals: 0, expenses: [{ category: 'seeds', amount: 99999 }] })).costChecks).toEqual([]);
  });
});

describe('seasonForecast: confidence', () => {
  it('is low with no sowing date and no costs', () => {
    expect(seasonForecast(base({ season: { crop: 'potato' } })).confidence).toBe('low');
  });

  it('is medium with costs but only a typical price', () => {
    const f = seasonForecast(
      base({
        expenses: [
          { category: 'seeds', amount: 1000 },
          { category: 'fertilizer', amount: 1000 },
          { category: 'labor', amount: 1000 },
        ],
      })
    );
    expect(f.confidence).toBe('medium');
  });

  it('is high with costs in 3+ items and a real price source', () => {
    const f = seasonForecast(
      base({
        season: { crop: 'onion', sowingDate: '2026-11-10' },
        benchmark: onion,
        expenses: [
          { category: 'seeds', amount: 1000 },
          { category: 'fertilizer', amount: 1000 },
          { category: 'labor', amount: 1000 },
        ],
        marketPrice: { perMon: 2000, source: 'local' },
      })
    );
    expect(f.confidence).toBe('high');
  });

  it('is never high on a Dhaka market price, and widens the low end', () => {
    const input = (source: 'local' | 'bulletin') =>
      base({
        season: { crop: 'onion', sowingDate: '2026-11-10' },
        benchmark: onion,
        expenses: [
          { category: 'seeds', amount: 1000 },
          { category: 'fertilizer', amount: 1000 },
          { category: 'labor', amount: 1000 },
        ],
        marketPrice: { perMon: 2000, source },
      });
    const dhaka = seasonForecast(input('bulletin'));
    const local = seasonForecast(input('local'));
    expect(dhaka.confidence).toBe('medium');
    expect(dhaka.expectedNet!.low).toBeLessThan(local.expectedNet!.low);
    expect(dhaka.expectedNet!.high).toBe(local.expectedNet!.high);
    expect(forecastSpeech(dhaka, 'পেঁয়াজ', 'bn')).toContain('ঢাকার পাইকারি দাম');
  });
});

describe('seasonForecastView', () => {
  it('words a profit range in Bangla numerals', () => {
    const f = seasonForecast(base({ season: { crop: 'potato', sowingDate: '2026-11-10', expectedYieldMon: 100 } }));
    const head = forecastHeadline(f, 'bn')!;
    expect(head.label).toBe('আনুমানিক লাভ');
    expect(head.tone).toBe('profit');
    expect(head.amount).toMatch(/^৳[০-৯,]+–[০-৯,]+$/);
  });

  it('words a loss as a loss, smaller amount first', () => {
    const f = seasonForecast(
      base({ season: { crop: 'potato', sowingDate: '2026-11-10', expectedYieldMon: 10 } })
    );
    const head = forecastHeadline(f, 'en')!;
    expect(head.label).toBe('Estimated loss');
    const [a, b] = head.amount.replace(/[৳,]/g, '').split('–').map(Number);
    expect(a).toBeLessThan(b);
  });

  it('warns about over-typical items in Bangla', () => {
    const f = seasonForecast(base({ expenses: [{ category: 'fertilizer', amount: 11050 }] }));
    expect(overItemLines(f, 'bn')).toEqual(['সারে সাধারণের চেয়ে ৩০% বেশি খরচ']);
  });

  it('labels every input with a source', () => {
    const f = seasonForecast(base({ marketPrice: { perMon: 1000, source: 'bulletin' }, expenses: [{ category: 'seeds', amount: 1000 }] }));
    const rows = forecastInputs(f, 'bn');
    expect(rows.map((r) => r.source)).toEqual(['own', 'estimate', 'estimate', 'official']);
    expect(missingLine(f, 'bn')).toBeNull();
    expect(forecastSpeech(f, 'আলু', 'bn')).toContain('আনুমানিক');
  });
});
