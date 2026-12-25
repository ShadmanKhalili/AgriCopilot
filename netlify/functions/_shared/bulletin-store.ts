/**
 * The last real price bulletin, kept between requests in Netlify Blobs.
 *
 * The government site often needs more than ten seconds to answer, and a
 * serverless function forgets its memory between visits. So the hourly
 * `price-refresh.ts` job (and any request that did reach the source) saves
 * the bulletin here, and every farmer is served from this copy.
 *
 * Netlify Blobs needs no key or setup: the platform signs functions in by
 * itself. Outside Netlify (local dev, tests) there is no store; reads answer
 * null and saves answer false, and the caller goes to the source instead.
 *
 * Only what the government page said is stored, with the time it was read.
 * Nothing here ever makes up or adjusts a price.
 */

import { getStore } from '@netlify/blobs';
import type { BulletinItem } from './market-prices.ts';

export interface StoredBulletin {
  source: string;
  sourceUrl: string;
  /** When the page was read, ISO 8601. */
  fetchedAt: string;
  /** The day the page itself printed, or null. */
  bulletinDate: string | null;
  items: BulletinItem[];
}

/** v2: v1 held the frozen 2023 list. */
const KEY = 'latest-v2';

/** A slow store must not hold up a farmer: give up and go to the source. */
const STORE_TIMEOUT_MS = 3_000;

/**
 * A site-wide store is shared with deploy previews. Unreviewed preview code
 * must never write prices that the live site then shows, so previews get
 * their own store.
 */
const storeName = (): string => {
  const context = (globalThis as any).Netlify?.context?.deploy?.context;
  return context === 'production' ? 'market-bulletin' : 'market-bulletin-preview';
};

const withTimeout = async <T,>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('store timed out')), STORE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const isItem = (item: any): item is BulletinItem =>
  !!item &&
  typeof item.name === 'string' &&
  item.name.length > 0 &&
  Number.isFinite(item.low) &&
  Number.isFinite(item.high) &&
  item.low > 0 &&
  item.high >= item.low;

/** A stored value as a bulletin, or null when it is not one we can trust. */
export const readableBulletin = (value: any, now: number = Date.now()): StoredBulletin | null => {
  const at = Date.parse(value?.fetchedAt);
  // A copy "from the future" has a wrong clock behind it: its age is unknown.
  if (!Number.isFinite(at) || at > now + 5 * 60 * 1000) return null;
  const items = Array.isArray(value.items) ? value.items.filter(isItem) : [];
  if (!items.length || typeof value.source !== 'string' || typeof value.sourceUrl !== 'string') return null;
  return {
    source: value.source,
    sourceUrl: value.sourceUrl,
    fetchedAt: value.fetchedAt,
    bulletinDate: typeof value.bulletinDate === 'string' ? value.bulletinDate : null,
    items,
  };
};

const quiet = (error: any): boolean => error?.name === 'MissingBlobsEnvironmentError';

/** A saved value, checked by `readable`; null when there is none or it is not usable. Never throws. */
export const readSaved = async <T,>(key: string, readable: (value: any) => T | null): Promise<T | null> => {
  try {
    return readable(await withTimeout(getStore(storeName()).get(key, { type: 'json' })));
  } catch (error: any) {
    if (!quiet(error)) console.warn('[Bulletin Store] could not read the saved prices:', error?.message || error);
    return null;
  }
};

/** The last saved bulletin, or null. Never throws. */
export const readStoredBulletin = (): Promise<StoredBulletin | null> => readSaved(KEY, readableBulletin);

/** Save a bulletin that was just read from the source. Never throws. */
export const saveStoredBulletin = async (bulletin: StoredBulletin): Promise<boolean> =>
  !!readableBulletin(bulletin) && writeSaved(KEY, bulletin);

/** Save a value. Never throws. */
export const writeSaved = async (key: string, value: unknown): Promise<boolean> => {
  try {
    await withTimeout(getStore(storeName()).setJSON(key, value));
    return true;
  } catch (error: any) {
    if (!quiet(error)) console.warn('[Bulletin Store] could not save the prices:', error?.message || error);
    return false;
  }
};
