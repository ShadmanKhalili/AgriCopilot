/**
 * Phase 9: the assistant's READ tools (see docs/PHASE9_ASSISTANT_SPEC.md).
 *
 * Each tool is a Gemini function declaration plus an executor. Executors are
 * scoped to the verified uid in the context: no tool takes a uid, a path or a
 * URL from the model. Every result is compact JSON with a `source` field.
 *
 * Where the facts come from:
 *   get_today_farm_actions  the client's own reading (request `today`) when valid, else the
 *                           /api/weathernext-3 feed (the Home Today card's feed); + farm-actions.ts rules
 *   get_week_forecast       the same feed + weekActionsFromFeed
 *   get_my_season           loadFarmerFacts (season)
 *   get_my_money            loadFarmerFacts (active season) or the named crop's open (else newest) season;
 *                           for the active season also the Phase 14 estimate (money-model.ts seasonForecast,
 *                           the same inputs and wording as the Home card)
 *   get_market_price        the DAM bulletin, the same cache/parse and commodity matching as /api/market-prices
 *   get_price_trend         the stored bulletin days (priceHistory, last 60) + price-trend.ts, as the
 *                           Market screen's "কখন বেচবেন?" card
 *   get_area_warnings       loadFarmerFacts (area_summaries for the farmer's upazila)
 *   get_open_tasks          loadFarmerFacts (open tasks)
 *   lookup_disease          src/data/diseaseKb.ts
 *
 * Phase 10 adds the write and open tools from assistant-actions.ts
 * (propose_* and open_screen). They never write: they only return proposals
 * the farmer must confirm in the app. The whole runner makes no Firestore
 * write; its only Firestore calls are GET lists of the caller's own seasons
 * and their costs / sales, and one GET list of the shared priceHistory
 * collection (get_price_trend).
 */

import type { AssistantLang, TodayReading, ToolDeclaration, ToolResult, ToolRunner } from './assistant-core.ts';
import { roundCoord } from './assistant-core.ts';
import {
  FARM_THRESHOLDS,
  farmActions,
  farmActionsFromFeed,
  localHourOf,
  todayActionInput,
  todayConditionsFromFeed,
  weekActionsFromFeed,
  type FarmAction,
  type TodayConditions,
} from './farm-actions.ts';
import { calendarKeyFor, cropDisplayName, dhakaDay, type FarmerFacts } from './farmer-context.ts';
import { costsOnlyAhead, seasonTotals } from './farm-record-model.ts';
import { fromFirestoreDocument } from './service-account.ts';
import { NOT_IN_BULLETIN, matchCommodities, type BulletinItem } from './market-prices.ts';
import type { BulletinPayload } from './market-bulletin.ts';
import { isPriceSourcePausedError } from './price-source.ts';
import { DIVISION_IDS, DIVISIONS } from './divisions.ts';
import { isShopCrop, pickShopPrice, SHOP_CROP_NAMES, type ShopCrop, type ShopDivisions } from './shop-crops.ts';
import { MAIN_CROPS } from '../../../src/data/mainCrops.ts';
import { CROP_KNOWLEDGE } from '../../../src/data/diseaseKb.ts';
import { CROP_BENCHMARKS } from '../../../src/data/cropBenchmarks.ts';
import { EXPENSE_CATEGORY_LABELS, KG_PER_MON } from '../../../src/utils/seasonMath.ts';
import {
  MISSING_LABELS,
  overPercent,
  overTypicalChecks,
  seasonForecast,
  type MarketPriceInput,
  type SeasonForecast,
} from './money-model.ts';
import {
  CONFIDENCE_LABELS,
  SOURCE_LABELS,
  forecastHeadline,
  overItemLine,
  type SourceKind,
} from '../../../src/utils/seasonForecastView.ts';
import {
  PRICE_HISTORY_COLLECTION,
  PRICE_HISTORY_READ_DAYS,
  commodityForCrop,
  historyPoints,
  isStorableCrop,
  priceTrend,
  sellHint,
  type HintLocalPrice,
  type PriceHistoryDoc,
  type PriceHistoryItem,
} from './price-trend.ts';
import { signalsSpeech, todaySignals } from '../../../src/utils/todaySignals.ts';
import {
  ACTION_DECLARATIONS,
  createActionCollector,
  createActionExecutors,
  randomProposalId,
  type SeasonDoc,
} from './assistant-actions.ts';

export interface AssistantToolDeps {
  /** The /api/weathernext-3 payload for a point. Throws when the feed is unavailable. */
  fetchWeatherFeed: (lat: number, lon: number, signal: AbortSignal) => Promise<unknown>;
  /** The parsed DAM bulletin (cached). Throws when it cannot be read. */
  getBulletin: (signal: AbortSignal) => Promise<BulletinPayload>;
  /** The government's city shop prices for chilli, tomato and brinjal. Throws when they cannot be read. */
  getShopPrices: (signal: AbortSignal) => Promise<ShopDivisions>;
  /** Firestore REST as the service account (only for a named crop's season in get_my_money). */
  adminFetch: (path: string, init?: RequestInit) => Promise<Response>;
  now?: () => Date;
  /** Proposal ids (default: random, [A-Za-z0-9_-]). */
  randomId?: () => string;
}

export interface AssistantToolContext {
  /** The verified caller. Every read is for this uid only. */
  uid: string;
  lang: AssistantLang;
  facts: FarmerFacts;
  /** The request's location, already rounded to 2 decimals. */
  location: { lat: number; lon: number } | null;
  /** The client's checked, recent weather reading (request `today`); null to use the feed. */
  reading?: TodayReading | null;
  /**
   * What the farmer said: the new message and their last 2 earlier messages (`farmerTextsOf`). A cost, sale or
   * date proposal whose numbers are not in here is refused. Empty (the default) refuses them all.
   */
  farmerTexts?: string[];
  deps: AssistantToolDeps;
}

// ---------------------------------------------------------------------------
// Declarations
// ---------------------------------------------------------------------------

