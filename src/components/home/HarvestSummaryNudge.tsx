import React, { useEffect, useState } from 'react';
import { ChevronRight, ClipboardList } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { CROP_BENCHMARKS } from '../../data/cropBenchmarks';
import { cropDisplay } from '../../utils/farmRecordView';
import { dhakaDateString } from '../../utils/farmTaskDates';
import { landInDecimals } from '../../utils/seasonMath';
import { netWords, recentlyHarvested, seasonSummary } from '../../utils/seasonSummary';
import Card from '../ui/Card';

interface Props {
  lang: Language;
  /** The signed-in farmer, or null for this device's own copy. */
  uid: string | null;
  onNavigate: (tab: Tab) => void;
}

interface Nudge {
  crop: string;
  emoji: string;
  net: ReturnType<typeof netWords>;
  lesson: { bn: string; en: string } | null;
}

/**
 * A small card on Home for a season harvested in the last 21 days (Dhaka day):
 * the crop, the net result and one lesson, with a button to the full summary.
 * Loads the services on demand; shows nothing when there is no such season or
 * when the load fails.
 */
export default function HarvestSummaryNudge({ lang, uid, onNavigate }: Props) {
  const bn = lang === 'bn';
  const [nudge, setNudge] = useState<Nudge | null>(null);

  useEffect(() => {
    let cancelled = false;
    setNudge(null);
    (async () => {
      try {
        const [{ listSeasons, listExpenses }, { listSales }] = await Promise.all([
          import('../../services/seasons'),
          import('../../services/farmRecord'),
        ]);
        const season = recentlyHarvested(await listSeasons(uid), dhakaDateString());
        if (!season) return;
        const [expenses, sales] = await Promise.all([listExpenses(uid, season.id), listSales(uid, season.id)]);
        const benchmark = Object.prototype.hasOwnProperty.call(CROP_BENCHMARKS, season.crop)
          ? CROP_BENCHMARKS[season.crop]
          : null;
        const summary = seasonSummary({
          season,
          expenses,
          sales,
          benchmark,
          landDecimals: landInDecimals(season.landSize, season.landUnit),
        });
        const display = cropDisplay(season.crop, lang);
        if (!cancelled) {
          setNudge({ crop: display.name, emoji: display.emoji, net: netWords(summary.net, lang, summary.unsoldMon), lesson: summary.lessons[0] ?? null });
        }
      } catch (error) {
        // A nudge is optional: a failed load simply shows nothing.
        console.warn('Could not load the harvest summary for Home:', error);
      }
    })();
    return () => { cancelled = true; };
  }, [uid, lang]);

  if (!nudge) return null;

  return (
    <Card>
      <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
        <span className="text-2xl leading-none" aria-hidden="true">{nudge.emoji}</span>
        <span className="min-w-0 truncate">{bn ? `${nudge.crop} কাটা হয়েছে` : `${nudge.crop} harvested`}</span>
      </h2>

      {nudge.net ? (
        <p
          className={`mt-1 text-xl font-black tabular-nums ${
            nudge.net.tone === 'loss' ? 'text-rose-800 dark:text-rose-300' : nudge.net.tone === 'open' ? 'text-stone-900 dark:text-white' : 'text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {nudge.net.word} {nudge.net.amount}
          {nudge.net.note && <span className="block text-base font-normal text-stone-700 dark:text-stone-300">{nudge.net.note}</span>}
        </p>
      ) : (
        <p className="mt-1 text-base text-stone-700 dark:text-stone-300">
          {bn ? 'খরচ আর বিক্রি লিখলে লাভ বা ক্ষতি দেখা যাবে।' : 'Note your costs and sales to see profit or loss.'}
        </p>
      )}

      {nudge.lesson && (
        <p className="mt-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-base text-stone-900 dark:text-white leading-snug">
          {nudge.lesson[lang]}
        </p>
      )}

      <button
        type="button"
        onClick={() => onNavigate('farmer-dossier')}
        className="mt-3 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-base font-bold active:scale-[0.98] transition-transform"
      >
        <ClipboardList className="w-5 h-5" aria-hidden="true" />
        <span>{bn ? 'মৌসুমের হিসাব দেখুন' : 'See the season summary'}</span>
        <ChevronRight className="w-5 h-5" aria-hidden="true" />
      </button>
    </Card>
  );
}
