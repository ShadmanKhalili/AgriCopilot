/**
 * The government's city shop prices of chilli, tomato and brinjal, as the server
 * read them (`/api/shop-prices`). All eight divisions arrive together and the
 * phone picks the farmer's own, so their place is not sent. The last copy stays
 * on the phone for days without internet, until it is too old to show.
 */

import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { safeStorage } from '../utils/security';
import { dhakaDateString } from '../utils/farmTaskDates';
import { isRecentPriceDay, priceSource } from '../../netlify/functions/_shared/price-source';
import { DIVISION_IDS } from '../../netlify/functions/_shared/divisions';
import { SHOP_CROPS, type ShopDivisions } from '../../netlify/functions/_shared/shop-crops';

const CACHE_KEY = 'agri.shopPrices.v1';

/** The usable part of an answer or saved copy; null when nothing in it is recent. */
export const readableShopPrices = (value: any, today: string = dhakaDateString()): ShopDivisions | null => {
  const divisions: ShopDivisions = {};
  for (const id of DIVISION_IDS) {
    const day = value?.[id];
    if (!day || !isRecentPriceDay(day.date, today) || typeof day.url !== 'string') continue;
    const good = SHOP_CROPS.filter((c) => Number(day.prices?.[c]?.low) > 0 && Number(day.prices[c].high) >= Number(day.prices[c].low));
    if (!good.length) continue;
    divisions[id] = {
      date: day.date,
      url: day.url,
      prices: Object.fromEntries(good.map((c) => [c, { low: Number(day.prices[c].low), high: Number(day.prices[c].high) }])),
    };
  }
  return Object.keys(divisions).length ? divisions : null;
};

/** Null when there is no recent price to show, from the server or the phone. */
export const fetchShopPrices = async (signal?: AbortSignal): Promise<ShopDivisions | null> => {
  if (priceSource.paused) {
    safeStorage.removeItem(CACHE_KEY);
    return null;
  }
  try {
    const response = await fetchWithTimeout('/api/shop-prices', { signal, timeoutMs: 20000, retries: 1 });
    if (response.ok) {
      const divisions = readableShopPrices((await readJsonWithTimeout<any>(response, 20000))?.divisions);
      if (divisions) {
        safeStorage.setItem(CACHE_KEY, divisions);
        return divisions;
      }
    }
  } catch (error) {
    console.warn('[ShopPrices] could not read the shop prices:', error);
  }
  return readableShopPrices(safeStorage.getItem<any>(CACHE_KEY, null));
};
