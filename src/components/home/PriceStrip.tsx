import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronRight, Landmark } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../AuthProvider';
import { fetchOfficialBulletin, type OfficialBulletin } from '../../services/marketPrices';
import { priceSource } from '../../../netlify/functions/_shared/price-source';
import { fetchPriceHistory } from '../../services/priceHistory';
import type { PriceHistoryDoc } from '../../../netlify/functions/_shared/price-trend';
import { dhakaDateString } from '../../utils/farmTaskDates';
import ListenButton from '../ui/ListenButton';
import { useShopPrices } from '../../hooks/useShopPrices';
import { bulletinDateLabel } from '../../utils/marketPriceView';
import { shopPriceWords } from '../../utils/shopPriceView';
import { isShopCrop, pickShopPrice } from '../../../netlify/functions/_shared/shop-crops';
import { buildPriceStrip, PRICE_STRIP_MAX_ITEMS, priceRangeText, priceStripSourceLine, trendWords, type PriceStripItem } from './priceStripView';

interface Props {
  lang: Language;
  onNavigate: (tab: Tab) => void;
}

const TrendArrow = ({ item, lang }: { item: PriceStripItem; lang: 'bn' | 'en' }) => {
  if (!item.trend) return null;
  const words = trendWords(item, lang);
  const Icon = item.trend === 'up' ? ArrowUpRight : item.trend === 'down' ? ArrowDownRight : ArrowRight;
  const tone = item.trend === 'up'
    ? 'text-emerald-700 dark:text-emerald-400'
    : item.trend === 'down'
      ? 'text-rose-700 dark:text-rose-400'
      : 'text-stone-500 dark:text-stone-400';
  return (
    <span className={`shrink-0 ${tone}`} title={words}>
      <Icon className="w-5 h-5" aria-hidden="true" />
      <span className="sr-only">{words}</span>
    </span>
  );
};

/**
 * A small strip on Home with up to three lines from the government price
 * bulletin (DAM): the farmer's main crop first when the bulletin lists it,
 * then rice, onion and potato when listed. Dated with the bulletin's own date,
 * or no date when the bulletin prints none. An arrow appears only
 * when the stored history has enough days. A main crop that only has a shop price
 * (chilli, tomato, brinjal) comes first, marked as a shop price. If the prices cannot be loaded it
 * says so with a retry; tapping the strip opens the market screen.
 */
