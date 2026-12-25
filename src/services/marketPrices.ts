/**
 * The Department of Agricultural Marketing's (DAM) daily onion and potato
 * prices, as the server read them from the dated sheet (`/api/market-prices`).
 * No search engine, no key, no AI: the numbers are the ones the government
 * published, and the model is only ever asked to explain them.
 */

import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { safeStorage } from '../utils/security';
import { dhakaDateString } from '../utils/farmTaskDates';
import { isRecentPriceDay, priceSource, SHEET_LIST_PAGE } from '../../netlify/functions/_shared/price-source';
import { DIVISION_IDS, DIVISIONS } from '../../netlify/functions/_shared/divisions';
import { isShopCrop, SHOP_CROP_NAMES, type ShopDivisions } from '../../netlify/functions/_shared/shop-crops';

/** One commodity, as published in the bulletin. */
export interface BulletinPrice {
  /** The id the app uses for this commodity. */
  id: string;
  /** English label for the commodity. */
  label: string;
  /** Bangla name, such as "নতুন পেঁয়াজ". */
  name: string;
  /** Lowest published wholesale price, BDT. */
  low: number;
  /** Highest published wholesale price, BDT. */
  high: number;
  /** The shop price range, when published. */
  retail: { low: number; high: number } | null;
  /** Size of the change against the same day last week in percent, when known. */
  changePct: number | null;
  /** Which way the price moved. */
  direction: 'up' | 'down' | 'flat';
}

/** The bulletin, as read by the server. */
export interface OfficialBulletin {
  /** Who published the prices. */
  source: string;
  /** Where they came from. */
  sourceUrl: string;
  /** When the bulletin was fetched, ISO 8601. */
  fetchedAt: string;
  /** True when the source could not be reached and a cached copy is being served. */
  stale: boolean;
  /**
   * The day the bulletin itself says it is for ('YYYY-MM-DD'), when the page
   * prints one; null or absent when it does not. Not the fetch day.
   */
  bulletinDate?: string | null;
  /** How many commodities the bulletin carries in total. */
  itemCount: number;
  /** The commodities the app knows about that the bulletin carries. */
  prices: BulletinPrice[];
}

const ENDPOINT = '/api/market-prices';

/**
 * Where the last bulletin that reached this farmer is kept.
 *
 * The government server is not fast, and it sometimes stalls. When it does,
 * the endpoint answers 503 — and without this, the ticker would fall back to
 * the prices frozen in the app's source. Keeping the last bulletin on the
 * device means the farmer keeps seeing the most recent prices they actually
 * received, with the date they were fetched, instead of a month-old
 * constant.
 */
const CACHE_KEY = 'agri.marketBulletin.v1';

/** How old a locally cached bulletin may be before it is not worth showing. */
const LOCAL_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** The last bulletin this device received, if it is still recent enough. */
const readCachedBulletin = (): OfficialBulletin | null => {
  const cached = safeStorage.getItem<any>(CACHE_KEY, null);
  if (!cached || !Array.isArray(cached.prices) || !cached.prices.length) return null;
  const fetchedAt = Date.parse(cached.fetchedAt);
  if (Number.isNaN(fetchedAt)) return null;
  if (Date.now() - fetchedAt > LOCAL_CACHE_MAX_AGE_MS) return null;
  if (!isRecentPriceDay(cached.bulletinDate, dhakaDateString())) return null;
  return { ...cached, stale: true } as OfficialBulletin;
};

/**
 * True when it is honest to call this bulletin "today's": it is not a stale
 * copy and the bulletin ITSELF is dated today in Dhaka. The day it was fetched
 * proves nothing: the source can go on serving an old list.
 */
export const isBulletinFromToday = (
  bulletin: { stale: boolean; bulletinDate?: string | null },
  now: Date = new Date()
): boolean => !bulletin.stale && !!bulletin.bulletinDate && bulletin.bulletinDate === dhakaDateString(now);

/** Keep the bulletin for next time. */
const writeCachedBulletin = (bulletin: OfficialBulletin): void => {
  try {
    safeStorage.setItem(CACHE_KEY, bulletin);
  } catch {
    // Storage may be unavailable (private mode, quota). Not worth failing over.
  }
};

/**
 * Read the bulletin.
 *
 * Returns `null` when the bulletin cannot be reached, while the source is
 * switched off (`price-source.ts`), or when the list does not print a recent
 * date of its own: a price of unknown age must never look current.
 */
