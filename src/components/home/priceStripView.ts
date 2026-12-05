/**
 * Phase 15 (1): what the small price strip on Home shows.
 *
 * Pure: no React, no network. Only lines the government bulletin actually
 * carries are shown; nothing is invented. The farmer's main crop comes first
 * when the bulletin lists it (rice for a paddy grower), then fixed staples
 * (rice, onion, potato) when listed, up to MAX_ITEMS. A trend arrow is given
 * only when the stored price history has enough days (`priceTrend`).
 */

import type { OfficialBulletin } from '../../services/marketPrices';
import {
  commodityForCrop,
  historyPoints,
  priceTrend,
  type PriceHistoryDoc,
} from '../../../netlify/functions/_shared/price-trend';
import toBn from '../../utils/banglaNum';

export const PRICE_STRIP_MAX_ITEMS = 3;

/** Staples, in order, shown after the main crop when the bulletin lists them. */
export const PRICE_STRIP_STAPLES = ['dinajpur_rice', 'faridpur_onion', 'munshiganj_potato'] as const;

export type StripTrend = 'up' | 'down' | 'flat';

export interface PriceStripItem {
  /** Commodity id in the bulletin. */
  id: string;
  /** The name as the bulletin prints it (Bangla). */
  nameBn: string;
  /** English label. */
  nameEn: string;
  low: number;
  high: number;
  /** True for the farmer's main crop (or its related line, e.g. rice for paddy). */
  mainCrop: boolean;
  /** Only when the stored history has enough recent days; otherwise null (no arrow). */
  trend: StripTrend | null;
  /** Which window the trend covers, when there is one. */
  trendPeriod: '14d' | '30d' | null;
}

export interface PriceStripView {
  items: PriceStripItem[];
  /** The bulletin's own date ('YYYY-MM-DD'), or null when the bulletin prints none. */
  bulletinDate: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Short names for a small strip; anything else uses the bulletin's own name. */
const SHORT_NAMES: Record<string, { bn: string; en: string }> = {
  dinajpur_rice: { bn: 'মোটা চাল', en: 'Coarse rice' },
  faridpur_onion: { bn: 'দেশি পেঁয়াজ', en: 'Deshi onion' },
  pabna_chili: { bn: 'কাঁচা মরিচ', en: 'Green chilli' },
  munshiganj_potato: { bn: 'আলু', en: 'Potato' },
};

const trendFor = (
  history: PriceHistoryDoc[] | null | undefined,
  commodity: string,
  today: string
): { trend: StripTrend | null; trendPeriod: '14d' | '30d' | null } => {
  if (!history || !history.length) return { trend: null, trendPeriod: null };
  const result = priceTrend(historyPoints(history, commodity), today);
  if (!result.enoughData || result.stale || result.direction === 'unknown') return { trend: null, trendPeriod: null };
  const trendPeriod = result.change14d !== null ? '14d' : result.change30d !== null ? '30d' : null;
  if (!trendPeriod) return { trend: null, trendPeriod: null };
  return { trend: result.direction, trendPeriod };
};

/**
 * The strip's items. Returns null when there is nothing honest to show (no
 * bulletin, or none of the chosen lines listed), so the strip hides itself.
 */
export const buildPriceStrip = ({
  bulletin,
  mainCrop,
  history,
  today,
}: {
  bulletin: OfficialBulletin | null | undefined;
  mainCrop: string | null | undefined;
  history?: PriceHistoryDoc[] | null;
  today: string;
}): PriceStripView | null => {
  if (!bulletin || !Array.isArray(bulletin.prices) || !bulletin.prices.length) return null;

  const mainId = commodityForCrop(mainCrop)?.commodity ?? null;
  const order = [...(mainId ? [mainId] : []), ...PRICE_STRIP_STAPLES];
  const seen = new Set<string>();
  const items: PriceStripItem[] = [];

  for (const id of order) {
    if (items.length >= PRICE_STRIP_MAX_ITEMS) break;
    if (seen.has(id)) continue;
    seen.add(id);
    const price = bulletin.prices.find((p) => p.id === id);
    if (!price) continue;
    const { low, high } = price;
    if (!(Number.isFinite(low) && Number.isFinite(high) && low > 0 && high >= low)) continue;
    items.push({
      id,
      nameBn: SHORT_NAMES[id]?.bn ?? (price.name || price.label),
      nameEn: SHORT_NAMES[id]?.en ?? (price.label || price.name),
      low,
      high,
      mainCrop: id === mainId,
      ...trendFor(history, id, today),
    });
  }

  if (!items.length) return null;
  const date = typeof bulletin.bulletinDate === 'string' && DATE_RE.test(bulletin.bulletinDate) ? bulletin.bulletinDate : null;
  return { items, bulletinDate: date };
};

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "সরকারি দর, ৫ ডিসেম্বর" when the bulletin's date is known; otherwise
 * "সর্বশেষ সরকারি দর" with no date (the fetch day is not the bulletin's day).
 */
export const priceStripSourceLine = (bulletinDate: string | null, lang: 'bn' | 'en'): string => {
  if (bulletinDate && DATE_RE.test(bulletinDate)) {
    const month = Number(bulletinDate.slice(5, 7));
    const day = Number(bulletinDate.slice(8, 10));
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return lang === 'bn'
        ? `সরকারি দর, ${toBn(day)} ${BN_MONTHS[month - 1]}`
        : `Government price, ${day} ${EN_MONTHS[month - 1]}`;
    }
  }
  return lang === 'bn' ? 'সর্বশেষ সরকারি দর' : 'Latest government price';
};

/** "৳৫০–৫৫/কেজি" (Bangla numerals) or "Tk 50–55/kg". */
export const priceRangeText = (low: number, high: number, lang: 'bn' | 'en'): string => {
  const lo = Math.round(low);
  const hi = Math.round(high);
  const range = lo === hi ? `${lo}` : `${lo}–${hi}`;
  return lang === 'bn' ? `৳${toBn(range)}/কেজি` : `Tk ${range}/kg`;
};

/** Words for the arrow, for screen readers and Listen. */
export const trendWords = (item: Pick<PriceStripItem, 'trend' | 'trendPeriod'>, lang: 'bn' | 'en'): string => {
  if (!item.trend || !item.trendPeriod) return '';
  const period = item.trendPeriod === '14d'
    ? (lang === 'bn' ? 'গত ২ সপ্তাহে' : 'in the last 2 weeks')
    : (lang === 'bn' ? 'গত প্রায় ৩০ দিনে' : 'in about the last 30 days');
  if (lang === 'bn') {
    return item.trend === 'up' ? `${period} দাম বেড়েছে` : item.trend === 'down' ? `${period} দাম কমেছে` : `${period} দাম প্রায় একই`;
  }
  return item.trend === 'up' ? `price rose ${period}` : item.trend === 'down' ? `price fell ${period}` : `price about the same ${period}`;
};
