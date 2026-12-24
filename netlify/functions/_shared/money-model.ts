/**
 * Phase 14 money coach, part A: what this season may earn, and which costs
 * are running well over the typical figure.
 *
 * Pure: no React, no storage, no network, no AI. Both the app (Home "My
 * season" card, the farm record) and the assistant tools use this one
 * function, so the screens and the assistant say the same numbers.
 *
 * Inputs come from three kinds of source, and the result says which one each
 * number used:
 *   - the farmer's own entries (costs, sales, planned yield and price, harvest)
 *   - the government bulletin or farmer-reported local prices (passed in)
 *   - the typical figures in `src/data/cropBenchmarks.ts` (an estimate,
 *     still pending agronomist review)
 *
 * When a part has nothing behind it, it is left out (null) and named in
 * `missing`, never guessed.
 */

import type { CostItemKey, CropBenchmark } from '../../../src/data/cropBenchmarks.ts';
import { LAND_UNIT_DECIMALS, type ExpenseCategory } from '../../../src/utils/seasonMath.ts';
import { isDay, seasonTotals, type SeasonStage } from './farm-record-model.ts';

/**
 * Which of the farmer's expense categories is compared with which typical
 * cost item (`perBighaCosts`). The names match one to one. `lease` (land rent)
 * and `other` have no typical figure, so they are NOT compared; they still
 * count in the cost total.
 */
export const EXPENSE_TO_BENCHMARK_ITEM: Record<ExpenseCategory, CostItemKey | null> = {
  seeds: 'seeds',
  fertilizer: 'fertilizer',
  pesticide: 'pesticide',
  irrigation: 'irrigation',
  labor: 'labor',
  tillage: 'tillage',
  transport: 'transport',
  lease: null,
  other: null,
};

/** The order cost items are listed in (same as the season summary). */
const ITEM_ORDER: CostItemKey[] = ['seeds', 'fertilizer', 'pesticide', 'irrigation', 'labor', 'tillage', 'transport'];

/** Band around the expected full-season cost. */
export const COST_BAND = 0.1;
/** Band around the expected yield. */
export const YIELD_BAND = 0.15;
/**
 * How far below the Dhaka bulletin price the farm price may be. The bulletin is
 * a city market price, so the low end of the estimate is worked out with this
 * much taken off. A cautious assumption, PENDING AGRONOMIST REVIEW.
 */
export const BULLETIN_FARM_GATE_BAND = 0.25;
/** A cost item is flagged when spent is at least this multiple of its typical full-season amount. */
export const OVER_RATIO = 1.2;
/** ...and at least this many taka over it (so a tiny plot is not flagged over a few taka). */
export const MIN_OVER_BDT = 300;
/** Costs noted in at least this many categories (seed, fertiliser, ...) for high confidence. */
export const HIGH_CONFIDENCE_ITEMS = 3;
/** Estimated profit is rounded to this many taka (it is an estimate, not an account). */
export const NET_ROUNDING = 100;

export type PriceSource = 'sales' | 'farmer' | 'local' | 'bulletin' | 'benchmark';
export type YieldSource = 'harvest' | 'farmer' | 'benchmark';
export type CostSource = 'actual' | 'benchmark' | 'spent';
export type Confidence = 'low' | 'medium' | 'high';

/** Why a part of the forecast is weak or left out. Stable keys; see `MISSING_LABELS`. */
export type MissingKey = 'land' | 'benchmark' | 'sowingDate' | 'costs' | 'price' | 'yield' | 'harvest';

export const MISSING_LABELS: Record<MissingKey, { bn: string; en: string }> = {
  land: { bn: 'জমির মাপ', en: 'land size' },
  benchmark: { bn: 'এই ফসলের সাধারণ হিসাব', en: 'typical figures for this crop' },
  sowingDate: { bn: 'লাগানোর তারিখ', en: 'planting date' },
  costs: { bn: 'খরচের হিসাব', en: 'costs' },
  price: { bn: 'বাজারদর বা বিক্রির দাম', en: 'a market or sale price' },
  yield: { bn: 'ফলনের হিসাব', en: 'expected yield' },
  harvest: { bn: 'মোট ফলন (মণ)', en: 'total harvest (mon)' },
};