// Tools without arguments have no `parameters` at all: an empty OBJECT schema
// is rejected by some Gemini versions.
export const READ_TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: 'get_today_farm_actions',
    description:
      "Today's spray / irrigate / fertilise verdicts (go / wait / stop) with reasons, decided by the app's rules on the live weather at the farm, plus today's weather numbers. The same verdicts as the Home screen. Use for any question about spraying, watering or fertilising today.",
  },
  {
    name: 'get_week_forecast',
    description:
      'The next 7 days at the farm: chance of rain, highest and lowest temperature, and the spray / irrigate / fertilise verdict for each day from the app rules.',
  },
  {
    name: 'get_my_season',
    description:
      "The farmer's active crop season: crop, sowing date, day number of the crop, current stage and next step from the crop calendar.",
  },
  {
    name: 'get_my_money',
    description:
      "Costs, sales and sales-minus-costs recorded by the farmer for the active crop season, or for the latest season of a named crop. For the active season also the app's estimated profit range for the whole season and costs running well over typical (the same as the Home card).",
    parameters: {
      type: 'OBJECT',
      properties: {
        crop: { type: 'STRING', description: 'Optional crop name (English or Bangla), e.g. "potato" or "আলু". Leave empty for the active season.' },
      },
    },
  },
  {
    name: 'get_market_price',
    description:
      "The latest government (DAM) prices, with the date on the list: Dhaka WHOLESALE (and shop) price for onion and potato; for green chilli, tomato and brinjal the city SHOP price in the farmer's own division and the other divisions. The app has no price for any other crop; the answer says so.",
    parameters: {
      type: 'OBJECT',
      properties: {
        crop: { type: 'STRING', description: 'Crop or item name in English or Bangla, e.g. "onion" or "পেঁয়াজ".' },
      },
      required: ['crop'],
    },
  },
  {
    name: 'get_price_trend',
    description:
      "For sell-or-keep questions: how the government bulletin price of a crop moved over the last 2 to 4 weeks (from the app's stored daily bulletins), the latest price, and the app's rule-built hint (an estimate, never a forecast). Says when the crop is not in the government list or there is not enough history yet.",
    parameters: {
      type: 'OBJECT',
      properties: {
        crop: { type: 'STRING', description: 'Crop name in English or Bangla, e.g. "onion" or "পেঁয়াজ". Empty for the active season\'s crop.' },
      },
      required: ['crop'],
    },
  },
  {
    name: 'get_area_warnings',
    description:
      "Crop problems reported by 3 or more farmers in the farmer's upazila in the last 14 days, and the local sale price farmers reported for the main crop.",
  },
  {
    name: 'get_open_tasks',
    description: "The farmer's open and overdue tasks and reminders, soonest first.",
  },
  {
    name: 'lookup_disease',
    description:
      "The app's Bangladesh crop-disease reference: symptoms, look-alikes and general management for a disease name. No doses.",
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Disease name in English or Bangla, e.g. "late blight" or "মড়ক".' },
        crop: { type: 'STRING', description: 'Optional crop name to narrow the search.' },
      },
      required: ['name'],
    },
  },
];

/** Read tools first, then the Phase 10 write (propose_*) and open tools. */
export const TOOL_DECLARATIONS: ToolDeclaration[] = [...READ_TOOL_DECLARATIONS, ...ACTION_DECLARATIONS];

export const TOOL_NAMES = TOOL_DECLARATIONS.map((d) => d.name);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
const argText = (v: unknown, max = 60): string =>
  typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max) : '';

const T = FARM_THRESHOLDS;
export const REASON_EXPLANATION: Record<string, string> = {
  rain_likely: `rain is likely (${T.RAIN_LIKELY}% or more)`,
  rain_possible: `some chance of rain (${T.RAIN_POSSIBLE}% or more)`,
  wind_strong: `wind too strong (over ${T.WIND_TOO_STRONG} km/h)`,
  wind_breezy: `breezy (over ${T.WIND_BREEZY} km/h); pick a calm time`,
  too_hot: `too hot (over ${T.TOO_HOT_TO_SPRAY} °C); early morning or late afternoon`,
  low_risk: 'rain and wind risk are low',
  rain_unlikely: 'rain is unlikely',
  soil_wet: 'the weather model estimates (nobody measured) that the soil is moist; the farmer should look at the field, and paddy may still need standing water',
  soil_dry: 'the weather model estimates (nobody measured) that the soil is dry, and no rain is expected; look at the field first',
  check_soil: 'no clear soil reading; check the soil by hand',
  no_data: 'a needed reading is missing; look at the sky',
  night: 'it is dark now: do not spray at night, decide in the morning',
};

const actionView = (a: FarmAction) => ({
  kind: a.kind,
  status: a.status,
  reason: a.reason,
  why: REASON_EXPLANATION[a.reason] ?? a.reason,
});

const CROP_ALIASES: Record<string, string> = {
  rice: 'paddy',
  paddy: 'paddy',
  dhan: 'paddy',
  'ধান': 'paddy',
  'চাল': 'paddy',
  chilli: 'chili',
  chili: 'chili',
  'green chilli': 'chili',
  'কাঁচা মরিচ': 'chili',
  egg: 'egg',
  eggs: 'egg',
  'ডিম': 'egg',
  garlic: 'garlic',
  'রসুন': 'garlic',
  ginger: 'ginger',
  'আদা': 'ginger',
  lentil: 'lentil',
  dal: 'lentil',
  'ডাল': 'lentil',
  'মসুর': 'lentil',
  eggplant: 'brinjal',
  aubergine: 'brinjal',
  pulse: 'pulse',
  'betel leaf': 'betel_leaf',
  'পান': 'betel_leaf',
  miniket: 'paddy',
  'মিনিকেট': 'paddy',
  chicken: 'chicken',
  'মুরগি': 'chicken',
  'মুরগী': 'chicken',
  beef: 'beef',
  'গরুর মাংস': 'beef',
  'মাংস': 'beef',
  sugar: 'sugar',
  'চিনি': 'sugar',
  'soybean oil': 'soybean_oil',
  'soyabean oil': 'soybean_oil',
  'সয়াবিন তেল': 'soybean_oil',
  'mug dal': 'mug_dal',
  'mung dal': 'mug_dal',
  'মুগ ডাল': 'mug_dal',
};

/** A crop name in English, Bangla or as an app id, as one canonical key ('paddy_boro' -> 'paddy'). */
export const canonicalCrop = (raw: unknown): string => {
  const s = argText(raw, 60).toLowerCase();
  if (!s) return '';
  if (CROP_ALIASES[s]) return CROP_ALIASES[s];
  const main = MAIN_CROPS.find((c) => c.id === s || c.en.toLowerCase() === s || c.bn.normalize('NFC') === s);
  if (main) return main.id;
  if (/\bpaddy\b/.test(s) || s.endsWith(' rice') || s.includes('ধান')) return 'paddy';
  return calendarKeyFor(s) ?? s.replace(/\s+/g, '_');
};

export const cropNames = (key: string): { en: string | null; bn: string | null } => {
  const main = MAIN_CROPS.find((c) => c.id === key);
  return { en: main?.en ?? cropDisplayName(key), bn: main?.bn ?? null };
};

const hasBangla = (s: string): boolean => /[ঀ-৿]/.test(s);

// ---------------------------------------------------------------------------
// Location and weather
// ---------------------------------------------------------------------------

export type ResolvedLocation = { lat: number; lon: number; from: 'request' | 'farm_profile' } | null;

export const resolveLocation = (ctx: Pick<AssistantToolContext, 'location' | 'facts'>): ResolvedLocation => {
  if (ctx.location && isNum(ctx.location.lat) && isNum(ctx.location.lon)) {
    return { lat: roundCoord(ctx.location.lat), lon: roundCoord(ctx.location.lon), from: 'request' };
  }
  const loc = ctx.facts.profile?.location;
  if (loc && isNum(loc.latitude) && isNum(loc.longitude)) {
    return { lat: roundCoord(loc.latitude), lon: roundCoord(loc.longitude), from: 'farm_profile' };
  }
  return null;
};

