/**
 * Who pays for a weather lookup. Google's weather costs money and this endpoint
 * is open to everybody, so it is used only for places in and around Bangladesh
 * and only up to a number of lookups a day for the whole app. Everything else,
 * and everything past the limit, gets the free Open-Meteo forecast instead.
 */
import { adminFetch, serviceAccountConfigured } from './service-account.ts';
import { dhakaDayKey, incrementAdminCounter, type AdminFetchLike } from './usage-quota.ts';

/**
 * Lookups a day (two paid calls each) when nobody set `WEATHER_PAID_LOOKUPS_PER_DAY`.
 * Google gives 10,000 calls a month free: 150 x 2 x 31 days = 9,300, so the app
 * stays inside it.
 */
export const DEFAULT_PAID_LOOKUPS_PER_DAY = 150;

export const paidLookupsPerDay = (): number => {
  const raw = Math.trunc(Number((process.env.WEATHER_PAID_LOOKUPS_PER_DAY || '').trim() || NaN));
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_PAID_LOOKUPS_PER_DAY;
};

/** Bangladesh with a small border on every side. */
export const nearBangladesh = (lat: number, lon: number): boolean => lat >= 20 && lat <= 27 && lon >= 87.5 && lon <= 93;

let fullDay: string | null = null;
export const __resetWeatherBudgetForTests = (): void => { fullDay = null; };

/**
 * Count one paid lookup; false when the day's lookups are used up. Without the
 * counter (no service account, database down) it answers true: the limit per
 * address still applies, and a farmer should not lose the forecast over it.
 */
export const mayPayForWeather = async (
  lat: number,
  lon: number,
  deps: { fetcher?: AdminFetchLike; configured?: boolean; now?: Date } = {}
): Promise<boolean> => {
  if (!nearBangladesh(lat, lon)) return false;
  if (!(deps.configured ?? serviceAccountConfigured())) return true;
  const day = dhakaDayKey(deps.now);
  if (fullDay === day) return false;
  const count = await incrementAdminCounter(deps.fetcher ?? adminFetch, `aiUsageGlobal/${day}_weather`, 'calls');
  if (count !== null && count > paidLookupsPerDay()) {
    fullDay = day;
    console.warn('[weather] the paid lookups for today are used up; serving Open-Meteo.');
    return false;
  }
  return true;
};
