import { describe, expect, it } from 'vitest';
import { seasonTotals } from '../../netlify/functions/_shared/farm-record-model';
import { isFinishedSeason, lenderSummary, yieldPerBigha, type LenderSeasonInput } from './lenderView';

const season = (
  id: string,
  extra: Partial<LenderSeasonInput['season']>,
  expenses: Array<{ date: string; amount: number }> = [],
  sales: Array<{ date: string; quantityMon: number; pricePerMon: number }> = []
): LenderSeasonInput => ({
  season: { id, crop: 'potato', landSize: 1, landUnit: 'bigha', updatedAt: '2026-01-01T00:00:00Z', ...extra },
  expenses,
  sales,
  totals: seasonTotals(expenses, sales),
});

const plots = [
  { id: 'p1', name: 'বাড়ির পাশের জমি', tenure: 'own' as const },
  { id: 'p2', name: 'নদীর ধার', tenure: 'sharecrop' as const },
];

describe('isFinishedSeason', () => {
  it('needs a harvest or a sale', () => {
    expect(isFinishedSeason(season('a', { stage: 'growing' }, [{ date: '2026-01-02', amount: 500 }]))).toBe(false);
    expect(isFinishedSeason(season('a', { stage: 'harvested' }))).toBe(true);
    expect(isFinishedSeason(season('a', { harvestDate: '2026-03-01' }))).toBe(true);
    expect(isFinishedSeason(season('a', { harvestMon: 0 }))).toBe(true);
    expect(isFinishedSeason(season('a', {}, [], [{ date: '2026-03-01', quantityMon: 1, pricePerMon: 900 }]))).toBe(true);
  });
});

describe('yieldPerBigha', () => {
  it('converts the plot size to bigha', () => {
    expect(yieldPerBigha(60, 2, 'bigha')).toBe(30);
    expect(yieldPerBigha(33, 33, 'decimal')).toBe(33);
    expect(yieldPerBigha(10, 1, 'acre')).toBe(3.3);
    expect(yieldPerBigha(undefined, 1, 'bigha')).toBeNull();
    expect(yieldPerBigha(10, 0, 'bigha')).toBeNull();
  });
});

describe('lenderSummary', () => {
  const record = {
    plots,
    seasons: [
      season('old', { harvestDate: '2025-03-01', sowingDate: '2024-11-20', harvestMon: 50, plotId: 'p1' },
        [{ date: '2024-11-21', amount: 10000 }],
        [{ date: '2025-03-05', quantityMon: 50, pricePerMon: 800 }]),
      season('mid', { harvestDate: '2025-07-10', sowingDate: '2025-04-01', harvestMon: 40, plotId: 'p2', landSize: 2 },
        [{ date: '2025-04-02', amount: 20000 }],
        [{ date: '2025-07-12', quantityMon: 40, pricePerMon: 400 }]),
      season('noCosts', { harvestDate: '2025-12-01', harvestMon: 10 }, [], [{ date: '2025-12-02', quantityMon: 10, pricePerMon: 1000 }]),
      season('newest', { stage: 'harvested', harvestDate: '2026-03-01', sowingDate: '2025-12-10', plotId: 'gone' },
        [{ date: '2025-12-11', amount: 3000 }]),
      season('growing', { stage: 'growing', sowingDate: '2026-11-01' }, [{ date: '2026-11-02', amount: 9000 }]),
    ],
  };

  it('keeps the last three finished seasons, newest first', () => {
    const s = lenderSummary(record);
    expect(s.rows.map((r) => r.id)).toEqual(['newest', 'noCosts', 'mid']);
    expect(s.notShown).toBe(2);
  });

  it('shows actual figures per season, with plot tenure when linked', () => {
    const mid = lenderSummary(record).rows.find((r) => r.id === 'mid')!;
    expect(mid).toMatchObject({
      plotName: 'নদীর ধার',
      tenure: 'sharecrop',
      costTotal: 20000,
      revenue: 16000,
      net: -4000,
      harvestMon: 40,
      yieldPerBigha: 20,
      from: '2025-04-01',
      to: '2025-07-12',
    });
    const newest = lenderSummary(record).rows[0];
    expect(newest.plotName).toBe('');
    expect(newest.tenure).toBeNull();
    expect(newest.net).toBeNull(); // nothing sold
    expect(newest.harvestMon).toBeNull();
  });

  it('totals never count sales without costs as profit', () => {
    const { totals, from, to } = lenderSummary(record);
    expect(totals.costTotal).toBe(23000);
    expect(totals.revenue).toBe(26000);
    expect(totals.net).toBe(-4000);
    expect(totals.incomeWithoutCosts).toBe(10000);
    expect(totals.harvestMon).toBe(50);
    expect(from).toBe('2025-04-01');
    expect(to).toBe('2026-03-01');
  });

  it('is empty with no finished seasons', () => {
    const s = lenderSummary({ plots: [], seasons: [record.seasons[4]] });
    expect(s.rows).toEqual([]);
    expect(s.totals.net).toBeNull();
    expect(s.from).toBeNull();
    expect(s.notShown).toBe(1);
  });
});

describe('unsold crop in the lender view', () => {
  it('leaves out a season still growing, and names what is unsold', () => {
    const cost = [{ date: '2026-01-02', amount: 30000 }];
    const sale = [{ date: '2026-03-01', quantityMon: 10, pricePerMon: 1000 }];
    const s = lenderSummary({
      plots: [],
      seasons: [
        season('part', { stage: 'harvested', harvestMon: 40 }, cost, sale),
        season('growing', { stage: 'growing' }, cost, sale),
        season('unknown', { stage: 'harvested' }, cost, sale),
      ],
    });
    expect(s.rows.map((r) => r.id).sort()).toEqual(['part', 'unknown']);
    expect(s.rows.find((r) => r.id === 'part')!.left).toEqual({ unsold: 30, growing: false });
    expect(s.totals.unsoldMon).toBe(30);
    expect(s.totals.harvestNotWritten).toBe(1);
    expect(s.notShown).toBe(1);
  });
});