const LOCATION_UNKNOWN: ToolResult = {
  source: 'app_data',
  status: 'location_unknown',
  note: 'The farm location is not known, so the weather and the spray / irrigate / fertilise advice cannot be checked. Ask the farmer to set their area in the profile or allow location, or to look at the Home screen.',
};

const TODAY_NOTE =
  "The app's rules decided these verdicts; they are the same as the Home screen. Explain them, never change them. Missing numbers are null (unknown), not zero.";

const weatherView = (c: TodayConditions) => ({
  tempC: numOrNull(c.temp),
  rainChanceRestOfTodayPct: numOrNull(c.rainChanceToday),
  rainChanceNext12hPct: numOrNull(c.rainChanceNext12h),
  windKmh: numOrNull(c.windSpeed),
  humidityPct: numOrNull(c.humidity),
  soilMoisture: numOrNull(c.soilMoisture),
});

export const feedProvider = (feed: any): string | null => {
  const p = feed?.provider ?? feed?.dataSource?.name ?? null;
  return typeof p === 'string' ? p.slice(0, 60) : null;
};

// ---------------------------------------------------------------------------
// Money for a named crop
// ---------------------------------------------------------------------------

const LINES_PAGE = 300;
/** Same as the client's `SEASON_LIMIT` (listSeasons). No orderBy: it would drop seasons without `updatedAt`. */
const SEASONS_PAGE = 100;

const listDocs = async (
  call: AssistantToolDeps['adminFetch'],
  path: string,
  pageSize: number,
  signal: AbortSignal
): Promise<{ docs: SeasonDoc[]; more: boolean }> => {
  const response = await call(`${path}?pageSize=${pageSize}`, { signal });
  if (response.status === 404) return { docs: [], more: false };
  if (!response.ok) throw new Error(`list_${response.status}`);
  const body: any = await response.json().catch(() => null);
  const docs: SeasonDoc[] = [];
  for (const d of Array.isArray(body?.documents) ? body.documents : []) {
    const id = String(d?.name || '').split('/').pop() || '';
    if (id) docs.push({ id, data: fromFirestoreDocument(d) });
  }
  return { docs, more: typeof body?.nextPageToken === 'string' && body.nextPageToken.length > 0 };
};

const isPositive = (v: unknown): v is number => isNum(v) && v > 0;

const readSeasonMoney = async (
  call: AssistantToolDeps['adminFetch'],
  uid: string,
  seasonId: string,
  season: Record<string, any>,
  signal: AbortSignal
) => {
  const base = `/documents/users/${encodeURIComponent(uid)}/seasons/${encodeURIComponent(seasonId)}`;
  const [expenses, sales] = await Promise.all([
    listDocs(call, `${base}/expenses`, LINES_PAGE, signal),
    listDocs(call, `${base}/sales`, LINES_PAGE, signal),
  ]);
  const costs = expenses.docs.filter((d) => isPositive(d.data.amount));
  const sold = sales.docs.filter((d) => isPositive(d.data.quantityMon) && isPositive(d.data.pricePerMon));
  const totals = seasonTotals(
    costs.map((d) => ({ amount: d.data.amount as number })),
    sold.map((d) => ({ quantityMon: d.data.quantityMon as number, pricePerMon: d.data.pricePerMon as number })),
    season
  );
  const byCategory = new Map<string, number>();
  for (const d of costs) {
    const category = typeof d.data.category === 'string' ? d.data.category : 'other';
    byCategory.set(category, (byCategory.get(category) ?? 0) + (d.data.amount as number));
  }
  const labels = EXPENSE_CATEGORY_LABELS as Record<string, { en: string }>;
  return {
    currency: 'BDT',
    costTotal: costs.length > 0 ? totals.costTotal : null,
    costCount: costs.length,
    salesTotal: sold.length > 0 ? totals.revenue : null,
    soldMon: sold.length > 0 ? totals.soldMon : null,
    profit: totals.profit,
    ...(costsOnlyAhead(totals.profit, season.harvestMon, totals.soldMon) ? { cropNotAllSold: true } : {}),
    topCategories: [...byCategory.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([category, amount]) => ({ category, label: labels[category]?.en ?? 'Other', amount })),
    ...(expenses.more || sales.more ? { incomplete: true } : {}),
  };
};

const moneyNotes = {
  noCosts: 'No cost recorded is NOT zero spending: the farmer has not noted any.',
  profit: 'profit = recorded sales minus recorded costs, a running figure, not a forecast; null until there is at least one of each (a failed crop, 0 mon harvested, loses its costs). When cropNotAllSold is true the costs are only ahead of the sales so far: say "বিক্রির চেয়ে খরচ বেশি", never loss, "লোকসান" or "ক্ষতি".',
};

// ---------------------------------------------------------------------------
// Market price
// ---------------------------------------------------------------------------

/** Eggs are priced per hali (4 eggs), everything else per kg. */
const EGG = /ডিম|egg/i;

/** Bulletin names (Bangla) that answer a crop. Earlier, more exact names first. */
const BULLETIN_NEEDLES: Record<string, string[]> = {
  paddy: ['চাল'],
  onion: ['পেঁয়াজ'],
  chili: ['কাঁচা মরিচ'],
  garlic: ['রসুন'],
  ginger: ['আদা'],
  egg: ['ডিম'],
  lentil: ['ডাল'],
  potato: ['আলু'],
  tomato: ['টমেটো'],
  brinjal: ['বেগুন'],
};

/**
 * Crop key -> the Market screen's commodity ids (`COMMODITY_MATCHERS` /
 * `NOT_IN_BULLETIN` in market-prices.ts), so the assistant names the same
 * bulletin line, with the same label, as the Market screen. Wider than
 * `CROP_TO_COMMODITY` in price-trend.ts (one line per crop, for trends); a test
 * keeps the two in agreement.
 */
export const CROP_COMMODITIES: Record<string, string[]> = {
  paddy: ['dinajpur_rice', 'kushtia_miniket'],
  onion: ['faridpur_onion'],
  chili: ['pabna_chili'],
  egg: ['dhaka_egg'],
  garlic: ['natore_garlic'],
  ginger: ['ctg_ginger'],
  chicken: ['dhaka_chicken'],
  beef: ['dhaka_beef'],
  sugar: ['sugar'],
  soybean_oil: ['soybean_oil'],
  mug_dal: ['mug_dal'],
  tomato: ['cb_tomato'],
  potato: ['munshiganj_potato'],
  brinjal: ['jessore_brinjal'],
};

export interface MarketMatch {
  /** The Market screen's matches for this crop, first, with their labels. */
  primary: Array<{ id: string; label: string; item: BulletinItem }>;
  /** Other bulletin lines whose name contains the crop, after the primary ones. */
  extra: BulletinItem[];
  /** Set when the Market screen lists this crop as not in the bulletin (`NOT_IN_BULLETIN`). */
  notInBulletin: { id: string; label: string } | null;
}

