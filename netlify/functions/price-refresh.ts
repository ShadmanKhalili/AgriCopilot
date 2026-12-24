import type { Config } from '@netlify/functions';
import { loadMarketBulletin, SCHEDULED_BUDGET_MS } from './_shared/market-bulletin.ts';
import { priceSource } from './_shared/price-source.ts';

/**
 * Once an hour: read the government price bulletin and keep it
 * (`_shared/bulletin-store.ts`), so farmers are served the last real prices
 * at once instead of waiting on a slow government server.
 *
 * One request to the source an hour. No AI, no keys. Never throws: a failed
 * hour leaves the last saved bulletin, with its own date, in place.
 */
export default async (): Promise<Response> => {
  if (priceSource.paused) return new Response('price source switched off', { status: 200 });
  const started = Date.now();
  try {
    const bulletin = await loadMarketBulletin({ budgetMs: SCHEDULED_BUDGET_MS });
    console.log(
      `[price-refresh] ok items=${bulletin.itemCount} date=${bulletin.bulletinDate ?? '-'} ms=${Date.now() - started}`
    );
    return new Response('ok', { status: 200 });
  } catch (error: any) {
    console.warn(`[price-refresh] failed after ${Date.now() - started} ms:`, error?.message || error);
    return new Response('failed', { status: 200 });
  }
};

/** Minute 20, clear of the daily jobs (price-snapshot :15, briefing :30-:55, push :00). */
export const config: Config = { schedule: '20 * * * *' };
