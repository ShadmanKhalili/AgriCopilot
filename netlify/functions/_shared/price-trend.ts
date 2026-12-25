/**
 * Phase 14 B: the government bulletin price over time, and a plain,
 * rule-built hint on when to sell (docs/PHASE14_MONEY_COACH_SPEC.md, B).
 *
 * Pure: no network, no AI. The server (`price-snapshot.ts`) stores one
 * bulletin a day in `priceHistory/{YYYY-MM-DD}`; the app and the assistant
 * read those days and pass them here. Both get the same numbers.
 *
 * Honest by construction: the hint describes what the price *did* (up, down,
 * about the same) and never says what it *will* do. Every hint that mentions
 * waiting also says the price can fall again.
 */

/** The Firestore collection the daily snapshots live in. */
export const PRICE_HISTORY_COLLECTION = 'priceHistory';

/** How many days the app and the assistant read. */
export const PRICE_HISTORY_READ_DAYS = 60;

/** One commodity on one day, as stored (taka, per `unit`). */
export interface PriceHistoryItem {
  low: number;
  high: number;
  /** 'kg' for almost everything; eggs are priced per hali (4). */
  unit: string;
  /** Which goods the price was for ("New onion"): the line under one id changes with the season. */
  line?: string;
}

/** The kinds of goods the government sheet prices: English name (`PriceHistoryItem.line`) -> Bangla. */
export const LINE_NAMES_BN: Record<string, string> = {
  'New onion': 'নতুন পেঁয়াজ',
  Onion: 'পেঁয়াজ',
  'Old onion': 'পুরোনো পেঁয়াজ',
  'New potato': 'নতুন আলু',
  Potato: 'আলু',
  'Old potato': 'পুরোনো আলু',
};

/** One stored day: `priceHistory/{date}`. */
export interface PriceHistoryDoc {
  /** 'YYYY-MM-DD', the same as the document id. */
  date: string;
  /** 'bulletin' when the page printed its date; 'fetch' when the Dhaka day of the fetch was used. */
  dateSource?: 'bulletin' | 'fetch';
  /** Commodity id (COMMODITY_MATCHERS in market-prices.ts) -> price. */
  items: Record<string, PriceHistoryItem>;
  /** When the server fetched it, ISO 8601. */
  fetchedAt?: string;
}

export interface PricePoint {
  date: string;
  low: number;
  high: number;
}

export type TrendDirection = 'up' | 'down' | 'flat' | 'unknown';

export interface PriceTrend {
  /** The newest point on or before today, with its mid price; null when there is none. */
  latest: (PricePoint & { mid: number }) | null;
  /** % change of the mid price over about 14 days; null without a point that far back. */
  change14d: number | null;
  /** % change of the mid price over about 30 days; null without a point that far back. */
  change30d: number | null;
  direction: TrendDirection;
  /** At least MIN_POINTS days spanning at least MIN_SPAN_DAYS. */
  enoughData: boolean;
  /** How many days of prices there are (in the last PRICE_HISTORY_READ_DAYS days). */
  points: number;
  /** Days between the oldest and newest point used. */
  spanDays: number;
  /** The newest price is more than STALE_DAYS old, so no trend is given. */
  stale: boolean;
}

export const MIN_POINTS = 5;
export const MIN_SPAN_DAYS = 10;
/** Within ±5% counts as "about the same". */
export const FLAT_PCT = 5;
/** A newest price older than this many days is too old to call a trend "now". */
export const STALE_DAYS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const dayNumber = (date: string): number | null => {
  if (!DATE_RE.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / DAY_MS) : null;
};

const goodPrice = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

const mid = (p: PricePoint): number => (p.low + p.high) / 2;

const pct = (from: number, to: number): number => Math.round(((to - from) / from) * 1000) / 10;

/**
 * The point to compare the latest against: the one nearest to `back` days
 * before the latest, accepted only inside [back + slackOlder, back - slackNewer]
 * days back, so "2 weeks" is never really 3 days or 2 months.
 */
