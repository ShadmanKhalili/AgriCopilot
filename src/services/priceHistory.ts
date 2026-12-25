/**
 * Phase 14 B: the stored government bulletin days (`priceHistory/{date}`),
 * read by the app for the "কখন বেচবেন?" card.
 *
 * The server writes one day at a time (`price-snapshot`); this reads the last
 * PRICE_HISTORY_READ_DAYS days, newest first. Cached on the device like the
 * bulletin: a fresh copy is reused for a few hours (the history changes once a
 * day), and when Firestore cannot be reached the last copy is shown instead.
 * Never throws.
 */

import { auth } from '../firebase';
import { safeStorage } from '../utils/security';
import {
  PRICE_HISTORY_COLLECTION,
  PRICE_HISTORY_READ_DAYS,
  type PriceHistoryDoc,
  type PriceHistoryItem,
} from '../../netlify/functions/_shared/price-trend';

import { priceSource } from '../../netlify/functions/_shared/price-source';

export type { PriceHistoryDoc };

/** v2: v1 copies hold days from the frozen 2023 list. */
const CACHE_KEY = 'agri.priceHistory.v2';
/** Reuse a read for this long before asking Firestore again. */
const FRESH_MS = 3 * 60 * 60 * 1000;
/** Do not show a device copy older than this. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

interface CachedHistory {
  readAt: number;
  days: PriceHistoryDoc[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** One stored document as a clean day, or null. */
const cleanDay = (id: string, data: any): PriceHistoryDoc | null => {
  if (!DATE_RE.test(id) || !data || typeof data.items !== 'object' || data.items === null) return null;
  // A day the list did not date itself came from the frozen 2023 page (price-source.ts).
  if (data.dateSource !== 'bulletin') return null;
  const items: Record<string, PriceHistoryItem> = {};
  for (const [key, raw] of Object.entries<any>(data.items)) {
    const low = Number(raw?.low);
    const high = Number(raw?.high);
    if (!(Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low)) continue;
    items[key] = {
      low,
      high,
      unit: typeof raw?.unit === 'string' ? raw.unit : 'kg',
      ...(typeof raw?.line === 'string' ? { line: raw.line } : {}),
    };
  }
  return {
    date: id,
    dateSource: 'bulletin',
    items,
    fetchedAt: typeof data.fetchedAt === 'string' ? data.fetchedAt : undefined,
  };
};

const readCache = (): CachedHistory | null => {
  const cached = safeStorage.getItem<CachedHistory | null>(CACHE_KEY, null);
  if (!cached || !Array.isArray(cached.days) || !Number.isFinite(cached.readAt)) return null;
  if (Date.now() - cached.readAt > MAX_AGE_MS) return null;
  return cached;
};

let inFlight: Promise<PriceHistoryDoc[] | null> | null = null;

/**
 * The last stored days, newest first; null when nothing could be read and
 * nothing is cached. An empty array means the server has stored no days yet.
 */
export const fetchPriceHistory = async (): Promise<PriceHistoryDoc[] | null> => {
  if (priceSource.paused) return null;
  const cached = readCache();
  if (cached && Date.now() - cached.readAt < FRESH_MS) return cached.days;
  if (!auth.currentUser) return cached?.days ?? null;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      // Loaded on demand so the database library stays out of the first load.
      const [{ collection, documentId, getDocs, limit, orderBy, query }, { db }] = await Promise.all([
        import('firebase/firestore'),
        import('../firestore'),
      ]);
      const snapshot = await getDocs(
        query(collection(db, PRICE_HISTORY_COLLECTION), orderBy(documentId(), 'desc'), limit(PRICE_HISTORY_READ_DAYS))
      );
      const days = snapshot.docs
        .map((d) => cleanDay(d.id, d.data()))
        .filter((d): d is PriceHistoryDoc => d !== null);
      try {
        safeStorage.setItem(CACHE_KEY, { readAt: Date.now(), days } satisfies CachedHistory);
      } catch {
        // Storage may be full or off; the read still counts.
      }
      return days;
    } catch (error) {
      console.warn('[PriceHistory] could not read the price history:', error);
      return cached?.days ?? null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
};
