/**
 * Phase 14: the lender view of the farm record ("ঋণের জন্য হিসাব").
 *
 * Actuals only: what the farmer wrote down (costs, sales, harvest) for the
 * last few finished seasons, with totals and the dates covered. No forecasts,
 * no benchmarks, no AI text. Pure, so it runs under Vitest.
 */

import {
  DECIMALS_PER_UNIT,
  isDay,
  type LandUnit,
  type Plot,
  type Sale,
  type SeasonProgress,
  type SeasonTotals,
  type Tenure,
} from '../../netlify/functions/_shared/farm-record-model';
import { cropLeftOf, recordTotals, type CropLeft } from './farmRecordView';

/** Seasons shown at most. */
export const LENDER_SEASON_LIMIT = 3;

/** What the lender view needs from one season (a SeasonRecord fits). */
export interface LenderSeasonInput {
  season: SeasonProgress & {
    id: string;
    crop: string;
    landSize: number;
    landUnit: LandUnit;
    updatedAt?: string;
    createdAt?: string;
  };
  expenses: Array<{ date?: string; amount: number }>;
  sales: Array<Pick<Sale, 'date' | 'quantityMon' | 'pricePerMon'>>;
  totals: SeasonTotals;
}

export interface LenderSeasonRow {
  id: string;
  crop: string;
  plotName: string;
  tenure: Tenure | null;
  landSize: number;
  landUnit: LandUnit;
  /** First and last day this season's entries cover ('YYYY-MM-DD'), null when none. */
  from: string | null;
  to: string | null;
  costTotal: number;
  costCount: number;
  revenue: number;
  soldMon: number;
  /** Sales minus costs; null unless both a sale and a cost are written. */
  net: number | null;
  /** What those sales leave out (unsold crop, or no harvest amount written). */
  left: CropLeft;
  harvestMon: number | null;
  /** Harvest in mon per bigha (33 decimals), one decimal; null without a harvest. */
  yieldPerBigha: number | null;
}

export interface LenderSummary {
  rows: LenderSeasonRow[];
  totals: {
    costTotal: number;
    revenue: number;
    harvestMon: number;
    /** Net of the seasons that have one; null when none has. */
    net: number | null;
    /** Sales from seasons with no costs written (left out of the net). */
    incomeWithoutCosts: number;
    /** Harvested but not in the sales, in the seasons shown. */
    unsoldMon: number;
    /** Seasons shown with no harvest amount written. */
    harvestNotWritten: number;
  };
  /** Dates covered by the rows shown. */
  from: string | null;
  to: string | null;
  /** Seasons not shown: still growing / planned, or older than the last three. */
  notShown: number;
}

/**
 * A season counts as finished once it is harvested. Vegetables are sold while the
 * crop still grows, so a sale alone does not finish a season marked as growing,
 * and a harvest of 0 there means "nothing yet".
 */
export const isFinishedSeason = (s: LenderSeasonInput): boolean =>
  s.season.stage === 'harvested' ||
  isDay(s.season.harvestDate) ||
  (typeof s.season.harvestMon === 'number' && (s.season.harvestMon > 0 || (s.season.stage !== 'growing' && s.season.stage !== 'planned'))) ||
  (s.sales.length > 0 && s.season.stage !== 'growing' && s.season.stage !== 'planned');

const days = (s: LenderSeasonInput): string[] =>
  [
    s.season.sowingDate,
    s.season.harvestDate,
    ...s.expenses.map((e) => e.date),
    ...s.sales.map((x) => x.date),
  ].filter(isDay).sort();

/** The day a season ended, for ordering: harvest, else the last entry, else when it was last changed. */
const endDay = (s: LenderSeasonInput): string => {
  if (isDay(s.season.harvestDate)) return s.season.harvestDate;
  const all = days(s);
  if (all.length) return all[all.length - 1];
  return String(s.season.updatedAt ?? s.season.createdAt ?? '').slice(0, 10);
};

export const yieldPerBigha = (harvestMon: number | undefined | null, landSize: number, landUnit: LandUnit): number | null => {
  if (typeof harvestMon !== 'number' || !Number.isFinite(harvestMon) || harvestMon < 0) return null;
  const decimals = landSize * (DECIMALS_PER_UNIT[landUnit] ?? 0);
  if (!(decimals > 0)) return null;
  return Math.round((harvestMon / (decimals / DECIMALS_PER_UNIT.bigha)) * 10) / 10;
};

/**
 * The last (up to) three finished seasons, newest first, with a total row.
 * Seasons still growing are left out: their costs alone would read as a loss.
 */
export function lenderSummary(
  record: { plots: Array<Pick<Plot, 'id' | 'name' | 'tenure'>>; seasons: LenderSeasonInput[] },
  limit = LENDER_SEASON_LIMIT
): LenderSummary {
  const finished = record.seasons
    .filter(isFinishedSeason)
    .map((s) => ({ s, end: endDay(s) }))
    .sort((a, b) => b.end.localeCompare(a.end) || a.s.season.id.localeCompare(b.s.season.id))
    .slice(0, Math.max(0, limit))
    .map((x) => x.s);

  const rows: LenderSeasonRow[] = finished.map((s) => {
    const plot = s.season.plotId ? record.plots.find((p) => p.id === s.season.plotId) : undefined;
    const covered = days(s);
    const harvestMon = typeof s.season.harvestMon === 'number' ? s.season.harvestMon : null;
    return {
      id: s.season.id,
      crop: s.season.crop,
      plotName: plot?.name ?? '',
      tenure: plot?.tenure ?? null,
      landSize: s.season.landSize,
      landUnit: s.season.landUnit,
      from: covered[0] ?? null,
      to: covered[covered.length - 1] ?? null,
      costTotal: s.totals.costTotal,
      costCount: s.totals.costCount,
      revenue: s.totals.revenue,
      soldMon: s.totals.soldMon,
      net: s.totals.profit,
      left: cropLeftOf(s.season, s.totals.soldMon),
      harvestMon,
      yieldPerBigha: yieldPerBigha(harvestMon, s.season.landSize, s.season.landUnit),
    };
  });

  const sum = recordTotals(finished.map((s) => ({ totals: s.totals, harvestMon: s.season.harvestMon })));
  const froms = rows.map((r) => r.from).filter((d): d is string => d !== null).sort();
  const tos = rows.map((r) => r.to).filter((d): d is string => d !== null).sort();

  return {
    rows,
    totals: {
      costTotal: sum.costTotal,
      revenue: sum.revenue,
      harvestMon: sum.harvestMon,
      net: sum.profit,
      incomeWithoutCosts: sum.incomeWithoutCosts,
      unsoldMon: Math.round(rows.reduce((total, r) => total + (r.left.unsold ?? 0), 0) * 100) / 100,
      harvestNotWritten: rows.filter((r) => r.left.unsold === null).length,
    },
    from: froms[0] ?? null,
    to: tos[tos.length - 1] ?? null,
    notShown: record.seasons.length - rows.length,
  };
}
