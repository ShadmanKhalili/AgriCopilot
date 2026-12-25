/** How a city shop price is worded, on screen and aloud. Pure. */

import { DIVISIONS } from '../../netlify/functions/_shared/divisions';
import { SHOP_CROP_NAMES, type PickedShopPrice, type ShopCrop } from '../../netlify/functions/_shared/shop-crops';
import toBn from './banglaNum';
import { bulletinDateLabel } from './marketPriceView';

type Lang = 'bn' | 'en';

/** "ঢাকার", "সিলেটের". */
const ofPlace = (bn: string): string => `${bn}${/[ািীুূেো]$/.test(bn) ? 'র' : 'ের'}`;

export const shopPriceWords = (picked: PickedShopPrice, crop: ShopCrop, lang: Lang) => {
  const bn = lang === 'bn';
  const name = SHOP_CROP_NAMES[crop][lang];
  const city = DIVISIONS[picked.division][lang];
  const range = picked.low === picked.high ? `${picked.low}` : `${picked.low}–${picked.high}`;
  const day = bulletinDateLabel(`${picked.date}T12:00:00+06:00`, lang).replace(' ', '\u00a0');
  return {
    name,
    range: bn ? `৳${toBn(range)}` : `৳${range}`,
    where: bn ? `${city} শহরের দোকানে, খুচরা` : `In shops in ${city} city`,
    /** For one small line on Home. */
    shops: bn ? `${ofPlace(city)} দোকানে` : `${city} shops`,
    day,
    explain: bn
      ? 'শহরের দোকানে ক্রেতা এই দামে কেনেন। কৃষক এর চেয়ে কম দাম পান। বেচার আগে কাছের পাইকারি বাজারে দাম জেনে নিন।'
      : 'This is what shoppers pay in the city. Farmers get less. Ask the price at a nearby wholesale market before you sell.',
    /** Why another city's price is shown; empty for the farmer's own division. */
    elsewhere:
      picked.division === picked.own
        ? ''
        : picked.own
          ? bn
            ? `${DIVISIONS[picked.own].bn} বিভাগের তালিকায় এখন এই দাম নেই, তাই ${city} শহরের দাম দেখানো হচ্ছে।`
            : `The ${DIVISIONS[picked.own].en} division list has no price for this now, so ${city} city is shown.`
          : bn
            ? `আপনার এলাকা দেওয়া নেই, তাই ${city} শহরের দাম দেখানো হচ্ছে।`
            : `Your area is not set, so ${city} city is shown.`,
  };
};
