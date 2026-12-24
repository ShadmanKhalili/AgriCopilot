/**
 * The summary of a finished (harvested) season: what it cost, what it sold
 * for, the yield, and up to three plain lessons from comparing the farmer's
 * own numbers with the typical figures in `src/data/cropBenchmarks.ts`.
 *
 * Pure: no React, no storage. Rules decide, there is no AI here. A part with
 * missing data (no land size, no harvest, no sales) is left out, never guessed.
 */

import type { CostItemKey, CropBenchmark } from '../data/cropBenchmarks';
import { isDay, seasonTotals, unsoldMon } from '../../netlify/functions/_shared/farm-record-model';
import { EXPENSE_TO_BENCHMARK_ITEM } from '../../netlify/functions/_shared/money-model';
import { dhakaDateString } from './farmTaskDates';
import { cropLeftNote, profitView } from './farmRecordView';
import { formatNumber, formatTaka } from './profitPlan';
import { LAND_UNIT_DECIMALS, type ExpenseCategory } from './seasonMath';
import toBn from './banglaNum';

type Lang = 'bn' | 'en';
export interface Bilingual {
  bn: string;
  en: string;
}

/** A cost or price more than this share away from typical is flagged. */
export const FLAG_RATIO = 0.2;
/** A cost line is only flagged when it differs from typical by at least this many taka. */
export const MIN_COST_DIFF_BDT = 300;
export const MAX_LESSONS = 3;
/** The nudge on Home shows a harvest for this many days. */
export const RECENT_HARVEST_DAYS = 21;

/**
 * Which expense category is compared with which typical cost item. It lives
 * in the shared money model (Phase 14) so the server uses the same map.
 */
export { EXPENSE_TO_BENCHMARK_ITEM };

/** The cost item as it reads in a sentence ("... on pesticide"). */
export const ITEM_WORDS: Record<CostItemKey, { bnAt: string; bn: string; en: string }> = {
  seeds: { bnAt: 'বীজে', bn: 'বীজ', en: 'seed' },
  fertilizer: { bnAt: 'সারে', bn: 'সার', en: 'fertiliser' },
  pesticide: { bnAt: 'কীটনাশকে', bn: 'কীটনাশক', en: 'pesticide' },
  irrigation: { bnAt: 'সেচে', bn: 'সেচ', en: 'irrigation' },
  labor: { bnAt: 'মজুরিতে', bn: 'মজুরি', en: 'labour' },
  tillage: { bnAt: 'চাষে', bn: 'চাষ', en: 'ploughing' },
  transport: { bnAt: 'পরিবহনে', bn: 'পরিবহন', en: 'transport' },
};

export type CompareFlag = 'over' | 'under' | 'ok';

export interface CategoryCompare {
  item: CostItemKey;
  actual: number;
  typical: number;
  /** Signed whole percent: +30 means 30% more than typical. */
  pct: number;
  flag: CompareFlag;
}

export interface YieldCompare {
  perBigha: number;
  typicalPerBigha: number;
  pct: number;
  flag: CompareFlag;
}

export interface PriceCompare {
  avgPricePerMon: number;
  typicalPricePerMon: number;
  pct: number;
  flag: CompareFlag;
}

export interface SeasonSummary {
  costTotal: number;
  costCount: number;
  revenue: number;
  soldMon: number;
  /** Sales minus costs. Null until there is at least one sale AND one cost. */
  /** Harvested crop not in the sales, in mon; null when the harvest amount is not written. */
  unsoldMon: number | null;
  net: number | null;
  yield: YieldCompare | null;
  price: PriceCompare | null;
  categories: CategoryCompare[];
  /** Up to three, most telling first. */
  lessons: Bilingual[];
}

export interface SeasonSummaryInput {
  season: { crop: string; harvestMon?: number };
  expenses: Array<{ category: string; amount: number }>;
  sales: Array<{ quantityMon: number; pricePerMon: number }>;
  benchmark: CropBenchmark | null | undefined;
  /** The plot size in decimals (shotangsho). Null or 0 when not known. */
  landDecimals: number | null | undefined;
}

const flagFor = (ratio: number): CompareFlag =>
  ratio >= FLAG_RATIO - 1e-9 ? 'over' : ratio <= -(FLAG_RATIO - 1e-9) ? 'under' : 'ok';

const pctOf = (ratio: number): number => Math.round(ratio * 100);

const pctText = (pct: number, lang: Lang): string => {
  const n = String(Math.abs(pct));
  return lang === 'bn' ? `${toBn(n)}%` : `${n}%`;
};

interface Candidate {
  weight: number;
  text: Bilingual;
}

