/**
 * Today's shop prices of chilli, tomato and brinjal in the eight divisional
 * cities, from the Department of Agricultural Marketing's daily sheets.
 *
 * Fully automatic and without AI: `shop-price-refresh.ts` runs this through the
 * day. Each run reads one small page, the list of sheets, and opens only the
 * sheets it has not opened before. On most runs that is none; when a new day is
 * posted it is eight short PDFs.
 */

import { damFetch, DAM_MAX_BYTES, DAM_SHEET_FILE } from './dam-fetch.ts';
import { readSaved, writeSaved } from './bulletin-store.ts';
import { DIVISION_IDS, type DivisionId } from './divisions.ts';
import { dhakaDay } from './price-history.ts';
import { CURRENT_PRICE_PAGE, isRecentPriceDay, PriceSourcePausedError, priceSource } from './price-source.ts';
import { readTextWithLimit } from './safe-url.ts';
import { SHOP_CROPS, type ShopCrop, type ShopDivisions, type ShopPrice } from './shop-crops.ts';
import { parseShopSheet, parseShopSheetList } from './shop-sheet.ts';

interface SavedShopPrices {
  /** When the list of sheets was last read, ISO 8601. */
  checkedAt: string;
  divisions: ShopDivisions;
  /** Sheets opened and found unusable, so they are not opened again. */
  unusable: string[];
}

export interface ShopPricesPayload {
  /** The department's page with all the sheets. */
  page: string;
  checkedAt: string;
  divisions: ShopDivisions;
}

const KEY = 'shop-prices-v1';
/** How long this instance answers from memory. */
const MEMORY_MS = 10 * 60 * 1000;
/** The job rests at night, so a copy may be this old before a request starts a read itself. */
const CHECK_AGAIN_MS = 14 * 60 * 60 * 1000;
const AT_ONCE = 4;
/** The sheets run to two or three pages; the vegetables are on the first or second. */
const MAX_PAGES = 3;
/** Over 96 sheets no city was further than 2.1 times from the middle; three times is a misprint. */
const MAX_TIMES_FROM_MIDDLE = 3;

const isPrice = (p: any): p is ShopPrice => Number.isFinite(p?.low) && Number.isFinite(p?.high) && p.low > 0 && p.high >= p.low;

const readable = (value: any): SavedShopPrices | null => {
  if (!value || !Number.isFinite(Date.parse(value.checkedAt))) return null;
  const divisions: ShopDivisions = {};
  for (const id of DIVISION_IDS) {
    const day = value.divisions?.[id];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day?.date ?? '') || !DAM_SHEET_FILE.test(day?.url ?? '')) continue;
    const prices = Object.fromEntries(SHOP_CROPS.filter((c) => isPrice(day.prices?.[c])).map((c) => [c, day.prices[c]]));
    divisions[id] = { date: day.date, url: day.url, prices };
  }
  const unusable = Array.isArray(value.unusable) ? value.unusable.filter((u: unknown) => typeof u === 'string') : [];
  return { checkedAt: value.checkedAt, divisions, unusable };
};

