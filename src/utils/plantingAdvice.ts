/**
 * "What should I plant?" worked out from rules, with no AI call.
 *
 * The answer is up to three crops for this month and place. Each carries plain
 * reasons the farmer can read (or hear): is it the right time, how does the
 * crop cope with the risks of the district, does it like the soil, what is the
 * typical profit, what happened on the farmer's own land before, and does it
 * follow a relative of itself.
 *
 * The data is in `data/plantingGuide.ts` (general guidance pending agronomist
 * review) and `data/cropBenchmarks.ts` (typical costs, yields, prices).
 * Anything not known is left out: no reason is ever guessed.
 *
 * Pure: no React, no storage, no network. The screen gathers the inputs.
 */

import { CROP_BENCHMARKS, type CropBenchmark } from '../data/cropBenchmarks';
import {
  PLANTING_GUIDE,
  PLANTING_GUIDE_KEYS,
  ROTATION_FAMILIES,
  SOIL_CLASSES,
  SOIL_LABELS,
  type PlantingGuideEntry,
  type SoilClass,
} from '../data/plantingGuide';
import type { StressType } from './climateZones';
import { KG_PER_MON, LAND_UNIT_DECIMALS } from './seasonMath';
import { formatTaka } from './profitPlan';
import toBn from './banglaNum';

export type Lang = 'bn' | 'en';
export interface Bilingual {
  bn: string;
  en: string;
}

export type ReasonKind = 'season' | 'zone' | 'soil' | 'price' | 'history' | 'rotation';

export interface PlantingReason {
  kind: ReasonKind;
  tone: 'good' | 'warn';
  text: Bilingual;
}

export interface PlantingAdviceItem {
  /** Profit-calculator crop key, e.g. `potato`. */
  crop: string;
  score: number;
  name: Bilingual;
  emoji: string;
  reasons: PlantingReason[];
}

/** A season the farmer already has, newest information first is not required. */
export interface PastSeasonInput {
  crop: string;
  /** Revenue minus recorded costs, BDT. Leave out when sales or costs were not noted. */
  net?: number | null;
  harvestDate?: string;
  /** Used for "the last season" when there is no harvest date (a crop still in the field). */
  sowingDate?: string;
}

/** A published price range for a crop itself (not a related product), BDT per kg. */
export interface PriceInput {
  crop: string;
  low: number;
  high: number;
}

export interface PlantingAdviceInput {
  /** 1 = January ... 12 = December, in Bangladesh time. */
  month: number;
  /** The district's stresses, strongest first. Empty = unknown or none: no zone reason. */
  districtRisks?: StressType[];
  /** The farmer's own soil words ("দোআঁশ মাটি (নলকূপ সেচ)", "Loamy") or a soil class. */
  soilType?: string | null;
  /** `estimate` = worked out from satellite soil data, not told by the farmer. */
  soilSource?: 'profile' | 'estimate';
  pastSeasons?: PastSeasonInput[];
  /** Bulletin prices, BDT per kg. */
  prices?: PriceInput[];
  benchmarks?: Record<string, CropBenchmark>;
  guide?: Record<string, PlantingGuideEntry>;
  /** 'YYYY-MM-DD'. With it, a season older than 15 months is not "the last season". */
  today?: string;
  /** How many crops to return. */
  limit?: number;
}

// ---------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------

const MONTH_NAMES: Bilingual[] = [
  { bn: 'জানুয়ারি', en: 'January' },
  { bn: 'ফেব্রুয়ারি', en: 'February' },
  { bn: 'মার্চ', en: 'March' },
  { bn: 'এপ্রিল', en: 'April' },
  { bn: 'মে', en: 'May' },
  { bn: 'জুন', en: 'June' },
  { bn: 'জুলাই', en: 'July' },
  { bn: 'আগস্ট', en: 'August' },
  { bn: 'সেপ্টেম্বর', en: 'September' },
  { bn: 'অক্টোবর', en: 'October' },
  { bn: 'নভেম্বর', en: 'November' },
  { bn: 'ডিসেম্বর', en: 'December' },
];

const isMonth = (m: unknown): m is number => typeof m === 'number' && Number.isInteger(m) && m >= 1 && m <= 12;

export const monthName = (month: number, lang: Lang): string => (isMonth(month) ? MONTH_NAMES[month - 1][lang] : '');

/**
 * Months as runs: [12, 1] is "December-January", [10, 11, 6, 7] is
 * "June-July and October-November". December runs on into January.
 */