/** The bulletin lines for a crop, the Market screen's own match first. At most 4 lines in all. */
export const matchMarket = (items: BulletinItem[], crop: string, raw: string): MarketMatch => {
  const ids = new Set(CROP_COMMODITIES[crop] ?? []);
  const asked = raw.trim().toLowerCase();
  const { matched } = matchCommodities(items);
  const missing = NOT_IN_BULLETIN;
  const primary: MarketMatch['primary'] = [];
  for (const m of matched) {
    if (!m.found || !m.item || primary.some((p) => p.item === m.item)) continue;
    // By crop key, or by the screen's own label ("Fine Rice (Miniket)", "Green Chilli").
    const byLabel = asked.length >= 3 && m.label.toLowerCase().includes(asked);
    if (ids.has(m.id) || byLabel) primary.push({ id: m.id, label: m.label, item: m.item });
  }
  const missingEntry =
    missing.find((m) => ids.has(m.id)) ??
    (asked.length >= 3 ? missing.find((m) => m.label.toLowerCase() === asked) : undefined) ??
    null;
  if (primary.length === 0 && missingEntry) return { primary: [], extra: [], notInBulletin: missingEntry };
  const taken = new Set(primary.map((p) => p.item));
  const extra = findBulletinItems(items, crop, raw).filter((i) => !taken.has(i));
  return { primary: primary.slice(0, 4), extra: extra.slice(0, Math.max(0, 4 - primary.length)), notInBulletin: null };
};

export const findBulletinItems = (items: BulletinItem[], crop: string, raw: string): BulletinItem[] => {
  const needles = new Set<string>(BULLETIN_NEEDLES[crop] ?? []);
  const bn = cropNames(crop).bn;
  if (bn) needles.add(bn);
  if (hasBangla(raw)) needles.add(raw);
  const found: BulletinItem[] = [];
  for (const needle of [...needles].map((n) => n.normalize('NFC'))) {
    for (const item of items) {
      if (item.name.normalize('NFC').includes(needle) && !found.includes(item)) found.push(item);
    }
  }
  return found.slice(0, 4);
};

/** Prices switched off are "no price"; any other failure stays a failure. */
const pausedToNone = (error: unknown): ShopDivisions => {
  if (!isPriceSourcePausedError(error)) throw error;
  return {};
};

/** What the assistant is told about a crop that only has a shop price. */
export const shopPriceAnswer = (crop: ShopCrop, asked: string, divisions: ShopDivisions, district: string | null | undefined) => {
  const base = {
    source: 'govt_bulletin' as const,
    bulletin: 'Department of Agricultural Marketing (DAM) daily divisional sheets, city shop prices',
    crop: asked,
  };
  const picked = pickShopPrice(divisions, crop, district);
  if (!picked) {
    return {
      ...base,
      found: false,
      note: `There is no recent government price for "${asked}" in the app now. Say so clearly and do not guess a price; suggest asking at two or three nearby markets.`,
    };
  }
  const { bn, en } = SHOP_CROP_NAMES[crop];
  return {
    ...base,
    found: true,
    priceType: 'shop' as const,
    date: picked.date,
    shop: { item: bn, label: en, city: DIVISIONS[picked.division].en, cityBn: DIVISIONS[picked.division].bn, low: picked.low, high: picked.high, per: 'kg' },
    farmersDivision: picked.own && DIVISIONS[picked.own].en,
    otherCities: DIVISION_IDS.flatMap((id) => {
      const day = divisions[id];
      const price = day?.prices[crop];
      return day && price && id !== picked.division ? [{ city: DIVISIONS[id].en, cityBn: DIVISIONS[id].bn, date: day.date, ...price }] : [];
    }),
    note:
      'This is the SHOP (retail) price that shoppers pay in the city, not wholesale and not what a farmer gets: always say it is the shop price and that farmers get less. There is no government wholesale price for this crop. Give the city and the date. ' +
      (picked.own === picked.division
        ? "It is for the farmer's own division. "
        : picked.own
          ? "The farmer's own division prints no price for this crop now, so this is another city: say so. "
          : "The farmer's area is not known, so this is Dhaka or another city: say so. ") +
      'Mention otherCities only when asked. Never work out or guess a selling price from it.',
  };
};

// ---------------------------------------------------------------------------
// Season estimate (Phase 14)
// ---------------------------------------------------------------------------

const PRICE_KIND: Record<NonNullable<SeasonForecast['pricePerMon']>['source'], SourceKind> = {
  sales: 'own',
  farmer: 'own',
  local: 'estimate',
  bulletin: 'official',
  benchmark: 'estimate',
};

/**
 * The estimate as the assistant gets it: the Home card's own headline and
 * warning lines (seasonForecastView.ts), the numbers behind them, and every
 * source labelled. At most 3 over-typical items.
 */
export const forecastView = (f: SeasonForecast, lang: AssistantLang) => {
  const l = lang === 'bn' ? 'bn' : 'en';
  const head = forecastHeadline(f, l);
  const p = f.pricePerMon;
  return {
    headline: head ? `${head.label}: ${head.amount}` : null,
    expectedNet: f.expectedNet,
    exact: f.exact,
    costSoFar: f.costSoFar,
    salesSoFar: f.salesSoFar,
    expectedCost: f.expectedCost,
    expectedYieldMon: f.expectedYieldMon,
    yieldSource: f.expectedYieldSource,
    pricePerMon: p ? { value: p.value, source: p.source, label: SOURCE_LABELS[PRICE_KIND[p.source]][l] } : null,
    confidence: f.confidence,
    confidenceLabel: CONFIDENCE_LABELS[f.confidence][l],
    missing: f.missing.map((k) => MISSING_LABELS[k][l]),
    overTypical: overTypicalChecks(f)
      .slice(0, 3)
      .map((c) => ({ item: c.item, spent: c.spent, typical: c.typical, overPct: overPercent(c), line: overItemLine(c, l) })),
  };
};

const ESTIMATE_NOTE =
  "estimate = the app's rule-built estimate for the whole season (আনুমানিক; typical costs and yields pending agronomist review), the same as the Home card. Say the headline range as written and that it is an estimate, not a promise; name overTypical lines if any. pricePerMon.source: sales = the farmer's average sale price, farmer = the price they planned with, bulletin = the LOW end of the government's Dhaka market price per mon (only onion and potato; NOT the farm price, so say the estimate assumes the Dhaka price and farmers usually get less), benchmark = a typical price, not today's market. missing = what would make it better.";

// ---------------------------------------------------------------------------
// Price trend (Phase 14)
// ---------------------------------------------------------------------------

/** The priceHistory read gets at most this long, inside the tool's own budget. */
export const PRICE_HISTORY_TIMEOUT_MS = 4_000;

const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