export default function PriceStrip({ lang, onNavigate }: Props) {
  const bn = lang === 'bn';
  const { mainCrop, place } = useAppSettings();
  const shopCrop = isShopCrop(mainCrop) && !priceSource.paused ? mainCrop : null;
  const { divisions } = useShopPrices(!!shopCrop);
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [bulletin, setBulletin] = useState<OfficialBulletin | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<PriceHistoryDoc[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    fetchOfficialBulletin(controller.signal)
      .then((b) => { 
        if (controller.signal.aborted) return;
        setBulletin(b);
        setStatus(b ? 'ready' : 'error');
      })
      .catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    let cancelled = false;
    fetchPriceHistory()
      .then((days) => { if (!cancelled) setHistory(days); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [uid]);

  const view = useMemo(
    () => buildPriceStrip({ bulletin, mainCrop, history, today: dhakaDateString() }),
    [bulletin, mainCrop, history]
  );
  const l = bn ? 'bn' : 'en';
  const shopPick = shopCrop && pickShopPrice(divisions, shopCrop, place?.district);
  const shop = shopCrop && shopPick ? shopPriceWords(shopPick, shopCrop, l) : null;

  if (!view && !shop) {
    // While the source is switched off the market screen explains it; Home stays short.
    if (status === 'loading' || priceSource.paused) return null;
    // One honest line rather than a strip that silently is not there.
    const failed = status === 'error';
    return (
      <section
        aria-label={bn ? 'সরকারি বাজারদর' : 'Government market prices'}
        className="flex items-center gap-3 rounded-3xl border border-stone-200 dark:border-emerald-900/50 bg-white dark:bg-[#0c1c13] p-3 shadow-sm"
      >
        <Landmark className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <p className="flex-1 min-w-0 text-base text-stone-700 dark:text-stone-300 leading-snug" role="status">
          {failed
            ? bn ? 'সরকারি বাজারদর এখন আনা যায়নি।' : 'Could not load government prices right now.'
            : bn ? 'সরকারি তালিকায় আজ মিলিয়ে নেওয়ার মতো দর নেই।' : 'The government list has no price we could confirm today.'}
        </p>
        <button
          type="button"
          onClick={() => (failed ? setAttempt((n) => n + 1) : onNavigate('market-connect'))}
          className="shrink-0 min-h-[48px] px-4 rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-base font-bold active:scale-[0.98] transition-transform"
        >
          {failed ? (bn ? 'আবার চেষ্টা' : 'Retry') : bn ? 'বাজার দর' : 'Prices'}
        </button>
      </section>
    );
  }

  const items = (view?.items ?? []).slice(0, shop ? PRICE_STRIP_MAX_ITEMS - 1 : PRICE_STRIP_MAX_ITEMS);
  // With a shop price among them, each line says for itself what kind of price it is.
  // The day stands once in the title, or on every line when the two lists are of different days.
  const oneDay = !view || view.bulletinDate === shopPick?.date;
  const listTitle = bn ? 'সরকারি তালিকার দাম' : 'Government list prices';
  const source = view && !shop ? priceStripSourceLine(view.bulletinDate, l) : oneDay ? `${listTitle}, ${shop?.day}` : listTitle;
  const withDay = (label: string, day: string) => (oneDay || !day ? label : `${label}, ${day}`);
  const shopKind = shop ? withDay(shop.shops, shop.day) : '';
  const wholesale = shop
    ? withDay(bn ? 'ঢাকার পাইকারি' : 'Dhaka wholesale', view?.bulletinDate ? bulletinDateLabel(`${view.bulletinDate}T12:00:00+06:00`, l) : '')
    : '';
  const speech = [
    `${source}।`,
    ...(shop ? [`${shop.name}, ${shopKind}, ${shop.range} ${bn ? 'প্রতি কেজি' : 'a kg'}।`] : []),
    ...(shop && items.length ? [`${wholesale}।`] : []),
    ...items.map((item) => {
      const range = priceRangeText(item.low, item.high, l).replace('/কেজি', ' প্রতি কেজি').replace('/kg', ' a kg');
      const words = trendWords(item, l);
      return `${bn ? item.nameBn : item.nameEn} ${range}${words ? `, ${words}` : ''}।`;
    }),
  ].join(' ');

  return (
    <section
      aria-label={bn ? 'আজকের সরকারি বাজারদর' : 'Government market prices'}
      className="rounded-3xl border border-stone-200 dark:border-emerald-900/50 bg-white dark:bg-[#0c1c13] p-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="flex items-center gap-2 min-w-0 text-sm font-bold text-stone-700 dark:text-stone-300">
          <Landmark className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span className="leading-snug">{source}</span>
        </p>
        <ListenButton text={speech} lang={lang} variant="icon" className="shrink-0" />
      </div>

      <button
        type="button"
        onClick={() => onNavigate('market-connect')}
        className="mt-2 w-full min-h-[56px] rounded-2xl border border-stone-200 dark:border-emerald-900/60 bg-stone-50 dark:bg-emerald-950/30 px-3 py-2 text-left active:scale-[0.99] transition-transform"
        aria-label={bn ? `${speech} বাজারদর দেখুন` : `${speech} Open market prices`}
      >
        <span className="flex items-center gap-2">
          <span className="flex-1 min-w-0 flex flex-col divide-y divide-stone-200 dark:divide-emerald-900/50" aria-hidden="true">
            {shop && (
              <span className="flex items-center gap-2 py-1.5 min-h-[40px]">
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-base font-bold text-stone-900 dark:text-white">{shop.name}</span>
                  <span className="block text-sm text-stone-600 dark:text-stone-300 leading-snug">{shopKind}</span>
                </span>
                <span className="shrink-0 text-base font-bold tabular-nums text-stone-900 dark:text-white">
                  {bn ? `${shop.range}/কেজি` : `${shop.range.replace('৳', 'Tk ')}/kg`}
                </span>
                <span className="w-5 shrink-0" />
              </span>
            )}
            {items.map((item) => (
              <span key={item.id} className="flex items-center gap-2 py-1.5 min-h-[40px]">
                <span className="flex-1 min-w-0">
                  <span className={`block truncate text-base ${item.mainCrop ? 'font-bold text-stone-900 dark:text-white' : 'font-semibold text-stone-800 dark:text-stone-100'}`}>
                    {bn ? item.nameBn : item.nameEn}
                  </span>
                  {wholesale && <span className="block text-sm text-stone-600 dark:text-stone-300 leading-snug">{wholesale}</span>}
                </span>
                <span className="shrink-0 text-base font-bold tabular-nums text-stone-900 dark:text-white">
                  {priceRangeText(item.low, item.high, l)}
                </span>
                <span className="w-5 shrink-0 flex justify-end">
                  <TrendArrow item={item} lang={l} />
                </span>
              </span>
            ))}
          </span>
          <ChevronRight className="w-6 h-6 shrink-0 text-stone-500 dark:text-stone-400" aria-hidden="true" />
        </span>
      </button>
    </section>
  );
}