export const monthRangeText = (months: number[], lang: Lang): string => {
  const set = new Set(months.filter(isMonth));
  if (!set.size) return '';
  const prev = (m: number) => (m === 1 ? 12 : m - 1);
  const next = (m: number) => (m === 12 ? 1 : m + 1);
  const runs: Array<[number, number]> = [];
  for (let m = 1; m <= 12; m++) {
    if (!set.has(m) || set.has(prev(m))) continue;
    let end = m;
    while (set.has(next(end)) && next(end) !== m) end = next(end);
    runs.push([m, end]);
  }
  // Every month: there is no start; say so plainly.
  if (!runs.length) return lang === 'bn' ? 'সারা বছর' : 'all year';
  const text = runs.map(([a, b]) =>
    a === b ? MONTH_NAMES[a - 1][lang] : `${MONTH_NAMES[a - 1][lang]}–${MONTH_NAMES[b - 1][lang]}`
  );
  return text.join(lang === 'bn' ? ' ও ' : ' and ');
};

// ---------------------------------------------------------------------------
// Soil words
// ---------------------------------------------------------------------------

/**
 * The soil class for the words a farmer (or the profile screen) uses:
 * "দোআঁশ মাটি (নলকূপ সেচ)", "Loamy (Deep Tubewell)", "বেলে", "clay".
 * Any kind of loam (sandy loam, clay loam, বেলে দোআঁশ) counts as loam.
 * Null for words it does not know.
 */
export const soilClassFromText = (text: string | null | undefined): SoilClass | null => {
  if (typeof text !== 'string') return null;
  const t = text.normalize('NFC').toLowerCase();
  if (!t.trim()) return null;
  if (/দোআঁশ|দোআশ|দোয়াঁশ|দো-আঁশ|loam/.test(t)) return 'loam';
  if (/এঁটেল|এটেল|কাদা|clay/.test(t)) return 'clay';
  if (/বেলে|বালু|বালি|sand/.test(t)) return 'sandy';
  if (/পলি|silt|alluvi/.test(t)) return 'silt';
  return null;
};

const isSoilClass = (value: unknown): value is SoilClass =>
  typeof value === 'string' && (SOIL_CLASSES as string[]).includes(value);

/**
 * A soil class from how much clay, sand and silt a soil map reports
 * (percent, about 100 together). Rough, on purpose: it only has to tell the
 * four classes the guide knows apart. Null when the numbers do not add up.
 */
