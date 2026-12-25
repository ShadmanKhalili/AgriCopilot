import type { Config } from '@netlify/functions';
import { SCHEDULED_BUDGET_MS } from './_shared/market-bulletin.ts';
import { priceSource } from './_shared/price-source.ts';
import { refreshShopPrices } from './_shared/shop-prices.ts';

/**
 * Through the day: look at the department's list of divisional price sheets and
 * read the ones that are new (`_shared/shop-prices.ts`). No AI, no keys. Never
 * throws: a failed run leaves the last saved prices, with their own dates.
 */
export default async (): Promise<Response> => {
  if (priceSource.paused) return new Response('price source switched off', { status: 200 });
  const started = Date.now();
  try {
    const { saved, opened } = await refreshShopPrices(SCHEDULED_BUDGET_MS);
    const dates = Object.entries(saved.divisions).map(([id, day]) => `${id}:${day?.date.slice(5)}`);
    console.log(`[shop-price-refresh] ok opened=${opened} ${dates.join(' ')} ms=${Date.now() - started}`);
    return new Response('ok', { status: 200 });
  } catch (error: any) {
    console.warn(`[shop-price-refresh] failed after ${Date.now() - started} ms:`, error?.message || error);
    return new Response('failed', { status: 200 });
  }
};

/** Minute 40, 08:40 to 20:40 in Dhaka: sheets are not posted at night. */
export const config: Config = { schedule: '40 2-14 * * *' };
