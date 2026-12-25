import React from 'react';
import { ArrowDownRight, ArrowUpRight, ExternalLink, Landmark, Minus, RefreshCw } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { BulletinPrice, OfficialBulletin } from '../../services/marketPrices';
import { bulletinWhenLabel, cropPriceFromBulletin, perKgToPerMon } from '../../utils/marketPriceView';
import toBn from '../../utils/banglaNum';
import { CURRENT_PRICE_PAGE, priceSource } from '../../../netlify/functions/_shared/price-source';
import Card from '../ui/Card';
import ListenButton from '../ui/ListenButton';

interface Props {
  lang: Language;
  /** Crop key, such as `onion`. */
  crop: string;
  /** Crop name to show, in the screen's language. */
  cropName: string;
  bulletin: OfficialBulletin | null;
  status: 'loading' | 'ready' | 'failed';
  onRetry: () => void;
}

/**
 * The latest government price for one crop, and nothing invented.
 *
 * The figure is the Department of Agricultural Marketing's published Dhaka
 * wholesale range. When there is none for this crop, the card says so and links
 * to the department's own sheets instead of showing a number.
 */
export default function OfficialPriceCard({ lang, crop, cropName, bulletin, status, onRetry }: Props) {
  const bn = lang === 'bn';
  const num = (n: number) => (bn ? toBn(n.toLocaleString('en-IN')) : n.toLocaleString('en-IN'));
  const state = cropPriceFromBulletin(bulletin, crop);

  const heading = (
    <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
      <Landmark className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
      {/* No "today": the bulletin can be an older copy; its date is shown under the price. */}
      <span>{bn ? `সরকারি দাম: ${cropName}` : `Government price: ${cropName}`}</span>
    </h2>
  );

  const sheetLink = (href: string, label: string) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-3 w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2 rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 text-base font-bold text-stone-800 dark:text-stone-100"
    >
      <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
      {label}
    </a>
  );

  if (priceSource.paused || state.kind === 'not_listed' || state.kind === 'not_read') {
    const why = priceSource.paused
      ? bn
        ? 'অ্যাপে এখন সরকারি দাম দেখানো হচ্ছে না।'
        : 'The app is not showing government prices right now.'
      : state.kind === 'not_read'
        ? bn
          ? `সরকারের সর্বশেষ তালিকায় ${cropName}-এর দাম মিলিয়ে নিশ্চিত হওয়া যায়নি, তাই দেখানো হচ্ছে না।`
          : `The ${cropName.toLowerCase()} price on the latest government list could not be confirmed, so it is not shown.`
        : bn
          ? 'অ্যাপে এখন শুধু পেঁয়াজ ও আলুর সরকারি দাম দেখা যায়।'
          : 'The app has government prices for onion and potato only.';
    const text = `${why} ${bn ? 'বেচার আগে কাছের দুই-তিনটি বাজারে দাম জেনে নিন।' : 'Ask the price at two or three nearby markets before you sell.'}`;
    return (
      <Card>
        {heading}
        <p className="mt-2 text-base text-stone-700 dark:text-stone-300 leading-snug">{text}</p>
        {sheetLink(CURRENT_PRICE_PAGE, bn ? 'সরকারি ওয়েবসাইটে দৈনিক দাম দেখুন' : 'See daily prices on the government website')}
        <ListenButton text={text} lang={lang} className="mt-3" />
      </Card>
    );
  }

  if (status === 'loading' && !bulletin) {
    return (
      <Card>
        {heading}
        <p className="mt-2 text-base text-stone-600 dark:text-stone-300">{bn ? 'দাম আনা হচ্ছে…' : 'Loading prices…'}</p>
      </Card>
    );
  }

  if (state.kind === 'unavailable') {
    return (
      <Card>
        {heading}
        <p className="mt-2 text-base text-stone-700 dark:text-stone-300">
          {bn ? 'সরকারি দাম পাওয়া যায়নি।' : 'Government prices could not be loaded.'}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex items-center gap-2 min-h-[48px] px-4 rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 text-base font-bold text-stone-800 dark:text-stone-100"
        >
          <RefreshCw className="w-5 h-5" aria-hidden="true" />
          {bn ? 'আবার চেষ্টা করুন' : 'Try again'}
        </button>
      </Card>
    );
  }

  const { price, oldStock, stale } = state;
  const lines = oldStock ? [price, oldStock] : [price];
  const itemName = (p: BulletinPrice) => (bn ? p.name : p.label);
  const span = (low: number, high: number) => `৳${num(low)}–${num(high)}`;
  const perKg = (p: BulletinPrice) => (bn ? `${span(p.low, p.high)}/কেজি` : `${span(p.low, p.high)}/kg`);
  const perMon = (p: BulletinPrice) => {
    const mon = span(perKgToPerMon(p.low), perKgToPerMon(p.high));
    return bn ? `মণে ${mon}` : `${mon} per mon`;
  };
  const inShops = (p: BulletinPrice) =>
    p.retail && (bn ? `দোকানে খুচরা ${span(p.retail.low, p.retail.high)}/কেজি` : `In shops ${span(p.retail.low, p.retail.high)}/kg`);
  const change = (p: BulletinPrice) => {
    if (p.changePct === null) return '';
    if (p.changePct === 0) return bn ? 'গত সপ্তাহের মতোই' : 'Same as last week';
    if (p.direction === 'up') return bn ? `গত সপ্তাহের চেয়ে ${num(p.changePct)}% বেশি` : `${p.changePct}% higher than last week`;
    return bn ? `গত সপ্তাহের চেয়ে ${num(p.changePct)}% কম` : `${p.changePct}% lower than last week`;
  };
  const explain = bn
    ? 'এটি ঢাকার পাইকারি বাজারের দাম। কৃষক সাধারণত এর চেয়ে কম দাম পান।'
    : 'This is the wholesale price in Dhaka. Farmers usually get less than this.';
  const spoken = [
    ...lines.map((p) => [itemName(p), bn ? `প্রতি কেজি ${span(p.low, p.high)}` : `${span(p.low, p.high)} per kg`, perMon(p), change(p)].filter(Boolean).join(', ')),
    explain,
  ].join(bn ? '। ' : '. ');

  return (
    <Card>
      {heading}
      <p className="mt-1 text-base text-stone-600 dark:text-stone-300">{bn ? 'ঢাকার পাইকারি দাম' : 'Dhaka wholesale price'}</p>
      {lines.map((p) => {
        const Arrow = !p.changePct ? Minus : p.direction === 'up' ? ArrowUpRight : ArrowDownRight;
        return (
          <div key={p.id} className="mt-3 border-t border-stone-200 dark:border-emerald-900/60 pt-3">
            <h3 className="text-base font-bold text-stone-800 dark:text-stone-100">{itemName(p)}</h3>
            <p className="text-3xl font-black text-stone-900 dark:text-white leading-tight">{perKg(p)}</p>
            <p className="mt-1 text-base text-stone-600 dark:text-stone-300">{perMon(p)}</p>
            {change(p) && (
              <p className="mt-1 flex items-center gap-1.5 text-base font-bold text-stone-800 dark:text-stone-100">
                <Arrow className="w-5 h-5" aria-hidden="true" />
                {change(p)}
              </p>
            )}
            {inShops(p) && <p className="mt-1 text-base text-stone-600 dark:text-stone-300">{inShops(p)}</p>}
          </div>
        );
      })}
      <p className="mt-3 text-base text-stone-700 dark:text-stone-300 leading-snug">{explain}</p>
      <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">
        {bn ? 'উৎস: কৃষি বিপণন অধিদপ্তর' : 'Source: Department of Agricultural Marketing'}
        {` · ${bulletinWhenLabel(state, lang)}`}
        {stale ? (bn ? ' (পুরোনো কপি)' : ' (older copy)') : ''}
      </p>
      {bulletin && sheetLink(bulletin.sourceUrl, bn ? 'সরকারি তালিকাটি দেখুন' : 'See the government list')}
      <ListenButton text={spoken} lang={lang} className="mt-3" />
    </Card>
  );
}