export const fetchOfficialBulletin = async (signal?: AbortSignal): Promise<OfficialBulletin | null> => {
  if (priceSource.paused) {
    safeStorage.removeItem(CACHE_KEY);
    return null;
  }
  try {
    const response = await fetchWithTimeout(ENDPOINT, { signal, timeoutMs: 20000, retries: 1 });
    if (!response.ok) {
      console.warn(`[MarketPrices] bulletin endpoint returned HTTP ${response.status}`);
      return readCachedBulletin();
    }

    const data = await readJsonWithTimeout<any>(response, 20000);
    const matched = Array.isArray(data?.matched) ? data.matched : [];

    const prices: BulletinPrice[] = matched
      .filter((entry: any) => entry?.found && entry?.item)
      .map((entry: any) => ({
        id: String(entry.id),
        label: String(entry.item?.nameEn ?? entry.label ?? ''),
        name: String(entry.item?.name ?? ''),
        low: Number(entry.item?.low),
        high: Number(entry.item?.high),
        retail:
          Number(entry.item?.retail?.low) > 0 && Number(entry.item?.retail?.high) >= Number(entry.item?.retail?.low)
            ? { low: Number(entry.item.retail.low), high: Number(entry.item.retail.high) }
            : null,
        changePct: typeof entry.item?.changePct === 'number' ? entry.item.changePct : null,
        direction: (entry.item?.direction ?? 'flat') as 'up' | 'down' | 'flat',
      }))
      .filter((price: BulletinPrice) => Number.isFinite(price.low) && Number.isFinite(price.high));

    if (!prices.length) {
      // An empty bulletin is not useful; keep the last good one.
      return readCachedBulletin();
    }

    const bulletin: OfficialBulletin = {
      source: String(data?.source ?? 'Department of Agricultural Marketing (DAM)'),
      sourceUrl: String(data?.sourceUrl ?? SHEET_LIST_PAGE),
      fetchedAt: String(data?.fetchedAt ?? new Date().toISOString()),
      stale: Boolean(data?.stale),
      bulletinDate:
        typeof data?.bulletinDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.bulletinDate) ? data.bulletinDate : null,
      itemCount: Number(data?.itemCount) || prices.length,
      prices,
    };

    if (!isRecentPriceDay(bulletin.bulletinDate, dhakaDateString())) return readCachedBulletin();

    writeCachedBulletin(bulletin);
    return bulletin;
  } catch (error) {
    console.warn('[MarketPrices] could not read the official bulletin:', error);
    return readCachedBulletin();
  }
};

/**
 * The bulletin as a block of text for a model prompt.
 *
 * The point is to anchor the model on published numbers instead of letting
 * it invent them: it is told which commodity the prompt is about, what the
 * official figure is, and what to do when the bulletin does not carry that
 * commodity.
 */
export const bulletinPromptContext = (
  bulletin: OfficialBulletin | null,
  produce?: string,
  shop?: ShopDivisions | null
): string => {
  const crop = produce?.trim().toLowerCase();
  const inShops = isShopCrop(crop)
    ? DIVISION_IDS.flatMap((id) => {
        const day = shop?.[id];
        const price = day?.prices[crop];
        return day && price ? [`- ${DIVISIONS[id].en} city, ${day.date}: ${price.low} - ${price.high} BDT/kg`] : [];
      })
    : [];
  if (inShops.length && isShopCrop(crop)) {
    return [
      `OFFICIAL REFERENCE PRICES: Department of Agricultural Marketing (DAM) daily sheets, ${SHOP_CROP_NAMES[crop].en}, SHOP (retail) prices:`,
      ...inShops,
      'These are what shoppers pay in the city. There is no government wholesale or farm-gate price for this crop: say that farmers get less than the shop price.',
      'These are the only prices you know. Do not state, estimate or remember any other price, for any crop or market.',
    ].join('\n');
  }
  if (!bulletin) {
    return [
      'OFFICIAL REFERENCE PRICES: none. The app has no current government price.',
      'Do not state, estimate or remember any price in taka, for any crop or market.',
      'Say that the farmer should ask the price at two or three nearby markets.',
    ].join('\n');
  }

  const lines = bulletin.prices.map((price) => {
    const shop = price.retail ? `; in shops ${price.retail.low} - ${price.retail.high}` : '';
    const change = price.changePct ? `; ${price.direction} ${price.changePct}% on a week earlier` : '';
    return `- ${price.name} (${price.label}): wholesale ${price.low} - ${price.high} BDT/kg${shop}${change}`;
  });
  const asked = produce?.trim().toLowerCase();
  const listed = !!asked && bulletin.prices.some((p) => `${p.name} ${p.label}`.toLowerCase().includes(asked));

  return [
    `OFFICIAL REFERENCE PRICES: Department of Agricultural Marketing (DAM) daily sheet dated ${bulletin.bulletinDate}, Dhaka markets.`,
    'Wholesale is what traders pay in Dhaka. It is not a farm-gate price: farmers usually get less.',
    ...lines,
    'These are the only prices you know. Do not state, estimate or remember any other price, for any crop or market.',
    ...(asked ? ['', `The commodity asked about is "${produce}". ${listed ? 'It is listed above.' : 'It is NOT listed above, so give no price for it.'}`] : []),
  ].join('\n');
};
