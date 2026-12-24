import type { Config } from '@netlify/functions';
import { adminFetch, serviceAccountConfigured } from './_shared/service-account.ts';
import { getStoredMarketBulletin, loadMarketBulletin, type BulletinPayload } from './_shared/market-bulletin.ts';
import { runPriceSnapshot } from './_shared/price-history.ts';
import { priceSource } from './_shared/price-source.ts';

/**
 * Phase 14 B: store the government bulletin price once a day
 * (docs/PHASE14_MONEY_COACH_SPEC.md, B), so the Market screen and the
 * assistant can show the price trend. The work and its tests are in
 * `_shared/price-history.ts`; the fetch and parser are the same ones
 * `/api/market-prices` uses (`loadMarketBulletin`).
 *
 * Asks the source first; when it is down, the copy `price-refresh.ts` saved in
 * the last three hours is that same day's bulletin. No AI. Never throws; a failed day is logged and
 * simply missing from the history.
 */
const loadBulletin = async (): Promise<BulletinPayload> => {
  try {
    return await loadMarketBulletin();
  } catch (error) {
    const saved = await getStoredMarketBulletin();
    if (saved && !saved.stale) return saved;
    throw error;
  }
};

export default async (): Promise<Response> => {
  if (priceSource.paused) return new Response('price source switched off', { status: 200 });
  try {
    if (!serviceAccountConfigured()) {
      console.warn('[price-snapshot] no service account; nothing stored');
      return new Response('service account not configured', { status: 200 });
    }
    const result = await runPriceSnapshot({ loadBulletin, adminFetch, now: () => new Date() });
    console.log(
      `[price-snapshot] ${result.status} date=${result.date ?? '-'} (${result.dateSource ?? '-'}) items=${result.items} pruned=${result.pruned}`
    );
    return new Response(`ok ${result.status}`, { status: 200 });
  } catch (error: any) {
    console.warn('[price-snapshot] failed:', error?.message || error);
    return new Response('failed', { status: 200 });
  }
};

/**
 * 06:15 UTC = 12:15 in Dhaka, once a day. DAM posts the day's prices during
 * office hours in the morning, so midday catches that day's bulletin; it also
 * keeps clear of the 05:30 briefing and 07:00 push runs (Dhaka).
 */
export const config: Config = { schedule: '15 6 * * *' };