const reference = (
  points: Array<PricePoint & { day: number }>,
  latestDay: number,
  back: number,
  slackNewer: number,
  slackOlder: number
): (PricePoint & { day: number }) | null => {
  let best: (PricePoint & { day: number }) | null = null;
  for (const point of points) {
    const ago = latestDay - point.day;
    if (ago < back - slackNewer || ago > back + slackOlder) continue;
    if (!best || Math.abs(ago - back) < Math.abs(latestDay - best.day - back)) best = point;
  }
  return best;
};

/**
 * The bulletin price trend for one commodity.
 *
 * Only points on or before `today` and inside the last PRICE_HISTORY_READ_DAYS
 * days count. Mid price = (low + high) / 2. The direction uses the ~14-day
 * change, else the ~30-day change; within ±FLAT_PCT% it is 'flat'. Without
 * enough data the direction is 'unknown' (the changes are still returned when
 * they exist).
 */
export const priceTrend = (points: PricePoint[], today: string): PriceTrend => {
  const todayDay = dayNumber(today);
  const byDay = new Map<number, PricePoint & { day: number }>();
  for (const point of Array.isArray(points) ? points : []) {
    if (!point || !goodPrice(point.low) || !goodPrice(point.high) || point.high < point.low) continue;
    const day = dayNumber(String(point.date));
    if (day === null) continue;
    if (todayDay !== null && (day > todayDay || day <= todayDay - PRICE_HISTORY_READ_DAYS)) continue;
    // One point per day; a later duplicate replaces an earlier one.
    byDay.set(day, { date: point.date, low: point.low, high: point.high, day });
  }
  const sorted = [...byDay.values()].sort((a, b) => a.day - b.day);
  if (!sorted.length) {
    return { latest: null, change14d: null, change30d: null, direction: 'unknown', enoughData: false, points: 0, spanDays: 0, stale: false };
  }

  const last = sorted[sorted.length - 1];
  const latest = { date: last.date, low: last.low, high: last.high, mid: mid(last) };
  const spanDays = last.day - sorted[0].day;
  const enoughData = sorted.length >= MIN_POINTS && spanDays >= MIN_SPAN_DAYS;

  // ~14 days: 10 to 21 days back. ~30 days: 25 to 40 days back.
  const ref14 = reference(sorted, last.day, 14, 4, 7);
  const ref30 = reference(sorted, last.day, 30, 5, 10);
  const change14d = ref14 ? pct(mid(ref14), latest.mid) : null;
  const change30d = ref30 ? pct(mid(ref30), latest.mid) : null;

  const stale = todayDay !== null && todayDay - last.day > STALE_DAYS;
  const used = change14d ?? change30d;
  const direction: TrendDirection =
    !enoughData || stale || used === null ? 'unknown' : used > FLAT_PCT ? 'up' : used < -FLAT_PCT ? 'down' : 'flat';

  return { latest, change14d, change30d, direction, enoughData, points: sorted.length, spanDays, stale };
};

/** This many fetches in a row with every price unchanged means the source has stopped updating. */
export const FROZEN_DAYS = 5;
/** Compare at least this many commodities: one price can honestly stay flat for a week. */
const FROZEN_MIN_ITEMS = 3;

/**
 * Drop repeats of a bulletin that has stopped updating. Days stored under the
 * FETCH day (the page printed no date) keep arriving even when the source
 * serves the same old list, so they would make old prices look new. When the
 * newest FROZEN_DAYS or more such days carry exactly the same prices for every
 * commodity, only the first of them is kept: the price is as old as that day.
 */
