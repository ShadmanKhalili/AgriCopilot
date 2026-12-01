/**
 * The two outside feeds the farm answers are built from, shared by the
 * assistant (`assistant.ts`), the daily briefing job (`briefing-daily.ts`)
 * and the briefing endpoint (`briefing.ts`):
 *
 *   - the weather feed: the very `/api/weathernext-3` handler the Home Today
 *     card calls (same cache, same provider fallback), called in-process;
 *   - the DAM price bulletin: the same cache and parse as `/api/market-prices`.
 *
 * Plus the small pure steps that turn them into the farmer-context facts
 * (`WeatherFacts`, `RuleFact[]`, `PriceFacts`) that `loadFarmerFacts` takes as
 * `provided`. The verdicts always come from `farm-actions.ts`.
 */

import { dayConditionsFromFeed, farmActions, todayActionInput, todayConditionsFromFeed, type TodayConditions } from './farm-actions.ts';
import { dhakaDay, type PriceFacts, type RuleFact, type WeatherFacts } from './farmer-context.ts';
import type { TodayReading } from './assistant-core.ts';
import { canonicalCrop, feedProvider, matchMarket } from './assistant-tools.ts';
import {
  getFreshMarketBulletin,
  getStaleMarketBulletin,
  loadMarketBulletin,
  refreshMarketBulletinInBackground,
  rememberMarketBulletin,
  type BulletinPayload,
} from './market-bulletin.ts';
import { handler as weatherHandler } from '../weathernext-3.ts';

/**
 * One load per key: callers asking for the same key share one promise. A
 * failed load is forgotten so a later caller may try again.
 */
export const onceByKey = <T,>(load: (key: string) => Promise<T>) => {
  const cache = new Map<string, Promise<T>>();
  return (key: string): Promise<T> => {
    let p = cache.get(key);
    if (!p) {
      p = load(key);
      cache.set(key, p);
      p.catch(() => cache.delete(key));
    }
    return p;
  };
};

/** The /api/weathernext-3 payload, from the very handler the Home card calls. */
export const fetchWeatherFeed = (clientIp: string | null) => async (lat: number, lon: number): Promise<unknown> => {
  const result: any = await weatherHandler(
    {
      httpMethod: 'GET',
      queryStringParameters: { latitude: String(lat), longitude: String(lon), timezone: 'auto' },
      headers: clientIp ? { 'x-real-ip': clientIp } : {},
    } as any,
    {} as any
  );
  if (!result || result.statusCode !== 200 || typeof result.body !== 'string') {
    throw new Error(`weather_${result?.statusCode ?? 'none'}`);
  }
  return JSON.parse(result.body);
};

/** The bulletin as /api/market-prices serves it: fresh cache, else stale (refreshing), else a fetch. */
export const getBulletin = async (): Promise<BulletinPayload> => {
  const fresh = getFreshMarketBulletin();
  if (fresh) return fresh;
  const stale = getStaleMarketBulletin();
  if (stale) {
    refreshMarketBulletinInBackground();
    return stale;
  }
  // The fetch keeps going if the caller stops waiting, so the next one finds it cached.
  const loading = loadMarketBulletin().then((payload) => {
    rememberMarketBulletin(payload);
    return payload;
  });
  loading.catch(() => {});
  return loading;
};

// ---------------------------------------------------------------------------
// Feeds -> farmer facts (pure)
// ---------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);

export interface TodayFacts {
  weather: WeatherFacts;
  rules: RuleFact[];
}

const factsFromConditions = (c: TodayConditions, asOf: string | null, source: string | null): TodayFacts => ({
  weather: {
    tempC: numOrNull(c.temp),
    rainChancePct: numOrNull(c.rainChanceToday),
    windKmh: numOrNull(c.windSpeed),
    humidityPct: numOrNull(c.humidity),
    asOf,
    source,
  },
  // The Home card's rules on the same numbers.
  rules: farmActions(todayActionInput(c)).map((a) => ({ kind: a.kind, status: a.status, reason: a.reason })),
});

/** Today's weather and the three verdicts from the weather feed; null when it has no current reading. */
export const todayFactsFromFeed = (feed: unknown): TodayFacts | null => {
  const c = todayConditionsFromFeed(feed);
  if (!c) return null;
  const time = (feed as any)?.current?.time;
  return factsFromConditions(c, typeof time === 'string' ? time.slice(0, 40) : null, feedProvider(feed));
};

/**
 * Today's weather and the three verdicts for the WHOLE day (`dayConditionsFromFeed`:
 * the day's maximum temperature and wind, not the dawn reading). For the 05:30
 * morning briefing, which is read before the day warms up. Null without a current reading.
 */
export const dayFactsFromFeed = (feed: unknown): TodayFacts | null => {
  const c = dayConditionsFromFeed(feed);
  if (!c) return null;
  const time = (feed as any)?.current?.time;
  return factsFromConditions(c, typeof time === 'string' ? time.slice(0, 40) : null, feedProvider(feed));
};

/** Today's weather and verdicts from the phone's own checked reading (`validateTodayReading`). */
export const todayFactsFromReading = (reading: TodayReading): TodayFacts =>
  factsFromConditions(
    {
      temp: reading.temp,
      humidity: reading.humidity ?? undefined,
      windSpeed: reading.windSpeed ?? undefined,
      rainChanceToday: reading.rainChanceToday ?? undefined,
      rainChanceNext12h: reading.rainChanceNext12h ?? undefined,
      soilMoisture: reading.soilMoisture ?? undefined,
    },
    reading.readingAt,
    null
  );

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * The bulletin price for a crop, matched the way the Market screen does it
 * (`matchMarket`). Null when the crop is not in the bulletin (the "not in the
 * bulletin" meaning of `FarmerFacts.price`).
 *
 * `date` is the bulletin's OWN date (`bulletinDate`, parsed from the page),
 * never the day it was fetched; null when the page does not say. `stale` is
 * true when that date is before `forDay` (the Dhaka day the answer is for),
 * when it is unknown, or when only a cached copy could be served.
 */
export const priceFactsFromBulletin = (
  bulletin: BulletinPayload,
  crop: string,
  forDay: string = dhakaDay(new Date())
): PriceFacts | null => {
  const raw = String(crop || '').trim();
  if (!raw) return null;
  const match = matchMarket(bulletin.items ?? [], canonicalCrop(raw), raw.normalize('NFC'));
  if (match.notInBulletin) return null;
  const first = match.primary[0] ?? null;
  const item = first?.item ?? match.extra[0] ?? null;
  if (!item || !isNum(item.low) || !isNum(item.high)) return null;
  // A date after the day asked about is a mis-read: treat it as unknown.
  const date = isDay(bulletin.bulletinDate) && !(isDay(forDay) && bulletin.bulletinDate > forDay) ? bulletin.bulletinDate : null;
  return {
    item: (first?.label ?? item.name).slice(0, 60),
    low: item.low,
    high: item.high,
    unit: 'BDT/kg',
    date,
    changePct: numOrNull(item.changePct),
    stale: !!bulletin.stale || date === null || (isDay(forDay) && date < forDay),
  };
};