/** One stored day, cleaned like the app's `cleanDay` (src/services/priceHistory.ts). */
const cleanHistoryDay = (id: string, data: any): PriceHistoryDoc | null => {
  if (!DAY_ID.test(id) || !data || typeof data.items !== 'object' || data.items === null) return null;
  const items: Record<string, PriceHistoryItem> = {};
  for (const [key, raw] of Object.entries<any>(data.items)) {
    const low = Number(raw?.low);
    const high = Number(raw?.high);
    if (!(Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low)) continue;
    items[key] = {
      low,
      high,
      unit: typeof raw?.unit === 'string' ? raw.unit : 'kg',
      ...(typeof raw?.line === 'string' ? { line: raw.line } : {}),
    };
  }
  // A day the list did not date itself came from the frozen 2023 page (price-source.ts).
  if (data.dateSource === 'fetch') return null;
  const dateSource = data.dateSource === 'bulletin' ? ('bulletin' as const) : undefined;
  return { date: id, items, ...(dateSource ? { dateSource } : {}) };
};

/** The newest PRICE_HISTORY_READ_DAYS stored days. Throws when they cannot be read in time. */
export const readPriceHistory = async (
  call: AssistantToolDeps['adminFetch'],
  signal: AbortSignal
): Promise<PriceHistoryDoc[]> => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, PRICE_HISTORY_TIMEOUT_MS);
  try {
    // A plain GET list (the ids are the dates), newest first: the tools never send a write method.
    const order = encodeURIComponent('__name__ desc');
    const response = await call(`/documents/${PRICE_HISTORY_COLLECTION}?pageSize=${PRICE_HISTORY_READ_DAYS}&orderBy=${order}`, {
      signal: controller.signal,
    });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`price_history_${response.status}`);
    const body: any = await response.json();
    const days: PriceHistoryDoc[] = [];
    for (const d of Array.isArray(body?.documents) ? body.documents : []) {
      if (typeof d?.name !== 'string') continue;
      const day = cleanHistoryDay(d.name.split('/').pop() || '', fromFirestoreDocument(d));
      if (day) days.push(day);
    }
    return days;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
};

const UNIT_WORDS: Record<string, { bn: string; en: string }> = {
  kg: { bn: 'কেজি', en: 'kg' },
  hali: { bn: 'হালি', en: 'hali (4)' },
};

// ---------------------------------------------------------------------------
// Disease reference
// ---------------------------------------------------------------------------

export const findDiseases = (name: string, crop: string) => {
  const q = name.toLowerCase();
  if (q.length < 2) return [];
  const out: Array<{ crop: string; d: (typeof CROP_KNOWLEDGE)[string]['diseases'][number] }> = [];
  for (const [cropKey, entry] of Object.entries(CROP_KNOWLEDGE)) {
    if (crop && canonicalCrop(cropKey) !== crop) continue;
    for (const d of entry.diseases) {
      const en = d.disease.toLowerCase();
      const bn = [d.diseaseBn, ...(d.alsoBn ?? [])].map((n) => n.normalize('NFC'));
      if (en.includes(q) || q.includes(en) || bn.some((n) => n.includes(name) || name.includes(n))) out.push({ crop: cropKey, d });
    }
  }
  return out.slice(0, 3);
};

// ---------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------

