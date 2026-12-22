/**
 * Price wording for the produce grading screen.
 *
 * The photo check has no market data, so it gives no price. The only price
 * shown is the government bulletin's, and only for products it really carries.
 * Free of React and network code so it can be unit-tested.
 */
import type { OfficialBulletin } from '../services/marketPrices';
import toBn from './banglaNum';
import { bulletinWhenLabel, cropPriceFromBulletin } from './marketPriceView';

/**
 * Grading product key -> crop key understood by `cropPriceFromBulletin`.
 * Only products the bulletin can carry are mapped. Everything else (tomato,
 * brinjal, mango, banana, fish, salt...) returns null: no government price.
 */
const PRODUCE_TO_CROP: Record<string, string> = {
  chili: 'chili',
  greenChili: 'chili',
  onion: 'onion',
};

export const cropKeyForProduce = (produce: string | null | undefined): string | null =>
  (produce && PRODUCE_TO_CROP[produce]) || null;

/** The price part of the offer text a farmer shares with a buyer. Never an AI figure. */
export const offerPriceLine = (bulletin: OfficialBulletin | null, cropKey: string | null, lang: 'bn' | 'en'): string => {
  const state = cropKey ? cropPriceFromBulletin(bulletin, cropKey) : null;
  if (!state || state.kind !== 'official' || state.stale) {
    return lang === 'bn' ? 'আলোচনা করে ঠিক হবে' : 'to be agreed';
  }
  const { low, high } = state.price;
  const when = bulletinWhenLabel(state, lang);
  return lang === 'bn'
    ? `আলোচনা করে ঠিক হবে (সরকারি তালিকায় ঢাকার বাজারে ৳${toBn(low)}–${toBn(high)}/কেজি, ${when})`
    : `to be agreed (government list, Dhaka markets: ৳${low}–${high}/kg, ${when})`;
};