export const seasonSummary = (input: SeasonSummaryInput): SeasonSummary => {
  const { season, expenses, sales, benchmark } = input;
  const totals = seasonTotals(expenses, sales, season);
  const decimals =
    typeof input.landDecimals === 'number' && Number.isFinite(input.landDecimals) && input.landDecimals > 0
      ? input.landDecimals
      : null;
  const bigha = decimals ? decimals / LAND_UNIT_DECIMALS.bigha : null;

  const candidates: Candidate[] = [];

  // Costs by category against typical per-bigha costs.
  const categories: CategoryCompare[] = [];
  if (benchmark && bigha) {
    const sums = new Map<CostItemKey, number>();
    for (const e of expenses) {
      const item = EXPENSE_TO_BENCHMARK_ITEM[e.category as ExpenseCategory];
      if (!item || !Number.isFinite(e.amount) || e.amount <= 0) continue;
      sums.set(item, (sums.get(item) ?? 0) + e.amount);
    }
    for (const [item, actual] of sums) {
      const typical = Math.round(benchmark.perBighaCosts[item] * bigha);
      if (!(typical > 0)) continue;
      const ratio = (actual - typical) / typical;
      const flag = Math.abs(actual - typical) >= MIN_COST_DIFF_BDT ? flagFor(ratio) : 'ok';
      const row: CategoryCompare = { item, actual, typical, pct: pctOf(ratio), flag };
      categories.push(row);
      if (flag !== 'ok') {
        const w = ITEM_WORDS[item];
        candidates.push({
          weight: Math.abs(ratio),
          text:
            flag === 'over'
              ? {
                  bn: `${w.bnAt} সাধারণের চেয়ে ${pctText(row.pct, 'bn')} বেশি খরচ হয়েছে।`,
                  en: `You spent ${pctText(row.pct, 'en')} more than typical on ${w.en}.`,
                }
              : {
                  bn: `${w.bnAt} সাধারণের চেয়ে ${pctText(row.pct, 'bn')} কম খরচ হয়েছে।`,
                  en: `You spent ${pctText(row.pct, 'en')} less than typical on ${w.en}.`,
                },
        });
      }
    }
    const order = Object.keys(ITEM_WORDS);
    categories.sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
  }

  // Yield per bigha against typical.
  let yieldCompare: YieldCompare | null = null;
  const harvest = season.harvestMon;
  if (benchmark && bigha && typeof harvest === 'number' && Number.isFinite(harvest) && harvest > 0) {
    const perBigha = Math.round((harvest / bigha) * 10) / 10;
    const typicalPerBigha = Math.round(benchmark.defaultYieldPerDecimalMon * LAND_UNIT_DECIMALS.bigha * 10) / 10;
    if (typicalPerBigha > 0) {
      const ratio = (harvest / bigha - typicalPerBigha) / typicalPerBigha;
      const flag = flagFor(ratio);
      const compare: YieldCompare = { perBigha, typicalPerBigha, pct: pctOf(ratio), flag };
      yieldCompare = compare;
      if (flag !== 'ok') {
        const nums = (lang: Lang) => `${formatNumber(perBigha, lang)} / ${formatNumber(typicalPerBigha, lang)}`;
        candidates.push({
          weight: Math.abs(ratio),
          text:
            flag === 'under'
              ? {
                  bn: `প্রতি বিঘায় ফলন সাধারণের চেয়ে ${pctText(compare.pct, 'bn')} কম হয়েছে (${nums('bn')} মণ)।`,
                  en: `Yield per bigha was ${pctText(compare.pct, 'en')} below typical (${nums('en')} mon).`,
                }
              : {
                  bn: `প্রতি বিঘায় ফলন সাধারণের চেয়ে ${pctText(compare.pct, 'bn')} বেশি হয়েছে (${nums('bn')} মণ)।`,
                  en: `Yield per bigha was ${pctText(compare.pct, 'en')} above typical (${nums('en')} mon).`,
                },
        });
      }
    }
  }

  // Average sale price against the typical farm price.
  let priceCompare: PriceCompare | null = null;
  if (benchmark && totals.avgPricePerMon !== null && benchmark.defaultPricePerMon > 0) {
    const typicalPricePerMon = benchmark.defaultPricePerMon;
    const ratio = (totals.avgPricePerMon - typicalPricePerMon) / typicalPricePerMon;
    const flag = flagFor(ratio);
    const compare: PriceCompare = { avgPricePerMon: totals.avgPricePerMon, typicalPricePerMon, pct: pctOf(ratio), flag };
    priceCompare = compare;
    if (flag !== 'ok') {
      // Price is a softer signal than the farmer's own costs and yield, so it counts a little less.
      candidates.push({
        weight: Math.abs(ratio) * 0.9,
        text:
          flag === 'under'
            ? {
                bn: `বিক্রির গড় দাম সাধারণের চেয়ে ${pctText(compare.pct, 'bn')} কম ছিল।`,
                en: `Your average sale price was ${pctText(compare.pct, 'en')} below typical.`,
              }
            : {
                bn: `বিক্রির গড় দাম সাধারণের চেয়ে ${pctText(compare.pct, 'bn')} বেশি ছিল।`,
                en: `Your average sale price was ${pctText(compare.pct, 'en')} above typical.`,
              },
      });
    }
  }

  candidates.sort((a, b) => b.weight - a.weight);

  return {
    costTotal: totals.costTotal,
    costCount: totals.costCount,
    revenue: totals.revenue,
    soldMon: totals.soldMon,
    net: totals.profit,
    unsoldMon: unsoldMon(season.harvestMon, totals.soldMon),
    yield: yieldCompare,
    price: priceCompare,
    categories,
    lessons: candidates.slice(0, MAX_LESSONS).map((c) => c.text),
  };
};