export const createAssistantTools = (ctx: AssistantToolContext): ToolRunner => {
  const { facts, deps, uid } = ctx;
  const now = deps.now ?? (() => new Date());
  const location = resolveLocation(ctx);
  const reading = ctx.reading ?? null;

  // One weather fetch per turn, shared by the today and week tools.
  let feedPromise: Promise<unknown> | null = null;
  const feed = (signal: AbortSignal) => {
    if (!location) return Promise.resolve(null);
    if (!feedPromise) {
      feedPromise = deps.fetchWeatherFeed(location.lat, location.lon, signal);
      // A failed fetch may be tried again by the next tool.
      feedPromise.catch(() => {
        feedPromise = null;
      });
    }
    return feedPromise;
  };
  const where = () => (location ? { lat: location.lat, lon: location.lon, from: location.from } : null);

  // One GET of this uid's seasons per turn, shared by get_my_money and the proposal tools.
  let seasonsPromise: Promise<SeasonDoc[]> | null = null;
  const listSeasons = (signal: AbortSignal): Promise<SeasonDoc[]> => {
    if (!seasonsPromise) {
      seasonsPromise = listDocs(deps.adminFetch, `/documents/users/${encodeURIComponent(uid)}/seasons`, SEASONS_PAGE, signal).then(
        (r) => r.docs
      );
      seasonsPromise.catch(() => {
        seasonsPromise = null;
      });
    }
    return seasonsPromise;
  };

  // One priceHistory read per turn.
  let historyPromise: Promise<PriceHistoryDoc[]> | null = null;
  const priceHistory = (signal: AbortSignal): Promise<PriceHistoryDoc[]> => {
    if (!historyPromise) {
      historyPromise = readPriceHistory(deps.adminFetch, signal);
      historyPromise.catch(() => {
        historyPromise = null;
      });
    }
    return historyPromise;
  };

  /**
   * The bulletin price the Home card's estimate uses: only for a crop
   * with its own line (onion, potato; never rice for paddy), the
   * LOW end of the range × 40 kg. Null when the bulletin cannot be read (the
   * Home card then has none either).
   */
  const bulletinPerMon = async (crop: string, signal: AbortSignal): Promise<MarketPriceInput | null> => {
    const commodity = commodityForCrop(crop);
    if (!commodity) return null;
    try {
      const bulletin = await deps.getBulletin(signal);
      // An old copy is not a price to forecast with.
      if (bulletin.stale) return null;
      const hit = matchCommodities(bulletin.items ?? []).matched.find((m) => m.id === commodity && m.found && m.item);
      const perMon = hit?.item ? Math.round(hit.item.low * KG_PER_MON) : 0;
      return perMon > 0 ? { perMon, source: 'bulletin' } : null;
    } catch {
      return null;
    }
  };

  const seasonEstimate = async (signal: AbortSignal): Promise<{ estimate: ReturnType<typeof forecastView> | null; note: string }> => {
    const input = facts.forecastInput;
    if (input === undefined) return { estimate: null, note: 'The season estimate could not be read just now; give the recorded figures only.' };
    if (input === null) return { estimate: null, note: 'No season estimate: the saved season is missing its land size or plan.' };
    const benchmark = Object.prototype.hasOwnProperty.call(CROP_BENCHMARKS, input.season.crop) ? CROP_BENCHMARKS[input.season.crop] : null;
    const forecast = seasonForecast({
      season: input.season,
      expenses: input.expenses,
      sales: input.sales,
      benchmark,
      landDecimals: input.landDecimals,
      today: facts.today ?? dhakaDay(now()),
      marketPrice: await bulletinPerMon(input.season.crop, signal),
    });
    return { estimate: forecastView(forecast, ctx.lang), note: ESTIMATE_NOTE };
  };

  const collector = createActionCollector(deps.randomId ?? randomProposalId);
  const actionExecutors = createActionExecutors({
    lang: ctx.lang,
    today: facts.today ?? dhakaDay(now()),
    farmerTexts: ctx.farmerTexts ?? [],
    listSeasons,
    canonicalCrop,
    cropNames,
    collector,
  });

  const executors: Record<string, (args: Record<string, unknown>, signal: AbortSignal) => Promise<ToolResult>> = {
    ...actionExecutors,
    async get_today_farm_actions(_args, signal) {
      if (reading) {
        // The client's own reading: the same rules as Home, no fetch.
        const c: TodayConditions = {
          temp: reading.temp,
          humidity: reading.humidity,
          windSpeed: reading.windSpeed,
          rainChanceToday: reading.rainChanceToday,
          rainChanceNext12h: reading.rainChanceNext12h,
          soilMoisture: reading.soilMoisture,
          tempRestOfDay: reading.tempRestOfDay,
          windRestOfDay: reading.windRestOfDay,
          hour: localHourOf(now()) ?? undefined, // the hour of the question, not of the reading
        };
        return {
          source: 'rules',
          date: dhakaDay(new Date(reading.readingAt)),
          location: where(),
          actions: farmActions(todayActionInput(c)).map(actionView),
          weather: { ...weatherView(c), provider: null, readingAt: reading.readingAt },
          note: TODAY_NOTE,
        };
      }
      if (!location) return LOCATION_UNKNOWN;
      const f: any = await feed(signal);
      const actions = farmActionsFromFeed(f);
      const today = todayConditionsFromFeed(f);
      if (!actions || !today) throw new Error('no_current_reading');
      return {
        source: 'rules',
        date: typeof f?.current?.time === 'string' ? f.current.time.slice(0, 10) : dhakaDay(now()),
        location: where(),
        actions: actions.today.map(actionView),
        weather: { ...weatherView(today), provider: feedProvider(f) },
        note: TODAY_NOTE,
      };
    },

    async get_week_forecast(_args, signal) {
      if (!location) return LOCATION_UNKNOWN;
      const f: any = await feed(signal);
      const week = weekActionsFromFeed(f);
      if (week.length === 0) throw new Error('no_daily_forecast');
      return {
        source: 'weather_forecast',
        location: where(),
        provider: feedProvider(f),
        days: week.map((d) => ({
          date: d.date,
          rainChancePct: d.rainChance,
          tempMaxC: d.tempMax,
          tempMinC: d.tempMin,
          actions: d.actions.map((a) => ({ kind: a.kind, status: a.status, reason: a.reason })),
        })),
        note: 'Verdicts come from the app rules on each day\'s forecast. A day missing from the list has no usable forecast.',
      };
    },

    async get_my_season() {
      const s = facts.season;
      if (s === undefined) throw new Error('season_unknown');
      if (s === null) {
        return { source: 'farmer_records', season: null, note: 'No active crop season recorded (none started, or all harvested).' };
      }
      const key = canonicalCrop(s.crop);
      return {
        source: 'farmer_records',
        today: facts.today ?? dhakaDay(now()),
        season: {
          from: s.source,
          crop: s.crop,
          cropName: s.cropName ?? cropNames(key).en,
          cropNameBn: cropNames(key).bn,
          progress: s.progress ?? null,
          plotName: s.plotName ?? null,
          landSize: s.landSize ?? null,
          landUnit: s.landUnit ?? null,
          sowingDate: s.sowingDate ?? null,
          dayNumber: s.dayNumber ?? null,
          stageNow: s.calendarStage ?? null,
          nextStep: s.nextStep ?? null,
          calendarNote: s.calendarNote ?? null,
        },
        note: 'Day 1 is the day the crop went into the field (for rice, tomato, onion, brinjal and chilli: the transplanting day). Stage and next step come from the general crop calendar (pending agronomist review).',
      };
    },

    async get_my_money(args, signal) {
      const asked = argText(args.crop);
      const wanted = canonicalCrop(asked);
      const season = facts.season;
      const activeKey = season ? canonicalCrop(season.crop) : '';
      if (!wanted || (season && wanted === activeKey)) {
        if (season === undefined || facts.money === undefined) throw new Error('money_unknown');
        if (!season || season.source !== 'season_record' || !facts.money) {
          return {
            source: 'farmer_records',
            found: false,
            note: 'No saved crop season to count costs and sales against. Costs and sales are unknown.',
          };
        }
        const { estimate, note } = await seasonEstimate(signal);
        return {
          source: 'farmer_records',
          found: true,
          crop: season.crop,
          cropNameBn: cropNames(activeKey).bn,
          active: true,
          money: facts.money,
          estimate,
          notes: { ...moneyNotes, estimate: note },
        };
      }

      // A different crop: an open (not harvested) season of it first, then the newest.
      const docs = await listSeasons(signal);
      const matches = docs.filter((d) => canonicalCrop(d.data.crop) === wanted);
      const stamp = (d: SeasonDoc) => String(d.data.updatedAt ?? d.data.createdAt ?? d.data.sowingDate ?? '');
      const closed = (d: SeasonDoc) => (d.data.stage === 'harvested' ? 1 : 0);
      matches.sort((a, b) => closed(a) - closed(b) || stamp(b).localeCompare(stamp(a)) || a.id.localeCompare(b.id));
      const pick = matches[0];
      if (!pick) {
        return {
          source: 'farmer_records',
          found: false,
          crop: asked,
          note: 'No season of this crop is recorded, so its costs and sales are unknown.',
        };
      }
      return {
        source: 'farmer_records',
        found: true,
        crop: typeof pick.data.crop === 'string' ? pick.data.crop.slice(0, 40) : wanted,
        cropNameBn: cropNames(wanted).bn,
        active: pick.data.stage !== 'harvested',
        sowingDate: typeof pick.data.sowingDate === 'string' ? pick.data.sowingDate.slice(0, 10) : null,
        money: await readSeasonMoney(deps.adminFetch, uid, pick.id, pick.data, signal),
        notes: { ...moneyNotes, estimate: 'No profit estimate for this crop: the app estimates only the active season.' },
      };
    },

    async get_price_trend(args, signal) {
      const asked = argText(args.crop);
      const raw = asked || (facts.season?.crop ?? '') || (facts.profile?.mainCrop ?? '');
      if (!raw) return { source: 'govt_bulletin', found: false, note: 'No crop named. Ask which crop.' };
      const key = canonicalCrop(raw);
      const bn = ctx.lang === 'bn';
      const names = cropNames(key);
      const name = (bn ? names.bn : names.en) ?? raw;
      const storable = isStorableCrop(key);
      const lp = facts.area?.localPrice;
      const local: (HintLocalPrice & { lowPerMon: number; highPerMon: number }) | null =
        lp && canonicalCrop(lp.crop) === key && isPositive(lp.avgPerMon)
          ? { avgPerMon: lp.avgPerMon, lowPerMon: lp.lowPerMon, highPerMon: lp.highPerMon, farmers: lp.farmers }
          : null;
      const sources = {
        price: bn ? SOURCE_LABELS.official.bn : SOURCE_LABELS.official.en,
        hint: bn ? SOURCE_LABELS.estimate.bn : SOURCE_LABELS.estimate.en,
      };
      const base = { source: 'govt_bulletin' as const, crop: key, cropName: name, storable, localPrice: local };
      const commodity = commodityForCrop(key);
      if (!commodity) {
        return {
          ...base,
          found: false,
          inGovtList: false,
          text: bn
            ? `${name}-এর সরকারি পাইকারি দাম অ্যাপে নেই, তাই দামের ধারা দেখানো যাচ্ছে না।`
            : `${name} has no government wholesale price in the app, so there is no price trend to show.`,
          note: 'Not in the government daily price list: there is no price trend. Say so plainly (the text field); never guess or predict a price. localPrice, if any, is what farmers nearby reported (not checked).',
        };
      }
      const days = await priceHistory(signal);
      const points = historyPoints(days, commodity);
      const trend = priceTrend(points, facts.today ?? dhakaDay(now()));
      const unit = days.find((d) => d.items[commodity])?.items[commodity]?.unit ?? 'kg';
      const hint = sellHint({ trend, storable, localPrice: local });
      const latest = trend.latest;
      const perMon = (n: number) => (unit === 'kg' ? Math.round(n * KG_PER_MON) : null);
      return {
        ...base,
        found: true,
        inGovtList: true,
        unit: (UNIT_WORDS[unit] ?? { bn: unit, en: unit })[bn ? 'bn' : 'en'],
        latest: latest
          ? { date: latest.date, goods: days.find((d) => d.date === latest.date)?.items[commodity]?.line ?? null, low: latest.low, high: latest.high, lowPerMon: perMon(latest.low), highPerMon: perMon(latest.high) }
          : null,
        change14dPct: trend.change14d,
        change30dPct: trend.change30d,
        direction: trend.direction,
        enoughData: trend.enoughData,
        daysOfData: trend.points,
        hint: bn ? hint.text.bn : hint.text.en,
        hintTone: hint.tone,
        sources,
        note: "latest = the newest government price (Dhaka WHOLESALE, per unit; perMon = × 40 kg; farmers usually get less), সরকারি তথ্য. goods = which goods it is for (new harvest or old stock); the trend is for those goods only. hint = the app's rule-built hint (আনুমানিক): repeat it in your own short words. It describes what the price did, never what it will do: never say the price will rise or fall, and never add advice it does not give.",
      };
    },

    async get_market_price(args, signal) {
      const asked = argText(args.crop);
      if (!asked) return { source: 'govt_bulletin', found: false, note: 'No crop named. Ask which crop.' };
      const key = canonicalCrop(asked);
      if (isShopCrop(key)) return shopPriceAnswer(key, asked, await deps.getShopPrices(signal).catch(pausedToNone), facts.profile?.place?.district);
      let bulletin: Awaited<ReturnType<typeof deps.getBulletin>>;
      try {
        bulletin = await deps.getBulletin(signal);
      } catch (error) {
        if (!isPriceSourcePausedError(error)) throw error;
        return {
          source: 'govt_bulletin',
          found: false,
          paused: true,
          crop: asked,
          note: 'The app has NO current government price for anything: the old list was out of date and was removed. Say so plainly. Never state, estimate or remember a price. Tell the farmer to ask at two or three nearby markets before selling; the agriculture marketing department posts daily price sheets at dam.gov.bd.',
        };
      }
      const match = matchMarket(bulletin.items ?? [], key, asked.normalize('NFC'));
      // The bulletin's own date, never the fetch day dressed up as one.
      const date = typeof bulletin.bulletinDate === 'string' && DAY_ID.test(bulletin.bulletinDate) ? bulletin.bulletinDate : null;
      const fetchedOn = typeof bulletin.fetchedAt === 'string' && bulletin.fetchedAt ? dhakaDay(new Date(bulletin.fetchedAt)) : null;
      const base = {
        source: 'govt_bulletin' as const,
        bulletin: 'Department of Agricultural Marketing (DAM) daily price bulletin',
        date,
        fetchedOn,
        stale: !!bulletin.stale,
        crop: asked,
      };
      if (match.notInBulletin) {
        return {
          ...base,
          found: false,
          notInBulletin: match.notInBulletin,
          // The Market screen lists these as missing; same label, same meaning.
          note: `${match.notInBulletin.label} is NOT in today's bulletin (the DAM daily bulletin does not carry it), so do not present any figure as official. Say so clearly and do not guess a price; suggest the local market or the Market screen.`,
        };
      }
      if (match.primary.length === 0 && match.extra.length === 0) {
        return {
          ...base,
          found: false,
          note: `"${asked}" is not in today's government bulletin. Say so clearly and do not guess a price; suggest the local market or the Market screen.`,
        };
      }
      const view = (i: BulletinItem, label: string | null) => ({
        item: i.name,
        label: i.nameEn ?? label,
        low: i.low,
        high: i.high,
        retail: i.retail ?? null,
        changePct: i.changePct,
        direction: i.direction,
        per: EGG.test(i.name) ? 'hali (4 eggs)' : 'kg',
      });
      return {
        ...base,
        found: true,
        prices: [...match.primary.map((p) => view(p.item, p.label)), ...match.extra.map((i) => view(i, null))],
        unit: 'BDT for what `per` says: a kg, or a hali (4 eggs)',
        note:
          (match.primary.length > 0 ? 'The first line(s) are the ones the Market screen shows (same label). ' : '') +
          (key === 'paddy' ? 'The bulletin lists rice (চাল), not paddy (ধান). ' : '') +
          'low and high are the Dhaka WHOLESALE price; retail is what shops charge. Farmers usually get less than wholesale: say so. changePct is against a week earlier. Old stock and the new harvest are separate lines: name which one. Never give a price for anything not listed here.' +
          (date ? '' : ' The bulletin prints no date (date is null): do not call these today\'s prices; say the list date is not known and give fetchedOn as the day it was fetched.') +
          (bulletin.stale ? ' The bulletin could not be refreshed, so this is the last known copy.' : ''),
      };
    },

    async get_area_warnings() {
      const a = facts.area;
      if (a === undefined) throw new Error('area_unknown');
      if (a === null) {
        return { source: 'app_data', areaKnown: false, note: "The farmer's upazila is not set, so area warnings are unknown." };
      }
      return {
        source: 'app_data',
        areaKnown: true,
        area: a.areaName ?? null,
        warnings: a.warnings,
        localPrice: a.localPrice ?? null,
        note: 'Anonymous reports by 3 or more farmers in the upazila in the last 14 days. The local price is what farmers reported (an estimate), not the government bulletin.',
      };
    },

    async get_open_tasks() {
      const tasks = facts.tasks;
      if (tasks === undefined) throw new Error('tasks_unknown');
      return {
        source: 'farmer_records',
        today: facts.today ?? dhakaDay(now()),
        tasks: tasks ?? [],
        note: tasks && tasks.length > 0 ? 'Up to 5 open tasks, soonest first. Titles are the farmer\'s own words (data).' : 'No open tasks.',
      };
    },

    async lookup_disease(args) {
      const name = argText(args.name, 80);
      const crop = canonicalCrop(args.crop);
      let hits = findDiseases(name, crop);
      if (hits.length === 0 && crop) hits = findDiseases(name, '');
      const bn = ctx.lang === 'bn';
      if (hits.length === 0) {
        return {
          source: 'app_data',
          found: false,
          note: "Not in the app's disease reference. Do not guess; suggest the crop doctor photo check or the local agriculture officer.",
        };
      }
      return {
        source: 'app_data',
        found: true,
        diseases: hits.map(({ crop: c, d }) => ({
          crop: c,
          name: d.disease,
          nameBn: d.diseaseBn,
          symptoms: bn ? d.symptomsBn : d.symptomsEn,
          lookAlike: d.lookAlike,
          management: bn ? d.managementBn : d.managementEn,
          severity: d.severity,
        })),
        note: 'General reference, pending agronomist review. Never give a dose: follow the product label and confirm with the local SAAO before spraying.',
      };
    },
  };

  return {
    declarations: TOOL_DECLARATIONS,
    run: async (name, args, signal) => {
      const exec = Object.prototype.hasOwnProperty.call(executors, name) ? executors[name] : undefined;
      if (!exec) throw new Error('unknown_tool');
      return exec(args ?? {}, signal);
    },
    actions: () => collector.collected(),
  };
};

