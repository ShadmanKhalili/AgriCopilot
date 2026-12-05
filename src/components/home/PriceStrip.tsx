import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronRight, Landmark } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../AuthProvider';
import { fetchOfficialBulletin, type OfficialBulletin } from '../../services/marketPrices';
import { fetchPriceHistory } from '../../services/priceHistory';
import type { PriceHistoryDoc } from '../../../netlify/functions/_shared/price-trend';
import { dhakaDateString } from '../../utils/farmTaskDates';
import ListenButton from '../ui/ListenButton';
import { buildPriceStrip, priceRangeText, priceStripSourceLine, trendWords, type PriceStripItem } from './priceStripView';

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
 * or "সর্বশেষ সরকারি দর" when the bulletin prints none. An arrow appears only
 * when the stored history has enough days. Hides itself while loading and on
 * any failure; tapping opens the market screen.
 */
export default function PriceStrip({ lang, onNavigate }: Props) {
  const bn = lang === 'bn';
  const { mainCrop } = useAppSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [bulletin, setBulletin] = useState<OfficialBulletin | null>(null);
  const [history, setHistory] = useState<PriceHistoryDoc[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchOfficialBulletin(controller.signal)
      .then((b) => { if (!controller.signal.aborted) setBulletin(b); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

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
  if (!view) return null;

  const l = bn ? 'bn' : 'en';
  const source = priceStripSourceLine(view.bulletinDate, l);
  const speech = [
    `${source}।`,
    ...view.items.map((item) => {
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
          <span className="truncate">{source}</span>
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
            {view.items.map((item) => (
              <span key={item.id} className="flex items-center gap-2 py-1.5 min-h-[40px]">
                <span className={`flex-1 min-w-0 truncate text-base ${item.mainCrop ? 'font-bold text-stone-900 dark:text-white' : 'font-semibold text-stone-800 dark:text-stone-100'}`}>
                  {bn ? item.nameBn : item.nameEn}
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
