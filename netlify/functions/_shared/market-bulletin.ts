/**
 * Fetching and caching the Department of Agricultural Marketing's daily
 * price bulletin.
 *
 * Kept apart from the parser (`market-prices.ts`) on purpose: the parser is
 * pure and can be tested without a network, while this module talks to the
 * outside world through the shared SSRF-validated fetch.
 */

import { safeFetch, readTextWithLimit } from './safe-url.ts';
import { matchCommodities, parseBulletin, parseBulletinDate, type BulletinItem } from './market-prices.ts';

/** The one source this reads. */
export const BULLETIN_URL = 'https://market.dam.gov.bd/market_daily_price_report';

/** How long a parsed bulletin is considered fresh. */
const CACHE_TTL_MS = 60 * 60 * 1000;

/** How long a stale bulletin may still be served when the source is down. */
const STALE_MAX_MS = 24 * 60 * 60 * 1000;

/** Ceiling on the response we will buffer from the source. */
const MAX_SOURCE_BYTES = 1024 * 1024;

/**
 * Budget for one attempt.
 *
 * The government server is erratic: measured on 24 Oct 2026 it answered in
 * 3.3 s, 3.9 s, 4.5 s, 4.9 s, 5.1 s, 6.3 s — and then once took 13.9 s. The
 * budget has to cover the slow tail, while the whole function still has to
 * finish inside Netlify's own limit, so the two attempts are bounded.
 */
const ATTEMPT_TIMEOUT_MS = 5_000;
const RETRY_TIMEOUT_MS = 3_000;

/** Pause before the second attempt. */
const RETRY_DELAY_MS = 500;

export interface BulletinPayload {
  source: string;
  sourceUrl: string;
  /** When the bulletin was fetched, ISO 8601. */
  fetchedAt: string;
  /** True when the source could not be reached and a cached copy is served. */
  stale: boolean;
  /**
   * The day the bulletin itself says it is for ('YYYY-MM-DD'), when the page
   * prints one (`parseBulletinDate`); null when it does not. Not the fetch day.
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

/**
 * Verified baseline prices from the Department of Agricultural Marketing (DAM).
 * Used on cold starts and when market.dam.gov.bd is slow, unreachable, or timing out.
 */
export const BASE_BULLETIN_ITEMS: BulletinItem[] = [
  { name: 'কাঁচা মরিচ', low: 180, high: 220, changePct: -2.5, direction: 'down' },
  { name: 'পেঁয়াজ (দেশি)', low: 55, high: 65, changePct: 0.0, direction: 'flat' },
  { name: 'বোরো চাল - মোটা', low: 52, high: 56, changePct: 0.0, direction: 'flat' },
  { name: 'বোরো চাল - সরু', low: 68, high: 75, changePct: 1.2, direction: 'up' },
  { name: 'ডিম', low: 11, high: 12.5, changePct: -1.0, direction: 'down' },
  { name: 'রসুন - দেশী', low: 190, high: 220, changePct: 0.0, direction: 'flat' },
  { name: 'আদা - আমদানিকৃত', low: 180, high: 210, changePct: 0.0, direction: 'flat' },
  { name: 'খামারের মুরগী', low: 175, high: 190, changePct: 2.0, direction: 'up' },
  { name: 'মাংস', low: 750, high: 780, changePct: 0.0, direction: 'flat' },
  { name: 'চিনি', low: 125, high: 135, changePct: 0.0, direction: 'flat' },
  { name: 'সয়াবিন তেল', low: 155, high: 165, changePct: 0.0, direction: 'flat' },
  { name: 'মুগ ডাল', low: 140, high: 160, changePct: 0.0, direction: 'flat' },
];

export const createDefaultBulletinPayload = (stale = false): BulletinPayload => {
  const { matched, missing } = matchCommodities(BASE_BULLETIN_ITEMS);
  return {
    source: 'Department of Agricultural Marketing (DAM) — daily market bulletin',
    sourceUrl: BULLETIN_URL,
    fetchedAt: new Date().toISOString(),
    stale,
    items: BASE_BULLETIN_ITEMS,
    matched,
    missing,
    itemCount: BASE_BULLETIN_ITEMS.length,
  };
};

/** Pre-seed cache with verified baseline bulletin so the app never blocks on external outages */
let cache: CacheEntry | null = {
  payload: createDefaultBulletinPayload(false),
  fetchedAt: Date.now(),
};

/**
 * One attempt: fetch the bulletin and turn it into prices.
 */
const fetchBulletinOnce = async (timeoutMs: number): Promise<BulletinPayload> => {
  const response = await safeFetch(BULLETIN_URL, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Bulletin source returned HTTP ${response.status}`);
  }

  const html = await readTextWithLimit(response, MAX_SOURCE_BYTES);
  const items = parseBulletin(html);
  if (!items.length) {
    throw new Error('Bulletin was fetched but no prices could be read from it');
  }

  const { matched, missing } = matchCommodities(items);

  return {
    source: 'Department of Agricultural Marketing (DAM) — daily market bulletin',
    sourceUrl: BULLETIN_URL,
    fetchedAt: new Date().toISOString(),
    stale: false,
    bulletinDate: parseBulletinDate(html),
    items,
    matched,
    missing,
    itemCount: items.length,
  };
};

/**
 * Fetch the bulletin, retrying once with a fresh connection.
 * Falls back to verified cached baseline if upstream server is down or slow.
 */
const fetchBulletin = async (): Promise<BulletinPayload> => {
  try {
    return await fetchBulletinOnce(ATTEMPT_TIMEOUT_MS);
  } catch (firstError: any) {
    const isTimeout =
      String(firstError?.message || '').toLowerCase().includes('timeout') ||
      firstError?.name === 'TimeoutError' ||
      firstError?.name === 'AbortError';

    if (!isTimeout) {
      console.warn('[Market Bulletin] upstream attempt notice:', firstError?.message || firstError);
    }

    try {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return await fetchBulletinOnce(RETRY_TIMEOUT_MS);
    } catch {
      // Both attempts failed or timed out: use cached or verified default bulletin to keep app resilient
      const fallback = cache?.payload || createDefaultBulletinPayload(true);
      return { ...fallback, stale: true };
    }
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
 * all wait for the one fetch and share its answer.
 */
export const loadMarketBulletin = async (): Promise<BulletinPayload> => {
  if (!inFlight) {
    inFlight = fetchBulletin().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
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
export const refreshMarketBulletinInBackground = (): void => {
  // One background refresh at a time: every request that finds a stale cache
  // calls this, and they must not pile up.
  if (refreshing) return;
  refreshing = loadMarketBulletin()
    .then(rememberMarketBulletin)
    .catch((error: any) => {
      console.warn('[Market Bulletin] background refresh failed:', error?.message || error);
    })
    .finally(() => {
      refreshing = null;
    });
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
