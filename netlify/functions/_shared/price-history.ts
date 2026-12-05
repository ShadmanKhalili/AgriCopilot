/**
 * Phase 14 B: the daily price snapshot (docs/PHASE14_MONEY_COACH_SPEC.md, B).
 *
 * Once a day the scheduled function `price-snapshot.ts` fetches the DAM
 * bulletin (the same fetch and parser as `/api/market-prices`, through
 * `loadMarketBulletin`) and stores the prices of the commodities the app knows
 * in `priceHistory/{YYYY-MM-DD}`:
 *
 *   { date, dateSource, items: { [commodityId]: { low, high, unit } }, fetchedAt, source }
 *
 * ── Which day ─────────────────────────────────────────────────────────────
 * The bulletin's own date (`parseBulletinDate`) when the page prints one.
 * As measured on 1 Dec 2026 it prints none, so skipping "date unknown" days
 * would store nothing at all. Then the Dhaka day of the fetch is used
 * (`dateSource: 'fetch'`), and the day is skipped when every price equals the
 * last stored day: an unchanged page (a Friday or holiday) is the previous
 * bulletin, not a new day of prices.
 *
 * ── Rules ──────────────────────────────────────────────────────────────────
 * One document a day, created with `currentDocument.exists=false`, so a
 * second run never overwrites a stored day. Days older than RETENTION_DAYS
 * are deleted (at most PRUNE_BATCH a run), which keeps the collection at or
 * under 400 documents. Never throws: every failure is a status.
 */

import { firestoreDocumentName, fromFirestoreDocument, toFirestoreValue } from './service-account.ts';
import type { BulletinItem } from './market-prices.ts';
import { PRICE_HISTORY_COLLECTION, type PriceHistoryItem } from './price-trend.ts';

export type AdminFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** What the snapshot needs from a bulletin (a subset of `BulletinPayload`). */
export interface SnapshotBulletin {
  bulletinDate?: string | null;
  fetchedAt: string;
  matched: Array<{ id: string; found: boolean; item: BulletinItem | null }>;
}

export interface SnapshotDeps {
  loadBulletin: () => Promise<SnapshotBulletin>;
  adminFetch: AdminFetch;
  now: () => Date;
}

export type SnapshotStatus =
  | 'saved'
  /** This day is already stored. */
  | 'duplicate'
  /** No date on the page and every price equals the last stored day. */
  | 'unchanged'
  | 'fetch_failed'
  | 'no_items'
  | 'read_failed'
  | 'write_failed';

export interface SnapshotResult {
  status: SnapshotStatus;
  date: string | null;
  dateSource: 'bulletin' | 'fetch' | null;
  items: number;
  pruned: number;
}

/** Keep this many days; one document a day at most, so never more than 400 documents. */
export const RETENTION_DAYS = 400;
const PRUNE_BATCH = 20;

/**
 * Units as the bulletin prices them. Everything is per kg except eggs, which
 * DAM prices per hali (4 eggs).
 */
const UNIT_BY_COMMODITY: Record<string, string> = { dhaka_egg: 'hali' };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' in Dhaka (UTC+6, no daylight saving). */
export const dhakaDay = (date: Date): string => new Date(date.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);

const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The matched commodities as stored items. Missing, bad or backwards prices are left out. */
export const snapshotItems = (matched: SnapshotBulletin['matched']): Record<string, PriceHistoryItem> => {
  const items: Record<string, PriceHistoryItem> = {};
  for (const entry of Array.isArray(matched) ? matched : []) {
    const item = entry?.item;
    if (!entry?.found || !item || !/^[a-z0-9_]{1,40}$/.test(String(entry.id))) continue;
    const { low, high } = item;
    if (!(Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low)) continue;
    items[entry.id] = { low, high, unit: UNIT_BY_COMMODITY[entry.id] ?? 'kg' };
  }
  return items;
};

/**
 * The day to store under: the bulletin's own date when it is a real day not
 * after today (Dhaka), else today (Dhaka) from the fetch.
 */
export const snapshotDay = (
  bulletinDate: string | null | undefined,
  now: Date
): { date: string; dateSource: 'bulletin' | 'fetch' } => {
  const today = dhakaDay(now);
  if (typeof bulletinDate === 'string' && DATE_RE.test(bulletinDate) && bulletinDate <= today) {
    return { date: bulletinDate, dateSource: 'bulletin' };
  }
  return { date: today, dateSource: 'fetch' };
};

/** True when both days carry the same commodities at the same low and high. */
export const sameItems = (
  a: Record<string, PriceHistoryItem> | null | undefined,
  b: Record<string, PriceHistoryItem>
): boolean => {
  if (!a || typeof a !== 'object') return false;
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length || keysA.some((key, i) => key !== keysB[i])) return false;
  return keysB.every((key) => Number(a[key]?.low) === b[key].low && Number(a[key]?.high) === b[key].high);
};

