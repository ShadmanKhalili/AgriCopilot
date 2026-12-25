/**
 * Fetching and caching the Department of Agricultural Marketing's daily onion
 * and potato price sheet.
 *
 * Kept apart from the reader (`price-sheet.ts`) on purpose: the reader is pure
 * and can be tested without a network, while this module talks to the outside
 * world through the shared SSRF-validated fetch.
 */

import { safeFetch, readTextWithLimit } from './safe-url.ts';
import { readStoredBulletin, saveStoredBulletin, type StoredBulletin } from './bulletin-store.ts';
import { DAM_INTERMEDIATE_CA } from './dam-certificate.ts';
import { matchCommodities, type BulletinItem } from './market-prices.ts';
import { dhakaDay } from './price-history.ts';
import { parsePriceSheet, parseSheetList, sheetItems } from './price-sheet.ts';
import { isRecentPriceDay, PriceSourcePausedError, priceSource, SHEET_LIST_PAGE } from './price-source.ts';

/** The department's home page links to the current list, should a new year get a new page. */
const HOME_PAGE = 'https://dam.gov.bd/';
const SHEET_LIST_LINK = /href="(\/pages\/[\w-]+\/wholesale-and-retail-market-prices-of-onions-and-potatoes-[\w-]+)"/;
/** The government's file store. A link to anywhere else on the page is not followed. */
const SHEET_FILE = /^https:\/\/objectstorage\.[\w.-]+\.oraclecloud\d*\.com\/[^?#]+\/office-dam\/[^?#]+\.pdf$/;

/** How long a parsed bulletin is considered fresh. */
const CACHE_TTL_MS = 60 * 60 * 1000;

/** How long a stale bulletin may still be served when the source is down. */
const STALE_MAX_MS = 24 * 60 * 60 * 1000;

/** Ceiling on the response we will buffer from the source. */
const MAX_SOURCE_BYTES = 4 * 1024 * 1024;

/**
 * How long one load may take in all, retry included.
 *
 * The government server is erratic: measured between Oct and Dec 2026 it
 * answered in anything from 3.3 s to 13.9 s. These budgets are handed to
 * `safeFetch` explicitly: its own default is 8 s, which silently cut this
 * source off and left the live site without prices.
 *
 * REQUEST: a farmer is waiting and the app gives up at 20 s.
 * SCHEDULED: nobody is waiting; Netlify stops a scheduled function at 30 s.
 */
export const REQUEST_BUDGET_MS = 17_000;
export const SCHEDULED_BUDGET_MS = 25_000;

/** Pause before the second attempt. */
const RETRY_DELAY_MS = 700;

/** A second attempt with less time than this left would only fail too. */
const MIN_RETRY_MS = 4_000;

/**
 * A saved copy this young counts as current: the bulletin changes once a day
 * and `price-refresh.ts` reads it every hour, so this allows two missed hours.
 */
const STORED_FRESH_MS = 3 * 60 * 60 * 1000;

/**
 * The oldest saved copy still worth showing, always with its own date. The
 * app keeps its copy on the phone for the same seven days.
 */
const STORED_MAX_MS = 7 * 24 * 60 * 60 * 1000;

export interface BulletinPayload {
  source: string;
  sourceUrl: string;
  /** When the bulletin was fetched, ISO 8601. */
  fetchedAt: string;
  /** True when the source could not be reached and a cached copy is served. */
  stale: boolean;
  /**
   * The day printed on the sheet ('YYYY-MM-DD'). Not the fetch day.
   */
  bulletinDate?: string | null;
  items: BulletinItem[];
  matched: ReturnType<typeof matchCommodities>['matched'];
  missing: ReturnType<typeof matchCommodities>['missing'];
  itemCount: number;
}

interface CacheEntry {
  payload: BulletinPayload;
  fetchedAt: number;
}

let cache: CacheEntry | null = null;

/**
 * One attempt: find the newest recent sheet that can be read and turn it into
 * prices. A sheet that is a scan, or dated differently inside than on the list,
 * is passed over for the day before it.
 */
const fetchBulletinOnce = async (timeoutMs: number): Promise<BulletinPayload> => {
  const signal = AbortSignal.timeout(timeoutMs);
  const get = async (url: string): Promise<Response> => {
    const response = await safeFetch(
      url,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AgriCopilot)' }, signal },
      {
        timeoutMs,
        maxBytes: MAX_SOURCE_BYTES,
        ...(url.startsWith(HOME_PAGE) ? { intermediateCa: DAM_INTERMEDIATE_CA } : {}),
      }
    );
    if (!response.ok) throw new Error(`Price source returned HTTP ${response.status}`);
    return response;
  };
  const today = dhakaDay(new Date());
  const recentSheets = async (page: string) =>
    parseSheetList(await readTextWithLimit(await get(page), MAX_SOURCE_BYTES)).filter(
      ({ date, url }) => isRecentPriceDay(date, today) && SHEET_FILE.test(url)
    );

  let sheets = await recentSheets(SHEET_LIST_PAGE);
  if (!sheets.length) {
    const link = (await readTextWithLimit(await get(HOME_PAGE), MAX_SOURCE_BYTES)).match(SHEET_LIST_LINK)?.[1];
    const moved = link && new URL(link, HOME_PAGE).toString();
    if (moved && moved !== SHEET_LIST_PAGE) sheets = await recentSheets(moved);
  }

  for (const { date, url } of sheets) {
    // Loaded only when a sheet is read: most requests are served from the saved copy.
    const { readFirstPage } = await import('./pdf-text.ts');
    const pdf = new Uint8Array(await (await get(url)).arrayBuffer());
    const sheet = parsePriceSheet(await readFirstPage(pdf).catch(() => []));
    if (sheet.refused.length) console.warn(`[Market Bulletin] ${date}: rows left out:`, sheet.refused.join(' ; '));
    const items = sheet.date === date ? sheetItems(sheet) : [];
    if (!items.length) {
      console.warn(`[Market Bulletin] ${date}: sheet not usable (dated ${sheet.date ?? 'nothing'} inside)`);
      continue;
    }
    return {
      source: 'Department of Agricultural Marketing (DAM), daily onion and potato sheet, Dhaka wholesale',
      sourceUrl: url,
      fetchedAt: new Date().toISOString(),
      stale: false,
      bulletinDate: date,
      items,
      ...matchCommodities(items),
      itemCount: items.length,
    };
  }
  throw new Error('No recent price sheet could be read');
};