/** What may be shown: recent sheets only, without a price far from every other city's. */
export const showableDivisions = (divisions: ShopDivisions, today: string): ShopDivisions => {
  const recent = DIVISION_IDS.flatMap((id) => {
    const day = divisions[id];
    return day && isRecentPriceDay(day.date, today) ? [{ id, day }] : [];
  });
  const middle = (p: ShopPrice) => (p.low + p.high) / 2;
  const usual = (crop: ShopCrop): number | null => {
    const all = recent.flatMap(({ day }) => (day.prices[crop] ? [middle(day.prices[crop]!)] : [])).sort((a, b) => a - b);
    return all.length >= 4 ? (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2 : null;
  };
  const usuals = Object.fromEntries(SHOP_CROPS.map((c) => [c, usual(c)]));
  const plausible = (crop: ShopCrop, p: ShopPrice) => {
    const u = usuals[crop];
    return u === null || (middle(p) <= u * MAX_TIMES_FROM_MIDDLE && middle(p) * MAX_TIMES_FROM_MIDDLE >= u);
  };
  return Object.fromEntries(
    recent.map(({ id, day }) => [
      id,
      { ...day, prices: Object.fromEntries(Object.entries(day.prices).filter(([c, p]) => plausible(c as ShopCrop, p!))) },
    ])
  );
};

let memory: { saved: SavedShopPrices; at: number } | null = null;
let running: Promise<{ saved: SavedShopPrices; opened: number }> | null = null;

const refresh = async (budgetMs: number): Promise<{ saved: SavedShopPrices; opened: number }> => {
  const signal = AbortSignal.timeout(budgetMs);
  const before = memory?.saved ?? (await readSaved(KEY, readable));
  const today = dhakaDay(new Date());
  const html = await readTextWithLimit(await damFetch(CURRENT_PRICE_PAGE, budgetMs, signal), DAM_MAX_BYTES);
  const days = parseShopSheetList(html).filter((d) => isRecentPriceDay(d.date, today));
  if (!days.length) throw new Error('No recent shop price sheet on the list');

  const divisions: ShopDivisions = { ...before?.divisions };
  const unusable = new Set(before?.unusable);
  let opened = 0;
  // Loaded only when there is a new sheet to read.
  let reader: Promise<typeof import('./pdf-text.ts')> | null = null;
  const readDivision = async (id: DivisionId): Promise<void> => {
    for (const { date, urls } of days) {
      const url = urls[id];
      const have = divisions[id];
      if (have && (have.url === url || have.date > date)) return;
      if (!url || unusable.has(url) || !DAM_SHEET_FILE.test(url)) continue;
      reader ??= import('./pdf-text.ts');
      const { readPages } = await reader;
      const pdf = new Uint8Array(await (await damFetch(url, budgetMs, signal)).arrayBuffer());
      opened += 1;
      const pages = await readPages(pdf, MAX_PAGES).catch(() => null);
      if (!pages) {
        // Perhaps cut off on the way: the day before will do, and the next run tries it again.
        console.warn(`[Shop Prices] ${id} ${date}: file could not be opened`);
        continue;
      }
      const sheet = parseShopSheet(pages);
      if (sheet.refused.length) console.warn(`[Shop Prices] ${id} ${date}: left out:`, sheet.refused.join(' ; '));
      if (sheet.date === date && Object.keys(sheet.prices).length) {
        divisions[id] = { date, url, prices: sheet.prices };
        return;
      }
      console.warn(`[Shop Prices] ${id} ${date}: sheet not usable (dated ${sheet.date ?? 'nothing'} inside)`);
      unusable.add(url);
    }
  };
  const queue = [...DIVISION_IDS];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const division = id;
      // One division that fails is tried again on the next run; the others still count.
      await readDivision(division).catch((error: any) => console.warn(`[Shop Prices] ${division}:`, error?.message || error));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));

  const listed = new Set(days.flatMap((d) => Object.values(d.urls)));
  const saved: SavedShopPrices = {
    checkedAt: new Date().toISOString(),
    divisions,
    unusable: [...unusable].filter((url) => listed.has(url)),
  };
  memory = { saved, at: Date.now() };
  await writeSaved(KEY, saved);
  return { saved, opened };
};

/** Read the list, open what is new, save. One run at a time. */
export const refreshShopPrices = (budgetMs: number): Promise<{ saved: SavedShopPrices; opened: number }> => {
  if (priceSource.paused) return Promise.reject(new PriceSourcePausedError());
  running ??= refresh(budgetMs).finally(() => {
    running = null;
  });
  return running;
};

const payload = (saved: SavedShopPrices): ShopPricesPayload => ({
  page: CURRENT_PRICE_PAGE,
  checkedAt: saved.checkedAt,
  divisions: showableDivisions(saved.divisions, dhakaDay(new Date())),
});

/** For anybody who asks: memory, else the saved copy, else the source. */
export const getShopPrices = async (
  budgetMs: number,
  keepAlive?: (work: Promise<void>) => void
): Promise<ShopPricesPayload> => {
  if (priceSource.paused) throw new PriceSourcePausedError();
  if (memory && Date.now() - memory.at < MEMORY_MS) return payload(memory.saved);
  const saved = await readSaved(KEY, readable);
  if (!saved) return payload((await refreshShopPrices(budgetMs)).saved);
  memory = { saved, at: Date.now() };
  if (Date.now() - Date.parse(saved.checkedAt) > CHECK_AGAIN_MS) {
    keepAlive?.(refreshShopPrices(budgetMs).then(() => undefined, (error) => console.warn('[Shop Prices] refresh failed:', error?.message || error)));
  }
  return payload(saved);
};

export const resetShopPricesForTests = (): void => {
  memory = null;
  running = null;
};
