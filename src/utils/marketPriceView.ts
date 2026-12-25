/**
 * What the government's daily price sheet says about one crop, and how to say
 * it plainly.
 *
 * The price is the Department of Agricultural Marketing's (DAM) Dhaka WHOLESALE
 * range, lowest to highest, taka per kg. It is not a farm-gate price. Only onion
 * and potato have a source today (`commodityForCrop`).
 *
 * Kept free of React and network code so it can be unit-tested.
 */

import type { BulletinPrice, OfficialBulletin } from '../services/marketPrices';
import { commodityForCrop } from '../../netlify/functions/_shared/price-trend';
import { KG_PER_MON } from './seasonMath';

/** Last season's stock, priced on its own line while old and new are both on sale. */
const OLD_STOCK: Record<string, string> = { faridpur_onion: 'onion_old', munshiganj_potato: 'potato_old' };

export type CropPriceState =
  | {
      kind: 'official';
      /** The new harvest while the sheet lists it, else the only line there is. */
      price: BulletinPrice;
      /** The old stock, when it has its own line. */
      oldStock: BulletinPrice | null;
      fetchedAt: string;
      stale: boolean;
      bulletinDate: string | null;
    }
  /** The sheet covers this crop, but no price on it could be proven that day. */
  | { kind: 'not_read' }
  /** The app has no government price source for this crop. */
  | { kind: 'not_listed' }
  /** No sheet could be loaded. */
  | { kind: 'unavailable' };

/** What the sheet says about one crop. */
export const cropPriceFromBulletin = (
  bulletin: OfficialBulletin | null,
  crop: string | null | undefined
): CropPriceState => {
  const id = commodityForCrop(crop);
  if (!id) return { kind: 'not_listed' };
  if (!bulletin) return { kind: 'unavailable' };
  const price = bulletin.prices.find((p) => p.id === id);
  if (!price) return { kind: 'not_read' };
  const old = bulletin.prices.find((p) => p.id === OLD_STOCK[id]);
  return {
    kind: 'official',
    price,
    oldStock: old && old.name !== price.name ? old : null,
    fetchedAt: bulletin.fetchedAt,
    stale: bulletin.stale,
    bulletinDate: bulletin.bulletinDate ?? null,
  };
};

/** A per-kg price as a per-mon (40 kg) price. */
export const perKgToPerMon = (perKg: number): number => Math.round(perKg * KG_PER_MON);

/** "13 Nov" / "১৩ নভেম্বর", in Dhaka time. Empty string for a bad date. */
export const bulletinDateLabel = (iso: string, lang: 'bn' | 'en'): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  });
};

/**
 * Which day the prices are for. The bulletin's own date when it prints one;
 * otherwise it says the date is unknown and when the list was fetched. The
 * fetch day alone is never shown as the price's day.
 */
export const bulletinWhenLabel = (
  b: { fetchedAt: string; bulletinDate?: string | null },
  lang: 'bn' | 'en'
): string => {
  const own = b.bulletinDate ? bulletinDateLabel(`${b.bulletinDate}T12:00:00+06:00`, lang) : '';
  if (own) return lang === 'bn' ? `তালিকার তারিখ ${own}` : `list dated ${own}`;
  const fetched = bulletinDateLabel(b.fetchedAt, lang);
  if (lang === 'bn') return `তালিকার তারিখ জানা নেই${fetched ? ` · আনা হয়েছে ${fetched}` : ''}`;
  return `list date not known${fetched ? ` · fetched ${fetched}` : ''}`;
};
