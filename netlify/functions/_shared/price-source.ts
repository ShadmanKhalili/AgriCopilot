/**
 * Whether the app may show government market prices at all. One switch for the
 * server and every screen; set `paused: true` to take every price down.
 *
 * On again since 25 December 2026, reading the department's dated daily onion
 * and potato sheet (`price-sheet.ts`). It was off for a day because the page
 * read before that was a frozen 2023 list with no date on it.
 *
 * A price without a recent printed date is refused by `isRecentPriceDay`
 * whatever this says.
 */
export const priceSource = { paused: false };

/** The department's list of daily onion and potato sheets for Dhaka: wholesale prices (`market-bulletin.ts`). */
export const SHEET_LIST_PAGE =
  'https://dam.gov.bd/pages/monthly-reports/wholesale-and-retail-market-prices-of-onions-and-potatoes-zeq0oi-6a69c79926a072a44ede0379';

/** The department's daily sheets, one per division: city shop prices for chilli, tomato and brinjal (`shop-prices.ts`). */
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