/** The newest stored day, or null when there is none. Throws when it cannot be read. */
const readLatest = async (adminFetch: AdminFetch): Promise<{ date: string; items: Record<string, PriceHistoryItem> } | null> => {
  const response = await adminFetch('/documents:runQuery', {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: PRICE_HISTORY_COLLECTION }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'DESCENDING' }],
        limit: 1,
      },
    }),
  });
  if (!response.ok) throw new Error(`latest_${response.status}`);
  const rows: any = await response.json();
  const row = Array.isArray(rows) ? rows.find((r) => typeof r?.document?.name === 'string') : null;
  if (!row) return null;
  const data = fromFirestoreDocument(row.document);
  const date = String(row.document.name).split('/').pop() || '';
  return { date, items: (data.items as Record<string, PriceHistoryItem>) ?? {} };
};

/** Delete days older than RETENTION_DAYS (at most PRUNE_BATCH). Returns how many were deleted. */
const pruneOld = async (adminFetch: AdminFetch, today: string): Promise<number> => {
  const cutoff = addDays(today, -RETENTION_DAYS);
  const response = await adminFetch('/documents:runQuery', {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: PRICE_HISTORY_COLLECTION }],
        select: { fields: [{ fieldPath: '__name__' }] },
        where: {
          fieldFilter: {
            field: { fieldPath: '__name__' },
            op: 'LESS_THAN_OR_EQUAL',
            value: { referenceValue: firestoreDocumentName(`${PRICE_HISTORY_COLLECTION}/${cutoff}`) },
          },
        },
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: PRUNE_BATCH,
      },
    }),
  });
  if (!response.ok) throw new Error(`prune_query_${response.status}`);
  const rows: any = await response.json();
  let deleted = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = row?.document?.name;
    if (typeof name !== 'string') continue;
    const id = name.split('/').pop() || '';
    if (!DATE_RE.test(id) || id > cutoff) continue;
    const del = await adminFetch(`/documents/${PRICE_HISTORY_COLLECTION}/${id}`, { method: 'DELETE' });
    if (del.ok) deleted += 1;
  }
  return deleted;
};

/**
 * Fetch today's bulletin and store it once. Never throws.
 */
export const runPriceSnapshot = async (deps: SnapshotDeps): Promise<SnapshotResult> => {
  const result: SnapshotResult = { status: 'fetch_failed', date: null, dateSource: null, items: 0, pruned: 0 };
  try {
    let bulletin: SnapshotBulletin;
    try {
      bulletin = await deps.loadBulletin();
    } catch (error: any) {
      console.warn('[price-snapshot] bulletin could not be fetched:', error?.message || error);
      return result;
    }

    const items = snapshotItems(bulletin?.matched);
    result.items = Object.keys(items).length;
    if (!result.items) {
      console.warn('[price-snapshot] the bulletin carried none of the known commodities');
      return { ...result, status: 'no_items' };
    }

    const now = deps.now();
    const { date, dateSource } = snapshotDay(bulletin.bulletinDate, now);
    result.date = date;
    result.dateSource = dateSource;

    let latest: Awaited<ReturnType<typeof readLatest>>;
    try {
      latest = await readLatest(deps.adminFetch);
    } catch (error: any) {
      // Without the last day an undated page cannot be told apart from yesterday's.
      if (dateSource === 'fetch') {
        console.warn('[price-snapshot] last stored day could not be read:', error?.message || error);
        return { ...result, status: 'read_failed' };
      }
      latest = null;
    }

    if (latest?.date === date) return { ...result, status: 'duplicate' };
    if (dateSource === 'fetch' && latest && sameItems(latest.items, items)) {
      return { ...result, status: 'unchanged' };
    }

    const fetchedAt = typeof bulletin.fetchedAt === 'string' && bulletin.fetchedAt ? bulletin.fetchedAt : now.toISOString();
    const write = await deps.adminFetch(
      `/documents/${PRICE_HISTORY_COLLECTION}/${date}?currentDocument.exists=false`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          fields: {
            date: toFirestoreValue(date),
            dateSource: toFirestoreValue(dateSource),
            items: toFirestoreValue(items),
            fetchedAt: toFirestoreValue(fetchedAt),
            source: toFirestoreValue('dam_bulletin'),
          },
        }),
      }
    );
    if (!write.ok) {
      // 409 ALREADY_EXISTS (or 400 FAILED_PRECONDITION): another run stored this day first.
      const body = write.status === 400 ? await write.text().catch(() => '') : '';
      if (write.status === 409 || /FAILED_PRECONDITION|ALREADY_EXISTS/.test(body)) {
        return { ...result, status: 'duplicate' };
      }
      console.warn(`[price-snapshot] write failed: HTTP ${write.status}`);
      return { ...result, status: 'write_failed' };
    }

    result.status = 'saved';
    try {
      result.pruned = await pruneOld(deps.adminFetch, dhakaDay(now));
    } catch (error: any) {
      console.warn('[price-snapshot] old days could not be pruned:', error?.message || error);
    }
    return result;
  } catch (error: any) {
    console.warn('[price-snapshot] unexpected failure:', error?.message || error);
    return { ...result, status: result.date ? 'write_failed' : 'fetch_failed' };
  }
};
