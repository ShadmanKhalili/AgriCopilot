import React from 'react';
import { Landmark } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { OfficialBulletin } from '../../services/marketPrices';
import { isBulletinFromToday } from '../../services/marketPrices';
import { bulletinWhenLabel, cropPriceFromBulletin, perKgToPerMon } from '../../utils/marketPriceView';
import { formatNumber } from '../../utils/profitPlan';

interface Props {
  lang: Language;
  cropKey: string;
  bulletin: OfficialBulletin | null;
  className?: string;
}

/**
 * The government's Dhaka wholesale price for this crop, for reference only.
 * It is never used as the farmer's price: farmers usually get less.
 */
export default function BulletinPriceLine({ lang, cropKey, bulletin, className = '' }: Props) {
  const state = cropPriceFromBulletin(bulletin, cropKey);
  const bn = lang === 'bn';
  const n = (v: number) => formatNumber(v, lang);

  if (state.kind === 'unavailable') return null;

  if (state.kind !== 'official') {
    return (
      <p className={`text-sm text-stone-500 dark:text-stone-400 ${className}`}>
        {bn ? 'এই ফসলের সরকারি পাইকারি দাম এখন অ্যাপে নেই।' : 'The app has no government wholesale price for this crop now.'}
      </p>
    );
  }

  const { low, high, name, label } = state.price;
  const range = `৳${n(low)}–${n(high)}`;
  const monRange = `৳${n(perKgToPerMon(low))}–${n(perKgToPerMon(high))}`;
  const when = bulletinWhenLabel(state, lang);
  // A stale or older list must not be called "today".
  const today = isBulletinFromToday(state);
  const text = bn
    ? `${name}, ঢাকার পাইকারি বাজারে ${today ? 'আজ' : 'সর্বশেষ পাওয়া দাম'}: ${range}/কেজি (${monRange}/মণ), সরকারি তালিকা, ${when}। কৃষক সাধারণত এর চেয়ে কম দাম পান।`
    : `${label}, Dhaka wholesale ${today ? 'today' : 'latest price'}: ${range}/kg (${monRange}/mon), government list, ${when}. Farmers usually get less than this.`;

  return (
    <p className={`flex items-start gap-2 text-sm leading-relaxed text-stone-700 dark:text-stone-300 ${className}`}>
      <Landmark className="w-4 h-4 mt-0.5 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}