export const dropFrozenDays = (docs: PriceHistoryDoc[]): PriceHistoryDoc[] => {
  if (!Array.isArray(docs)) return [];
  const sorted = docs.filter((d) => d && d.items && DATE_RE.test(String(d.date))).sort((a, b) => (a.date < b.date ? -1 : 1));
  const print = (d: PriceHistoryDoc) =>
    Object.keys(d.items).sort().map((k) => `${k}:${d.items[k]?.low}-${d.items[k]?.high}`).join('|');
  const last = sorted[sorted.length - 1];
  if (!last || last.dateSource === 'bulletin' || Object.keys(last.items).length < FROZEN_MIN_ITEMS) return sorted;
  const same = print(last);
  let first = sorted.length - 1;
  while (first > 0 && sorted[first - 1].dateSource !== 'bulletin' && print(sorted[first - 1]) === same) first -= 1;
  return sorted.length - first >= FROZEN_DAYS ? sorted.slice(0, first + 1) : sorted;
};

/** The points for one commodity out of stored days. Bad, missing and frozen (repeated) entries are skipped. */
export const historyPoints = (docs: PriceHistoryDoc[], commodity: string): PricePoint[] => {
  const out: PricePoint[] = [];
  const days = dropFrozenDays(docs);
  // Only days that priced the same goods as the newest one: old stock and the new harvest are not one trend.
  const line = days.filter((d) => d.items[commodity]).at(-1)?.items[commodity].line;
  for (const doc of days) {
    const item = doc?.items?.[commodity];
    if (item?.line !== line) continue;
    if (!item || !goodPrice(item.low) || !goodPrice(item.high) || item.high < item.low) continue;
    if (!DATE_RE.test(String(doc.date))) continue;
    out.push({ date: doc.date, low: item.low, high: item.high });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
};

// ---------------------------------------------------------------------------
// Crops -> bulletin commodities, and which crops keep
// ---------------------------------------------------------------------------

/** Crop keys (Market screen, main-crop picker, seasons) -> the price line. Only crops with a source. */
export const CROP_TO_COMMODITY: Record<string, string> = {
  onion: 'faridpur_onion',
  potato: 'munshiganj_potato',
};

export const commodityForCrop = (crop: string | null | undefined): string | null =>
  crop && Object.prototype.hasOwnProperty.call(CROP_TO_COMMODITY, crop.toLowerCase())
    ? CROP_TO_COMMODITY[crop.toLowerCase()]
    : null;

/**
 * Crops that can be kept for weeks with ordinary farm storage, so waiting is a
 * real choice. PENDING AGRONOMIST REVIEW (same as cropBenchmarks.ts): this is
 * a plain first list. Green chilli, tomato, brinjal, leafy greens, betel leaf
 * and watermelon spoil within days and are deliberately not here.
 */
export const STORABLE_CROPS: ReadonlySet<string> = new Set([
  'potato',
  'onion',
  'garlic',
  'paddy',
  'paddy_boro',
  'paddy_aman',
  'rice',
  'wheat',
  'maize',
  'mustard',
  'lentil',
  'jute',
]);

export const isStorableCrop = (crop: string | null | undefined): boolean =>
  Boolean(crop && STORABLE_CROPS.has(crop.toLowerCase()));

// ---------------------------------------------------------------------------
// The hint
// ---------------------------------------------------------------------------

export interface SellHint {
  tone: 'info' | 'warn' | 'neutral';
  text: { bn: string; en: string };
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const bnNum = (value: string | number): string => String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);

/** A farmer-reported local price, taka per mon. */
export interface HintLocalPrice {
  avgPerMon: number;
  farmers?: number;
}

const periodOf = (trend: PriceTrend): { bn: string; en: string; pct: number } | null => {
  if (trend.change14d !== null) return { bn: 'গত ২ সপ্তাহে', en: 'in the last 2 weeks', pct: trend.change14d };
  if (trend.change30d !== null) return { bn: 'গত প্রায় ৩০ দিনে', en: 'in about the last 30 days', pct: trend.change30d };
  return null;
};

/** "দাম গত ২ সপ্তাহে ৮% বেড়েছে।" — what happened, never what will happen. */
const trendSentence = (trend: PriceTrend): { bn: string; en: string } | null => {
  const period = periodOf(trend);
  if (!period || trend.direction === 'unknown') return null;
  const size = Math.round(Math.abs(period.pct));
  if (trend.direction === 'up') {
    return { bn: `দাম ${period.bn} ${bnNum(size)}% বেড়েছে।`, en: `The price rose ${size}% ${period.en}.` };
  }
  if (trend.direction === 'down') {
    return { bn: `দাম ${period.bn} ${bnNum(size)}% কমেছে।`, en: `The price fell ${size}% ${period.en}.` };
  }
  return { bn: `দাম ${period.bn} প্রায় একই আছে।`, en: `The price has stayed about the same ${period.en}.` };
};

/**
 * A plain, rule-built hint. Never says the price will rise. Not enough data
 * says so, with how many days there are. A crop that does not keep gets the
 * trend only, no advice to wait.
 */
export const sellHint = ({
  trend,
  storable,
  localPrice,
}: {
  trend: PriceTrend;
  storable: boolean;
  localPrice?: HintLocalPrice | null;
}): SellHint => {
  const local =
    localPrice && Number.isFinite(localPrice.avgPerMon) && localPrice.avgPerMon > 0
      ? {
          bn: ` আপনার এলাকার কৃষকেরা মনপ্রতি গড়ে ৳${bnNum(Math.round(localPrice.avgPerMon).toLocaleString('en-IN'))} পেয়েছেন বলে জানিয়েছেন।`,
          en: ` Farmers near you report getting about Tk ${Math.round(localPrice.avgPerMon).toLocaleString('en-IN')} a mon.`,
        }
      : { bn: '', en: '' };
  const withLocal = (tone: SellHint['tone'], bn: string, en: string): SellHint => ({
    tone,
    text: { bn: `${bn}${local.bn}`, en: `${en}${local.en}` },
  });

  if (trend.stale && trend.latest) {
    return withLocal(
      'neutral',
      `সর্বশেষ সরকারি দাম ${bnNum(trend.latest.date)} তারিখের। নতুন দাম জমেনি, তাই এখন দামের ধারা বলা যাচ্ছে না।`,
      `The latest government price is from ${trend.latest.date}. No newer prices have come in, so no trend can be given now.`
    );
  }

  if (!trend.enoughData || trend.direction === 'unknown') {
    const days = trend.points;
    return withLocal(
      'neutral',
      `এখনো যথেষ্ট দামের তথ্য জমেনি (${bnNum(days)} দিনের তথ্য আছে)।`,
      `Not enough price history yet (${days} day${days === 1 ? '' : 's'} so far).`
    );
  }

  const sentence = trendSentence(trend)!;

  if (!storable) {
    return withLocal(
      trend.direction === 'down' ? 'warn' : 'neutral',
      `এই ফসল বেশিদিন রাখা যায় না। ${sentence.bn}`,
      `This crop does not keep for long. ${sentence.en}`
    );
  }

  if (trend.direction === 'up') {
    return withLocal(
      'info',
      `${sentence.bn} ভালোভাবে রাখা গেলে কিছুদিন অপেক্ষা করার কথা ভাবতে পারেন। দাম আবার কমতেও পারে।`,
      `${sentence.en} If you can store it well, you could consider waiting a little. The price can also fall again.`
    );
  }
  if (trend.direction === 'down') {
    return withLocal(
      'warn',
      `দাম কমছে; বিক্রির পরিকল্পনা থাকলে দেরি না করাই ভালো হতে পারে। ${sentence.bn}`,
      `The price is falling; if you plan to sell, it may be better not to delay. ${sentence.en}`
    );
  }
  return withLocal(
    'neutral',
    `${sentence.bn} দামের দিক থেকে তাড়াহুড়ো বা অপেক্ষার বিশেষ কারণ দেখা যাচ্ছে না; নিজের প্রয়োজন বুঝে ঠিক করুন।`,
    `${sentence.en} The price gives no strong reason to rush or to wait; decide by your own needs.`
  );
};

/** The unit the government bulletin prices a commodity in: eggs per hali (4 eggs), everything else per kg. */
export const bulletinUnit = (commodityId: string): 'kg' | 'hali' => (commodityId === 'dhaka_egg' ? 'hali' : 'kg');