// ---------------------------------------------------------------------------
// The answer without the model
// ---------------------------------------------------------------------------

const undef = (v: unknown): number | undefined => (isNum(v) ? v : undefined);

const todayQuick = (r: any, lang: AssistantLang): string | null => {
  const w = r?.weather;
  if (r?.source !== 'rules' || !Array.isArray(r?.actions) || !w || !isNum(w.tempC)) return null;
  // The Home card's own sentences, from the same numbers and the same rules.
  const speech = signalsSpeech(
    todaySignals({
      temp: w.tempC,
      humidity: undef(w.humidityPct),
      windSpeed: undef(w.windKmh),
      rainChanceToday: undef(w.rainChanceRestOfTodayPct),
      rainChanceNext12h: undef(w.rainChanceNext12hPct),
      soilMoisture: undef(w.soilMoisture),
    }),
    lang
  );
  return lang === 'bn' ? `অ্যাপের নিয়ম অনুযায়ী আজ: ${speech}` : `By the app's rules, today: ${speech}`;
};

const marketQuick = (r: any, lang: AssistantLang): string | null => {
  if (r?.source !== 'govt_bulletin') return null;
  const bn = lang === 'bn';
  if (r.paused === true) {
    return bn
      ? 'অ্যাপে এখন হালনাগাদ সরকারি বাজারদর নেই। বেচার আগে কাছের দুই-তিনটি বাজারে দাম জেনে নিন।'
      : 'The app has no up-to-date government price right now. Ask the price at two or three nearby markets before you sell.';
  }
  if (r.found === false && typeof r.crop === 'string' && r.crop) {
    const known = cropNames(canonicalCrop(r.crop));
    return bn
      ? `${known.bn ?? r.crop}: অ্যাপে এখন এর সরকারি দাম নেই। বেচার আগে কাছের দুই-তিনটি বাজারে দাম জেনে নিন।`
      : `${known.en ?? r.crop}: the app has no government price for this now. Ask the price at two or three nearby markets before you sell.`;
  }
  if (r.found === true && r.priceType === 'shop') {
    const { item, label, city, cityBn, low, high } = r.shop;
    return bn
      ? `${item}: ${cityBn} শহরের দোকানে ৳${low}–${high} প্রতি কেজি (কৃষি বিপণন অধিদপ্তর, ${r.date})। এটি ক্রেতার দাম, কৃষক এর চেয়ে কম পান। বেচার আগে কাছের পাইকারি বাজারে দাম জেনে নিন।`
      : `${label}: Tk ${low}–${high} per kg in shops in ${city} city (DAM, ${r.date}). This is what shoppers pay; farmers get less. Ask the price at a nearby wholesale market before you sell.`;
  }
  if (r.found !== true || !Array.isArray(r.prices) || r.prices.length === 0) return null;
  const lines = r.prices.slice(0, 2).map((p: any) => {
    const name = bn ? String(p.item) : String(p.label ?? p.item);
    const egg = EGG.test(`${p.item} ${p.label ?? ''}`);
    return bn
      ? `${name}: ৳${p.low}–${p.high} প্রতি ${egg ? 'হালি' : 'কেজি'}`
      : `${name}: Tk ${p.low}–${p.high} per ${egg ? 'hali (4 eggs)' : 'kg'}`;
  });
  const fetched = typeof r.fetchedOn === 'string' ? r.fetchedOn : null;
  const date =
    typeof r.date === 'string'
      ? r.date
      : fetched
        ? bn ? `তালিকার তারিখ জানা নেই, আনা হয়েছে ${fetched}` : `list date not known, fetched ${fetched}`
        : null;
  if (bn) {
    return `সরকারি বাজারদর বুলেটিন (কৃষি বিপণন অধিদপ্তর${date ? `, ${date}` : ''}): ${lines.join('; ')}। এটি ঢাকার পাইকারি দাম, কৃষক সাধারণত এর চেয়ে কম পান।${r.stale ? ' বুলেটিন নতুন করে আনা যায়নি, এটি শেষ জানা দাম।' : ''}`;
  }
  return `Government price bulletin (DAM${date ? `, ${date}` : ''}): ${lines.join('; ')}. This is the Dhaka wholesale price; farmers usually get less.${r.stale ? ' The bulletin could not be refreshed, so this is the last known copy.' : ''}`;
};