export interface Range {
  low: number;
  high: number;
}

export interface CostCheck {
  item: CostItemKey;
  /** What the farmer noted for this item so far, BDT. */
  spent: number;
  /** The typical full-season amount for this item on this land, BDT. */
  typical: number;
  /** spent / typical, two decimals (1.3 = 30% over). */
  ratio: number;
  /** Never 'under' mid-season: the season is not over yet. */
  flag: 'over' | 'ok';
}

export interface MarketPriceInput {
  /** BDT per mon (40 kg), already converted by the caller. */
  perMon: number;
  source: 'bulletin' | 'local';
}

export interface ForecastSeasonInput {
  crop: string;
  stage?: SeasonStage;
  sowingDate?: string;
  harvestDate?: string;
  /** Actual harvest for the whole plot, mon. */
  harvestMon?: number;
  /** Planned harvest for the whole plot, mon (from the profit plan). */
  expectedYieldMon?: number;
  /** The price the farmer planned with, BDT per mon. */
  expectedPricePerMon?: number;
}

export interface SeasonForecastInput {
  season: ForecastSeasonInput;
  expenses: Array<{ category: string; amount: number }>;
  sales: Array<{ quantityMon: number; pricePerMon: number }>;
  benchmark: CropBenchmark | null | undefined;
  /** Plot size in decimals (shotangsho). Null or 0 when not known. */
  landDecimals: number | null | undefined;
  /** Dhaka 'YYYY-MM-DD'. */
  today: string;
  marketPrice?: MarketPriceInput | null;
}