// ---------------------------------------------------------------------------
// Which seasons count as harvested, and when
// ---------------------------------------------------------------------------

export interface HarvestableSeason {
  id: string;
  stage?: string;
  harvestDate?: string;
  updatedAt?: string;
}

/** Harvested the way the server decides it: stage 'harvested', or a real harvest day. */
export const isSeasonHarvested = (s: Pick<HarvestableSeason, 'stage' | 'harvestDate'>): boolean =>
  s.stage === 'harvested' || isDay(s.harvestDate);

/**
 * The Dhaka day the season was harvested: the harvest date when set, else (for
 * stage 'harvested' with no date) the day the record was last changed. Null
 * when the season is not harvested or no day can be worked out.
 */
export const harvestDayOf = (s: HarvestableSeason): string | null => {
  if (!isSeasonHarvested(s)) return null;
  if (isDay(s.harvestDate)) return s.harvestDate;
  const t = Date.parse(String(s.updatedAt ?? ''));
  return Number.isFinite(t) ? dhakaDateString(new Date(t)) : null;
};

const dayIndex = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/**
 * The most recently harvested season whose harvest day is within `withinDays`
 * of `today` (a Dhaka 'YYYY-MM-DD'). A harvest day in the future is ignored.
 */
export const recentlyHarvested = <T extends HarvestableSeason>(
  seasons: T[],
  today: string,
  withinDays: number = RECENT_HARVEST_DAYS
): T | null => {
  if (!isDay(today)) return null;
  let best: { season: T; day: string } | null = null;
  for (const s of seasons) {
    const day = harvestDayOf(s);
    if (!day) continue;
    const age = dayIndex(today) - dayIndex(day);
    if (age < 0 || age > withinDays) continue;
    if (!best || day > best.day) best = { season: s, day };
  }
  return best ? best.season : null;
};

// ---------------------------------------------------------------------------
// Words for the screen and the Listen button
// ---------------------------------------------------------------------------

/** "লাভ"/"ক্ষতি" with the amount; null when the net is not known. */
export const netWords = (
  net: number | null,
  lang: Lang,
  /** Harvested crop not in the sales, in mon; null when the harvest amount is not written. */
  unsold: number | null = 0
): { word: string; amount: string; tone: 'profit' | 'loss' | 'even' | 'open'; note: string } | null => {
  if (net === null) return null;
  const amount = formatTaka(net, lang);
  if (unsold !== 0) {
    const view = profitView({ profit: net }, lang, { unsold, growing: false });
    return { word: view.word, amount, tone: net < 0 ? 'open' : 'profit', note: cropLeftNote({ unsold, growing: false }, lang) };
  }
  if (net > 0) return { word: lang === 'bn' ? 'লাভ' : 'Profit', amount, tone: 'profit', note: '' };
  if (net < 0) return { word: lang === 'bn' ? 'ক্ষতি' : 'Loss', amount, tone: 'loss', note: '' };
  return { word: lang === 'bn' ? 'লাভ-ক্ষতি সমান' : 'Break-even', amount, tone: 'even', note: '' };
};

/** One short text for the Listen button. */
export const summarySpeech = (summary: SeasonSummary, cropName: string, lang: Lang): string => {
  const bn = lang === 'bn';
  const parts: string[] = [];
  parts.push(bn ? `${cropName}, মৌসুমের হিসাব।` : `${cropName}, season summary.`);
  if (summary.costCount > 0) parts.push(bn ? `খরচ ${formatTaka(summary.costTotal, lang)}।` : `Costs ${formatTaka(summary.costTotal, lang)}.`);
  if (summary.soldMon > 0) parts.push(bn ? `বিক্রি ${formatTaka(summary.revenue, lang)}।` : `Sales ${formatTaka(summary.revenue, lang)}.`);
  const net = netWords(summary.net, lang, summary.unsoldMon);
  if (net) parts.push(bn ? `${net.word} ${net.amount}।` : `${net.word} ${net.amount}.`);
  if (net?.note) parts.push(net.note);
  for (const lesson of summary.lessons) parts.push(lesson[lang]);
  return parts.join(' ');
};
