/**
 * Which crops have a city shop price, and which city's price a farmer sees.
 * Small and pure: the phone, the assistant and the sheet reader all use it.
 */

import { DIVISION_IDS, divisionOfDistrict, type DivisionId } from './divisions.ts';

/** Rajshahi and Rangpur do not print tomato. */
export const SHOP_CROPS = ['chili', 'tomato', 'brinjal'] as const;
export type ShopCrop = (typeof SHOP_CROPS)[number];

export const isShopCrop = (crop: string | null | undefined): crop is ShopCrop =>
  (SHOP_CROPS as readonly string[]).includes(crop ?? '');

/** As the department names them: green chilli, not dried. */
export const SHOP_CROP_NAMES: Record<ShopCrop, { bn: string; en: string }> = {
  chili: { bn: 'কাঁচা মরিচ', en: 'Green chilli' },
  tomato: { bn: 'টমেটো', en: 'Tomato' },
  brinjal: { bn: 'বেগুন', en: 'Brinjal' },
};

/** The day's shop price, taka per kg. */
export interface ShopPrice {
  low: number;
  high: number;
}

/** One division's newest sheet that could be read. */
export interface ShopPriceDay {
  /** The day printed on the sheet, 'YYYY-MM-DD'. */
  date: string;
  /** The sheet itself. */
  url: string;
  prices: Partial<Record<ShopCrop, ShopPrice>>;
}

export type ShopDivisions = Partial<Record<DivisionId, ShopPriceDay>>;

export interface PickedShopPrice extends ShopPrice {
  /** The city the price is from. */
  division: DivisionId;
  date: string;
  url: string;
  /** The farmer's division, when their district is known. */
  own: DivisionId | null;
}

/**
 * The farmer's own division's price; when their area is unknown or its sheet
 * does not give this crop, Dhaka's, then any other. `division !== own` tells the
 * screen to say so.
 */
export const pickShopPrice = (
  divisions: ShopDivisions | null | undefined,
  crop: ShopCrop,
  district: string | null | undefined
): PickedShopPrice | null => {
  const own = divisionOfDistrict(district);
  for (const division of [...(own ? [own] : []), ...DIVISION_IDS]) {
    const day = divisions?.[division];
    const price = day?.prices[crop];
    if (day && price) return { ...price, division, date: day.date, url: day.url, own };
  }
  return null;
};