/**
 * Fetch the bulletin, retrying once with a fresh connection when the first
 * attempt failed early enough to leave time for it.
 */
const fetchBulletin = async (budgetMs: number): Promise<BulletinPayload> => {
  const deadline = Date.now() + budgetMs;
  try {
    return await fetchBulletinOnce(budgetMs);
  } catch (firstError: any) {
    const left = deadline - Date.now() - RETRY_DELAY_MS;
    console.warn('[Market Bulletin] first attempt failed:', firstError?.message || firstError);
    if (left < MIN_RETRY_MS) throw firstError;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return await fetchBulletinOnce(left);
  }
};

/** The fetch that is currently running, if any. */
let inFlight: Promise<BulletinPayload> | null = null;

/** The background refresh that is currently running, if any. */
let refreshing: Promise<void> | null = null;

/**
 * Fetch the bulletin — but only one request to the government site at a
 * time.
 *
 * Several farmers opening the app at once must not turn into several
 * simultaneous requests to a government server that is already slow; they
 * all wait for the one fetch and share its answer. A bulletin that arrives
 * is remembered and saved for everybody else before it is returned.
 */
export const loadMarketBulletin = async (
  { budgetMs = REQUEST_BUDGET_MS }: { budgetMs?: number } = {}
): Promise<BulletinPayload> => {
  if (priceSource.paused) throw new PriceSourcePausedError();
  if (!inFlight) {
    inFlight = fetchBulletin(budgetMs)
      .then(async (payload) => {
        rememberMarketBulletin(payload);
        // Only a page with prices the app knows may replace the last good copy.
        if (payload.matched.some((entry) => entry.found)) {
          await saveStoredBulletin({
            source: payload.source,
            sourceUrl: payload.sourceUrl,
            fetchedAt: payload.fetchedAt,
            bulletinDate: payload.bulletinDate ?? null,
            items: payload.items,
          });
        }
        return payload;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
};

/** A saved copy as the payload the app reads, matched with today's rules. */
const payloadFromStored = (stored: StoredBulletin, stale: boolean): BulletinPayload => ({
  ...stored,
  stale,
  ...matchCommodities(stored.items),
  itemCount: stored.items.length,
});

/** The saved bulletin when it is still worth showing, marked by its real age; else null. */
export const getStoredMarketBulletin = async (): Promise<BulletinPayload | null> => {
  if (priceSource.paused) return null;
  const stored = await readStoredBulletin();
  if (!stored) return null;
  const age = Date.now() - Date.parse(stored.fetchedAt);
  if (age >= STORED_MAX_MS) return null;
  return payloadFromStored(stored, age >= STORED_FRESH_MS);
};

/**
 * The bulletin for anybody who asks: this instance's memory, else the saved
 * copy, else the source. An old copy is served at once, marked stale, while
 * `keepAlive` is handed the refresh so the platform can finish it. Throws
 * only when there is no real bulletin to show at all.
 */
export const getMarketBulletin = async (
  keepAlive?: (refresh: Promise<void>) => void
): Promise<{ payload: BulletinPayload; cached: boolean }> => {
  if (priceSource.paused) throw new PriceSourcePausedError();
  const fresh = getFreshMarketBulletin();
  if (fresh) return { payload: fresh, cached: true };

  const stored = await getStoredMarketBulletin();
  if (stored && !stored.stale) {
    rememberMarketBulletin(stored);
    return { payload: stored, cached: true };
  }

  // Whichever old copy was read from the source last.
  const memory = getStaleMarketBulletin();
  const old = stored && memory ? (stored.fetchedAt > memory.fetchedAt ? stored : memory) : stored ?? memory;
  if (old) {
    const refresh = refreshMarketBulletinInBackground();
    keepAlive?.(refresh);
    return { payload: old, cached: true };
  }

  return { payload: await loadMarketBulletin(), cached: false };
};

/**
 * The cached bulletin if it is still fresh (inside the TTL).
 */
export const getFreshMarketBulletin = (): BulletinPayload | null => {
  if (!cache) return null;
  if (Date.now() - cache.fetchedAt >= CACHE_TTL_MS) return null;
  return { ...cache.payload, stale: false };
};

/**
 * The cached bulletin if it is old but still usable (inside the stale window).
 *
 * This is what gets served while a refresh is running: the farmer sees the
 * last published prices straight away instead of waiting on a government
 * server that can take fourteen seconds.
 */
export const getStaleMarketBulletin = (): BulletinPayload | null => {
  if (!cache) return null;
  if (Date.now() - cache.fetchedAt >= STALE_MAX_MS) return null;
  return { ...cache.payload, stale: true };
};

/**
 * Refresh the cached bulletin, best effort.
 *
 * The caller has already been served, so a failure here is not the farmer's
 * problem: the next request tries again.
 */
export const refreshMarketBulletinInBackground = (): Promise<void> => {
  // One background refresh at a time: every request that finds a stale cache
  // calls this, and they must not pile up.
  if (refreshing) return refreshing;
  refreshing = loadMarketBulletin()
    .then(() => undefined)
    .catch((error: any) => {
      console.warn('[Market Bulletin] background refresh failed:', error?.message || error);
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
};

/** Remember a bulletin for the cache window. */
export const rememberMarketBulletin = (payload: BulletinPayload): void => {
  cache = { payload, fetchedAt: Date.now() };
};

/** Forget the cached bulletin and any running refresh (for tests). */
export const resetMarketBulletinCacheForTests = (): void => {
  cache = null;
  inFlight = null;
  refreshing = null;
};