const trendQuick = (r: any, lang: AssistantLang): string | null => {
  if (r?.source !== 'govt_bulletin' || typeof r.crop !== 'string') return null;
  if (r.found === false && typeof r.text === 'string') return r.text;
  if (r.found !== true || typeof r.hint !== 'string') return null;
  // Paddy: the trend is the rice price; say so, or the hint reads as the paddy price.
  return lang === 'bn'
    ? `${r.cropName}: ${r.hint} (আনুমানিক পরামর্শ)`
    : `${r.cropName}: ${r.hint} (an estimate)`;
};

/**
 * A short fixed answer from the tool results, for when the model cannot finish
 * (`quickAnswer` in assistant-core.ts). Today's verdicts first, then the
 * market price, then the price trend hint; null when none returned data.
 */
export const quickAnswerFromTools = (
  results: Array<{ name: string; result: ToolResult }>,
  lang: AssistantLang
): string | null => {
  const parts: string[] = [];
  for (const r of results) {
    if (r.name === 'get_today_farm_actions') {
      const t = todayQuick(r.result, lang);
      if (t) {
        parts.push(t);
        break;
      }
    }
  }
  for (const r of results) {
    if (r.name === 'get_market_price') {
      const m = marketQuick(r.result, lang);
      if (m) {
        parts.push(m);
        break;
      }
    }
  }
  for (const r of results) {
    if (r.name === 'get_price_trend') {
      const t = trendQuick(r.result, lang);
      if (t) {
        parts.push(t);
        break;
      }
    }
  }
  return parts.length > 0 ? parts.join('\n\n') : null;
};
