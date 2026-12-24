/**
 * Whether the app may show government market prices at all. One switch for the
 * server and every screen.
 *
 * OFF since 25 December 2026. The page the app reads
 * (market.dam.gov.bd/market_daily_price_report) still answers every day, but
 * its prices have not changed since at least September 2024 (compared cell by
 * cell with Internet Archive copies; only the visitor counter differs), and the
 * department's own menu calls it the daily price "until June 2023". It prints
 * no date, so the app showed a dead list as the current government price: green
 * chilli at 218-237 taka when Dhaka markets asked 60-100.
 *
 * Turn it on again only with a source that prints its OWN date. A price without
 * a recent printed date is refused by `isRecentPriceDay` whatever this says.
 */
export const priceSource = { paused: true };

/** The department's own page of dated daily price sheets, one list per division. */
export const CURRENT_PRICE_PAGE = 'https://dam.gov.bd/pages/static-pages/6922e0d1933eb65569e28b21';

/** Fridays and holidays leave gaps; a price older than this is not "current". */
export const PRICE_MAX_AGE_DAYS = 3;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True when the list itself is dated today or at most PRICE_MAX_AGE_DAYS ago. */
export const isRecentPriceDay = (printedDay: string | null | undefined, today: string): boolean => {
  if (!printedDay || !DAY.test(printedDay) || !DAY.test(today)) return false;
  const age = (Date.parse(today) - Date.parse(printedDay)) / 86_400_000;
  return age >= 0 && age <= PRICE_MAX_AGE_DAYS;
};

/** Thrown instead of a price while the source is switched off. */
export class PriceSourcePausedError extends Error {
  constructor() {
    super('The official price source is switched off (price-source.ts).');
    this.name = 'PriceSourcePausedError';
  }
}

export const isPriceSourcePausedError = (error: unknown): boolean =>
  (error as { name?: string } | null)?.name === 'PriceSourcePausedError';