export const soilClassFromTexture = (t: { clay: number; sand: number; silt: number }): SoilClass | null => {
  const { clay, sand, silt } = t ?? ({} as { clay: number; sand: number; silt: number });
  if (![clay, sand, silt].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return null;
  const total = clay + sand + silt;
  if (total < 90 || total > 110) return null;
  if (clay >= 40) return 'clay';
  if (sand >= 70) return 'sandy';
  if (silt >= 50 && clay < 27) return 'silt';
  return 'loam';
};

// ---------------------------------------------------------------------------
// Typical profit
// ---------------------------------------------------------------------------

export interface TypicalProfit {
  revenue: number;
  cost: number;
  profit: number;
  /** Profit as a share of cost (0.1 = 10%). */
  margin: number;
}

/** Typical profit for one bigha, at the benchmark price or at `pricePerMon`. */
export const typicalProfitPerBigha = (benchmark: CropBenchmark, pricePerMon?: number): TypicalProfit => {
  const price =
    typeof pricePerMon === 'number' && Number.isFinite(pricePerMon) && pricePerMon > 0
      ? pricePerMon
      : benchmark.defaultPricePerMon;
  const revenue = Math.round(benchmark.defaultYieldPerDecimalMon * LAND_UNIT_DECIMALS.bigha * price);
  const cost = Object.values(benchmark.perBighaCosts).reduce((sum, n) => sum + n, 0);
  const profit = revenue - cost;
  return { revenue, cost, profit, margin: cost > 0 ? profit / cost : 0 };
};

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const RISK_WORDS: Record<StressType, Bilingual> = {
  flood: { bn: 'বন্যা বা জলাবদ্ধতার ঝুঁকি', en: 'flood or waterlogging risk' },
  salinity: { bn: 'মাটি-পানির লবণ', en: 'salty soil and water' },
  drought: { bn: 'খরা', en: 'drought' },
  cold: { bn: 'শীতের ঠান্ডা', en: 'winter cold waves' },
};

const has = <T>(record: Record<string, T>, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

/** Bangla numerals in a Bangla sentence; English text is left alone. */
const bnText = (text: string): string => toBn(text);

/** Round a profit to the nearest thousand taka, so it reads as the estimate it is. */
const roundThousand = (n: number): number => Math.round(n / 1000) * 1000;

const DAY_MS = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const dayNumber = (value: string | undefined): number | null => {
  const m = typeof value === 'string' ? DAY_RE.exec(value) : null;
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? Math.round(ms / DAY_MS) : null;
};

/** A season this much older than today is not "the last season". */
const ROTATION_MEMORY_DAYS = 460;

// ---------------------------------------------------------------------------
// The reasons
// ---------------------------------------------------------------------------

interface Scored {
  reason: PlantingReason;
  score: number;
}

const seasonReason = (name: Bilingual, entry: PlantingGuideEntry, month: number): Scored | null => {
  if (!entry.sowMonths.includes(month)) return null;
  const range = { bn: monthRangeText(entry.bestMonths, 'bn'), en: monthRangeText(entry.bestMonths, 'en') };
  if (entry.bestMonths.includes(month)) {
    return {
      score: 4,
      reason: {
        kind: 'season',
        tone: 'good',
        text: {
          bn: `এখন ${name.bn} লাগানোর সেরা সময় (${range.bn})`,
          en: `Now is the best time to plant ${name.en} (${range.en})`,
        },
      },
    };
  }
  // In the window but not the best months: early or late.
  const ahead = Math.min(...entry.bestMonths.map((b) => (b - month + 12) % 12));
  const behind = Math.min(...entry.bestMonths.map((b) => (month - b + 12) % 12));
  const early = ahead < behind;
  return {
    score: 2,
    reason: {
      kind: 'season',
      tone: 'warn',
      text: early
        ? {
            bn: `${name.bn} লাগানোর সময় সবে শুরু। সেরা সময় ${range.bn}`,
            en: `The time to plant ${name.en} is just starting. Best time: ${range.en}`,
          }
        : {
            bn: `${name.bn} লাগানোর সময় প্রায় শেষ। সেরা সময় ${range.bn}`,
            en: `The time to plant ${name.en} is nearly over. Best time: ${range.en}`,
          },
    },
  };
};

const zoneReasons = (
  name: Bilingual,
  entry: PlantingGuideEntry,
  risks: StressType[]
): { reasons: Scored[]; poor: number } => {
  const reasons: Scored[] = [];
  let poor = 0;
  for (const risk of risks) {
    const tolerance = entry.tolerance[risk];
    if (!tolerance) continue;
    if (tolerance === 'poor') poor += 1;
    // Two lines at most: a long list is not read.
    if (reasons.length >= 2) continue;
    const word = RISK_WORDS[risk];
    reasons.push(
      tolerance === 'good'
        ? {
            score: 1,
            reason: {
              kind: 'zone',
              tone: 'good',
              text: {
                bn: `আপনার এলাকায় ${word.bn} আছে। ${name.bn} এটা তুলনামূলক ভালো সহ্য করে`,
                en: `Your area has ${word.en}. ${name.en} copes with it fairly well`,
              },
            },
          }
        : {
            score: -2,
            reason: {
              kind: 'zone',
              tone: 'warn',
              text: {
                bn: `আপনার এলাকায় ${word.bn} আছে। ${name.bn} এতে বেশি ক্ষতিগ্রস্ত হয়`,
                en: `Your area has ${word.en}. ${name.en} is at higher risk from it`,
              },
            },
          }
    );
  }
  return { reasons, poor };
};

const soilReason = (
  name: Bilingual,
  entry: PlantingGuideEntry,
  soil: SoilClass | null,
  source: 'profile' | 'estimate'
): Scored | null => {
  if (!soil) return null;
  const fit = entry.soil[soil];
  if (fit !== 'good' && fit !== 'poor') return null;
  const label = SOIL_LABELS[soil];
  const mine =
    source === 'estimate'
      ? { bn: `আপনার জমির মাটি আনুমানিক ${label.bn} (উপগ্রহের তথ্য)`, en: `Your soil looks ${label.en} (satellite data)` }
      : { bn: `আপনার ${label.bn} মাটিতে`, en: `On your ${label.en} soil` };
  if (fit === 'good') {
    return {
      score: 1,
      reason: {
        kind: 'soil',
        tone: 'good',
        text:
          source === 'estimate'
            ? { bn: `${mine.bn}। ${name.bn} ভালো হওয়ার কথা`, en: `${mine.en}. ${name.en} should do well` }
            : { bn: `${mine.bn} ${name.bn} ভালো হয়`, en: `${mine.en} ${name.en} does well` },
      },
    };
  }
  return {
    score: -2,
    reason: {
      kind: 'soil',
      tone: 'warn',
      text:
        source === 'estimate'
          ? { bn: `${mine.bn}। এই মাটিতে ${name.bn} ভালো হয় না`, en: `${mine.en}. Not a good soil for ${name.en}` }
          : { bn: `${mine.bn} ${name.bn} ভালো হয় না`, en: `${mine.en} ${name.en} does not do well` },
    },
  };
};

const priceReason = (benchmark: CropBenchmark | undefined, price: PriceInput | undefined): Scored | null => {
  if (!benchmark) return null;
  // The bulletin is a Dhaka wholesale range, not a farm-gate price. It is used
  // only when it is LOWER than the typical price (a falling market is worth
  // knowing); a higher bulletin price never inflates the estimate.
  const bulletinPerMon =
    price && Number.isFinite(price.low) && price.low > 0 ? Math.round(price.low * KG_PER_MON) : null;
  const useBulletin = bulletinPerMon !== null && bulletinPerMon < benchmark.defaultPricePerMon;
  const result = typicalProfitPerBigha(benchmark, useBulletin ? bulletinPerMon! : benchmark.defaultPricePerMon);
  const basis = useBulletin
    ? { bn: 'সরকারি বাজার-দরের সর্বনিম্ন দাম (ঢাকা পাইকারি) ধরলে', en: 'at the lowest price in the government bulletin (Dhaka wholesale)' }
    : { bn: 'সাধারণ খরচ ও দাম ধরলে', en: 'at typical costs and prices' };
  const amount = formatTaka(roundThousand(result.profit), 'en');
  const amountBn = formatTaka(roundThousand(result.profit), 'bn');

  if (result.margin < -0.05) {
    return {
      score: -2,
      reason: {
        kind: 'price',
        tone: 'warn',
        text: {
          bn: `আনুমানিক: ${basis.bn} বিঘায় প্রায় ${amountBn} লোকসান হতে পারে`,
          en: `Estimate: ${basis.en}, about ${amount} loss per bigha`,
        },
      },
    };
  }
  if (result.margin < 0.1) {
    return {
      score: -1,
      reason: {
        kind: 'price',
        tone: 'warn',
        text: {
          bn: `আনুমানিক: ${basis.bn} বিঘায় লাভ খুব কম বা প্রায় নেই`,
          en: `Estimate: ${basis.en}, little or no profit per bigha`,
        },
      },
    };
  }
  return {
    score: 1,
    reason: {
      kind: 'price',
      tone: 'good',
      text: {
        bn: `আনুমানিক: ${basis.bn} বিঘায় প্রায় ${amountBn} লাভ হতে পারে`,
        en: `Estimate: ${basis.en}, about ${amount} profit per bigha`,
      },
    },
  };
};

const historyReason = (crop: string, past: PastSeasonInput[]): Scored | null => {
  // The newest of the farmer's own seasons of this crop that has a net figure.
  const mine = past
    .map((s, index) => ({ s, index, when: s.harvestDate || s.sowingDate || '' }))
    .filter((x) => x.s.crop === crop && typeof x.s.net === 'number' && Number.isFinite(x.s.net) && x.s.net !== 0)
    .sort((a, b) => b.when.localeCompare(a.when) || a.index - b.index);
  const best = mine[0];
  if (!best) return null;
  const net = best.s.net as number;
  const amount = formatTaka(net, 'en');
  const amountBn = formatTaka(net, 'bn');
  return net > 0
    ? {
        score: 2,
        reason: {
          kind: 'history',
          tone: 'good',
          text: {
            bn: `আপনার নিজের হিসাবে আগের বার এতে ${amountBn} লাভ হয়েছিল`,
            en: `By your own record, this crop made ${amount} profit last time`,
          },
        },
      }
    : {
        score: -2,
        reason: {
          kind: 'history',
          tone: 'warn',
          text: {
            bn: `আপনার নিজের হিসাবে আগের বার এতে ${amountBn} লোকসান হয়েছিল`,
            en: `By your own record, this crop lost ${amount} last time`,
          },
        },
      };
};

const rotationReason = (
  entry: PlantingGuideEntry,
  last: { crop: string; entry: PlantingGuideEntry } | null
): Scored | null => {
  if (!last || last.entry.family !== entry.family) return null;
  const family = ROTATION_FAMILIES[entry.family];
  return {
    // Rice after rice is the usual pattern here, so it counts for less.
    score: entry.family === 'rice' ? -1 : -2,
    reason: {
      kind: 'rotation',
      tone: 'warn',
      text: {
        bn: `গত মৌসুমে ${last.entry.nameBn} ছিল। ${family.tipBn}`,
        en: `Last season you grew ${last.entry.nameEn}. ${family.tipEn}`,
      },
    },
  };
};

/** The farmer's most recent season that has a date, as a guide crop. */
const lastSeasonCrop = (
  past: PastSeasonInput[],
  guide: Record<string, PlantingGuideEntry>,
  today: string | undefined
): { crop: string; entry: PlantingGuideEntry } | null => {
  const todayDay = dayNumber(today);
  const dated = past
    .map((s, index) => ({ s, index, when: s.harvestDate || s.sowingDate || '' }))
    .filter((x) => dayNumber(x.when) !== null && has(guide, x.s.crop))
    .filter((x) => todayDay === null || todayDay - (dayNumber(x.when) as number) <= ROTATION_MEMORY_DAYS)
    .sort((a, b) => b.when.localeCompare(a.when) || a.index - b.index);
  const first = dated[0];
  return first ? { crop: first.s.crop, entry: guide[first.s.crop] } : null;
};

// ---------------------------------------------------------------------------
// The advice
// ---------------------------------------------------------------------------

/**
 * Up to `limit` (3) crops worth starting this month, best first.
 *
 * - A crop out of its sowing months is left out.
 * - A crop the district's risks hurt on two counts is left out; on one count it
 *   stays with a warning.
 * - Nothing else leaves a crop out: warnings (soil, price, past loss, rotation)
 *   lower its place in the list, and the farmer sees them as reasons.
 * - Reasons come in the order season, zone, soil, price, history, rotation.
 *   The text is in Bangla numerals for `bn`.
 */
export function plantingAdvice(input: PlantingAdviceInput): PlantingAdviceItem[] {
  if (!input || !isMonth(input.month)) return [];
  const guide = input.guide ?? PLANTING_GUIDE;
  const benchmarks = input.benchmarks ?? CROP_BENCHMARKS;
  const risks = Array.from(new Set(input.districtRisks ?? []));
  const past = (Array.isArray(input.pastSeasons) ? input.pastSeasons : []).filter(
    (s): s is PastSeasonInput => !!s && typeof s === 'object' && typeof s.crop === 'string'
  );
  const prices = (Array.isArray(input.prices) ? input.prices : []).filter((p): p is PriceInput => !!p && typeof p === 'object');
  const limit = Math.max(0, Math.floor(input.limit ?? 3));

  const soil = isSoilClass(input.soilType) ? input.soilType : soilClassFromText(input.soilType);
  const soilSource = input.soilSource === 'estimate' ? 'estimate' : 'profile';
  const last = lastSeasonCrop(past, guide, input.today);

  const keys = guide === PLANTING_GUIDE ? PLANTING_GUIDE_KEYS : Object.keys(guide);
  const items: Array<PlantingAdviceItem & { order: number; good: number }> = [];

  keys.forEach((crop, order) => {
    const entry = guide[crop];
    const name = { bn: entry.nameBn, en: entry.nameEn };
    const season = seasonReason(name, entry, input.month);
    if (!season) return;

    const zone = zoneReasons(name, entry, risks);
    if (zone.poor >= 2) return;

    const benchmark = has(benchmarks, crop) ? benchmarks[crop] : undefined;
    const price = prices.find((p) => p && p.crop === crop);

    const scored: Scored[] = [
      season,
      ...zone.reasons,
      soilReason(name, entry, soil, soilSource),
      priceReason(benchmark, price),
      historyReason(crop, past),
      rotationReason(entry, last),
    ].filter((x): x is Scored => x !== null);

    // No cut-off on the score: the spec leaves a crop out only when it is out of
    // season or two district risks hurt it. One poor tolerance must stay, as a warning.
    const score = scored.reduce((sum, s) => sum + s.score, 0);

    items.push({
      crop,
      score,
      name,
      emoji: entry.emoji,
      reasons: scored.map((s) => ({
        ...s.reason,
        text: { bn: bnText(s.reason.text.bn), en: s.reason.text.en },
      })),
      order,
      good: scored.filter((s) => s.reason.tone === 'good').length,
    });
  });

  items.sort((a, b) => b.score - a.score || b.good - a.good || a.order - b.order);
  return items.slice(0, limit).map(({ order: _order, good: _good, ...item }) => item);
}
