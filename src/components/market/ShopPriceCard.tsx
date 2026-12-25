import React from 'react';
import { ExternalLink, RefreshCw, Store } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useShopPrices } from '../../hooks/useShopPrices';
import { shopPriceWords } from '../../utils/shopPriceView';
import { pickShopPrice, SHOP_CROP_NAMES, type ShopCrop } from '../../../netlify/functions/_shared/shop-crops';
import { CURRENT_PRICE_PAGE } from '../../../netlify/functions/_shared/price-source';
import Card from '../ui/Card';
import ListenButton from '../ui/ListenButton';

/**
 * The government's shop price for a crop in the farmer's own divisional city.
 * There is no government wholesale price for these crops, so the card says
 * plainly that farmers get less, and gives no per-mon figure that could be
 * taken for a selling price.
 */
export default function ShopPriceCard({ lang, crop }: { lang: Language; crop: ShopCrop }) {
  const bn = lang === 'bn';
  const { place } = useAppSettings();
  const { divisions, loading, retry } = useShopPrices(true);
  const picked = pickShopPrice(divisions, crop, place?.district);
  const name = SHOP_CROP_NAMES[crop][bn ? 'bn' : 'en'];

  const heading = (
    <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
      <Store className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
      <span>{bn ? `দোকানের দাম: ${name}` : `Shop price: ${name.toLowerCase()}`}</span>
    </h2>
  );
  const button =
    'mt-3 w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2 rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 text-base font-bold text-stone-800 dark:text-stone-100';

  if (!picked) {
    return (
      <Card>
        {heading}
        <p className="mt-2 text-base text-stone-700 dark:text-stone-300" role="status">
          {loading
            ? bn ? 'দাম আনা হচ্ছে…' : 'Loading prices…'
            : bn ? 'সরকারি তালিকার দাম এখন পাওয়া যায়নি।' : 'The government list could not be read right now.'}
        </p>
        {!loading && (
          <>
            <button type="button" onClick={retry} className={button}>
              <RefreshCw className="w-5 h-5" aria-hidden="true" />
              {bn ? 'আবার চেষ্টা করুন' : 'Try again'}
            </button>
            <a href={CURRENT_PRICE_PAGE} target="_blank" rel="noopener noreferrer" className={button}>
              <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
              {bn ? 'সরকারি ওয়েবসাইটে দৈনিক দাম দেখুন' : 'See daily prices on the government website'}
            </a>
          </>
        )}
      </Card>
    );
  }

  const words = shopPriceWords(picked, crop, bn ? 'bn' : 'en');
  const spoken = [
    `${words.name}, ${words.where}`,
    bn ? `প্রতি কেজি ${words.range}` : `${words.range} per kg`,
    words.explain,
    words.elsewhere,
  ]
    .filter(Boolean)
    .join(bn ? '। ' : '. ')
    .replace(/।।/g, '।');

  return (
    <Card>
      {heading}
      <p className="mt-1 text-base text-stone-600 dark:text-stone-300">{words.where}</p>
      <p className="mt-2 text-3xl font-black text-stone-900 dark:text-white leading-tight">
        {words.range}/{bn ? 'কেজি' : 'kg'}
      </p>
      {words.elsewhere && <p className="mt-2 text-base text-stone-600 dark:text-stone-300 leading-snug">{words.elsewhere}</p>}
      <p className="mt-3 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-base font-semibold text-amber-950 dark:text-amber-100 leading-snug">
        {words.explain}
      </p>
      <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
        {bn ? `উৎস: কৃষি বিপণন অধিদপ্তর · তালিকার তারিখ ${words.day}` : `Source: Department of Agricultural Marketing · list dated ${words.day}`}
      </p>
      <a href={picked.url} target="_blank" rel="noopener noreferrer" className={button}>
        <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
        {bn ? 'সরকারি তালিকাটি দেখুন' : 'See the government list'}
      </a>
      <ListenButton text={spoken} lang={lang} className="mt-3" />
    </Card>
  );
}