export interface SeasonForecast {
  /** Noted costs so far, BDT (the farmer's own entries). */
  costSoFar: number;
  /** Money from noted sales so far, BDT. */
  salesSoFar: number;
  /**
   * The full-season cost: max(spent, typical for this land) ±10%, never below
   * what is already spent. Collapses to the actual once harvested. Null when
   * the season is not harvested and there is no typical figure to go by.
   */
  expectedCost: Range | null;
  expectedCostSource: CostSource | null;
  /** Whole-plot harvest, mon: actual once harvested, else planned/benchmark ±15%. Null with no basis. */
  expectedYieldMon: Range | null;
  expectedYieldSource: YieldSource | null;
  /** The price used for what is not sold yet. Null with no basis at all. */
  pricePerMon: { value: number; source: PriceSource } | null;
  /** Sales so far + unsold harvest × price − cost. Null when cost, yield or price is missing. */
  expectedNet: Range | null;
  /** True when every part is the farmer's actual figure (harvested, all sold, costs noted). */
  exact: boolean;
  costChecks: CostCheck[];
  confidence: Confidence;
  missing: MissingKey[];
  /** True once the season counts as harvested. */
  harvested: boolean;
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const roundTo = (n: number, step: number): number => Math.round(n / step) * step;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round1 = (n: number): number => Math.round(n * 10) / 10;

const isHarvested = (season: ForecastSeasonInput, today: string): boolean =>
  season.stage === 'harvested' || (isDay(season.harvestDate) && (!isDay(today) || season.harvestDate <= today));

/** Typical full-season cost of each benchmark item on this land, whole taka. */
const typicalByItem = (benchmark: CropBenchmark, bigha: number): Map<CostItemKey, number> => {
  const out = new Map<CostItemKey, number>();
  for (const item of ITEM_ORDER) {
    const per = benchmark.perBighaCosts[item];
    if (positive(per)) out.set(item, Math.round(per * bigha));
  }
  return out;
};

export const seasonForecast = (input: SeasonForecastInput): SeasonForecast => {
  const { season, benchmark, today } = input;
  const expenses = (Array.isArray(input.expenses) ? input.expenses : []).filter((e) => positive(e?.amount));
  const sales = (Array.isArray(input.sales) ? input.sales : []).filter(
    (s) => positive(s?.quantityMon) && positive(s?.pricePerMon)
  );
  const totals = seasonTotals(expenses, sales, season);
  const decimals = positive(input.landDecimals) ? input.landDecimals : null;
  const bigha = decimals ? decimals / LAND_UNIT_DECIMALS.bigha : null;
  const harvested = isHarvested(season, today);
  const missing: MissingKey[] = [];
  if (!decimals) missing.push('land');
  if (!benchmark) missing.push('benchmark');
  if (!isDay(season.sowingDate)) missing.push('sowingDate');
  if (expenses.length === 0) missing.push('costs');

  // ---- Costs by item, and the cost checks --------------------------------
  const spentByItem = new Map<CostItemKey, number>();
  let spentUncompared = 0;
  for (const e of expenses) {
    const item = EXPENSE_TO_BENCHMARK_ITEM[e.category as ExpenseCategory];
    if (item) spentByItem.set(item, (spentByItem.get(item) ?? 0) + e.amount);
    else spentUncompared += e.amount;
  }
  const typical = benchmark && bigha ? typicalByItem(benchmark, bigha) : null;
  const costChecks: CostCheck[] = [];
  if (typical) {
    for (const item of ITEM_ORDER) {
      const spent = spentByItem.get(item) ?? 0;
      const typ = typical.get(item) ?? 0;
      if (!(spent > 0) || !(typ > 0)) continue;
      const over = spent >= typ * OVER_RATIO - 1e-9 && spent - typ >= MIN_OVER_BDT;
      costChecks.push({ item, spent, typical: typ, ratio: round2(spent / typ), flag: over ? 'over' : 'ok' });
    }
  }

  // ---- Expected full-season cost ----------------------------------------
  const spent = totals.costTotal;
  let expectedCost: Range | null = null;
  let expectedCostSource: CostSource | null = null;
  if (harvested && expenses.length > 0) {
    expectedCost = { low: spent, high: spent };
    expectedCostSource = 'actual';
  } else if (typical) {
    const typicalTotal = [...typical.values()].reduce((a, b) => a + b, 0);
    // Land rent and "other" have no typical figure; what is spent on them comes on top.
    const base = Math.max(spent, typicalTotal + spentUncompared);
    expectedCost = {
      low: Math.max(spent, Math.round(base * (1 - COST_BAND))),
      high: Math.max(spent, Math.round(base * (1 + COST_BAND))),
    };
    expectedCostSource = 'benchmark';
  }

  // ---- Expected yield ----------------------------------------------------
  const soldMon = totals.soldMon;
  const benchmarkYield = benchmark && decimals && positive(benchmark.defaultYieldPerDecimalMon)
    ? round1(benchmark.defaultYieldPerDecimalMon * decimals)
    : null;
  let expectedYieldMon: Range | null = null;
  let expectedYieldSource: YieldSource | null = null;
  // Zero is an answer too: the crop failed, so there is nothing left to earn.
  if (harvested && typeof season.harvestMon === 'number' && season.harvestMon >= 0) {
    const h = Math.max(season.harvestMon, soldMon);
    expectedYieldMon = { low: h, high: h };
    expectedYieldSource = 'harvest';
  } else {
    if (harvested) missing.push('harvest');
    let planned: number | null = null;
    if (positive(season.expectedYieldMon)) {
      planned = season.expectedYieldMon;
      // The profit plan starts from the typical yield; unchanged, it is still the typical figure.
      expectedYieldSource =
        benchmarkYield !== null && Math.abs(planned - benchmarkYield) <= Math.max(0.5, benchmarkYield * 0.01)
          ? 'benchmark'
          : 'farmer';
    } else if (benchmarkYield !== null && benchmarkYield > 0) {
      planned = benchmarkYield;
      expectedYieldSource = 'benchmark';
    }
    if (planned !== null) {
      expectedYieldMon = {
        low: Math.max(soldMon, round1(planned * (1 - YIELD_BAND))),
        high: Math.max(soldMon, round1(planned * (1 + YIELD_BAND))),
      };
    } else if (soldMon > 0 && harvested) {
      expectedYieldMon = { low: soldMon, high: soldMon };
      expectedYieldSource = 'harvest';
    } else {
      missing.push('yield');
    }
  }

  // ---- Price for what is not sold yet ------------------------------------
  let pricePerMon: SeasonForecast['pricePerMon'] = null;
  const market = input.marketPrice && positive(input.marketPrice.perMon) ? input.marketPrice : null;
  // The plan's price starts at the typical price; unchanged, it is not the farmer's own figure.
  const farmerPrice =
    positive(season.expectedPricePerMon) &&
    !(benchmark && Math.round(season.expectedPricePerMon) === Math.round(benchmark.defaultPricePerMon))
      ? Math.round(season.expectedPricePerMon)
      : null;
  if (totals.avgPricePerMon !== null) pricePerMon = { value: totals.avgPricePerMon, source: 'sales' };
  else if (farmerPrice !== null) pricePerMon = { value: farmerPrice, source: 'farmer' };
  else if (market?.source === 'local') pricePerMon = { value: Math.round(market.perMon), source: 'local' };
  else if (market?.source === 'bulletin') pricePerMon = { value: Math.round(market.perMon), source: 'bulletin' };
  else if (benchmark && positive(benchmark.defaultPricePerMon))
    pricePerMon = { value: Math.round(benchmark.defaultPricePerMon), source: 'benchmark' };
  const realPrice = pricePerMon !== null && ['sales', 'local', 'bulletin'].includes(pricePerMon.source);
  if (!realPrice) missing.push('price');

  // ---- Expected net ------------------------------------------------------
  let expectedNet: Range | null = null;
  let exact = false;
  if (expectedCost && expectedYieldMon) {
    const unsoldLow = Math.max(0, expectedYieldMon.low - soldMon);
    const unsoldHigh = Math.max(0, expectedYieldMon.high - soldMon);
    const needsPrice = unsoldHigh > 0;
    if (!needsPrice || pricePerMon) {
      const price = pricePerMon?.value ?? 0;
      const lowPrice = pricePerMon?.source === 'bulletin' ? price * (1 - BULLETIN_FARM_GATE_BAND) : price;
      const revLow = totals.revenue + unsoldLow * lowPrice;
      const revHigh = totals.revenue + unsoldHigh * price;
      exact = expectedCostSource === 'actual' && expectedYieldSource === 'harvest' && !needsPrice;
      const low = revLow - expectedCost.high;
      const high = revHigh - expectedCost.low;
      expectedNet = exact
        ? { low: Math.round(low), high: Math.round(high) }
        : { low: roundTo(low, NET_ROUNDING), high: roundTo(high, NET_ROUNDING) };
    }
  }

  // ---- Confidence --------------------------------------------------------
  let confidence: Confidence = 'medium';
  if (exact) confidence = 'high';
  else if (!expectedNet || (!isDay(season.sowingDate) && expenses.length === 0)) confidence = 'low';
  else if (new Set(expenses.map((e) => e.category)).size >= HIGH_CONFIDENCE_ITEMS && realPrice && pricePerMon?.source !== 'bulletin')
    // A Dhaka market price is not the farm price, so it never makes the estimate "high".
    confidence = 'high';

  return {
    costSoFar: spent,
    salesSoFar: totals.revenue,
    expectedCost,
    expectedCostSource,
    expectedYieldMon,
    expectedYieldSource,
    pricePerMon,
    expectedNet,
    exact,
    costChecks,
    confidence,
    missing,
    harvested,
  };
};

/** Cost checks flagged 'over', the furthest over first. */
export const overTypicalChecks = (forecast: Pick<SeasonForecast, 'costChecks'>): CostCheck[] =>
  forecast.costChecks.filter((c) => c.flag === 'over').sort((a, b) => b.ratio - a.ratio);

/** Whole percent over typical: ratio 1.3 -> 30. */
export const overPercent = (check: Pick<CostCheck, 'ratio'>): number => Math.round((check.ratio - 1) * 100);
