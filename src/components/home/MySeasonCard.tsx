import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, RefreshCw, Sprout, Wallet } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { useCropPlan } from '../../hooks/useCropPlan';
import { dhakaDateString } from '../../utils/farmTaskDates';
import Card from '../ui/Card';
import { buildMySeasonView, pickActiveSeason, type ActiveSeasonLike } from './mySeasonView';
import { seasonTotals, type SeasonTotals } from '../../../netlify/functions/_shared/farm-record-model';

interface Props {
  lang: Language;
  /** The signed-in farmer, or null for this device's own copy. */
  uid: string | null;
  onNavigate: (tab: Tab) => void;
}

type Loaded =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error' }
  | { status: 'ready'; season: ActiveSeasonLike; totals: SeasonTotals };

/**
 * "My season" on Home: the crop being grown, which day it is, the next step in
 * its calendar, and the money so far. Loads on demand (the database library
 * stays out of the first load). With no season it invites the farmer to start
 * one in the profit screen.
 */
export default function MySeasonCard({ lang, uid, onNavigate }: Props) {
  const bn = lang === 'bn';
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [savedPlan] = useCropPlan();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded({ status: 'loading' });
    (async () => {
      try {
        const [{ listSeasons, listExpenses }, { listSales }] = await Promise.all([
          import('../../services/seasons'),
          import('../../services/farmRecord'),
        ]);
        const season = pickActiveSeason(await listSeasons(uid));
        if (!season) {
          if (!cancelled) setLoaded({ status: 'none' });
          return;
        }
        const [expenses, sales] = await Promise.all([listExpenses(uid, season.id), listSales(uid, season.id)]);
        if (!cancelled) setLoaded({ status: 'ready', season, totals: seasonTotals(expenses, sales) });
      } catch (error) {
        console.warn('Could not load the season for Home:', error);
        if (!cancelled) setLoaded({ status: 'error' });
      }
    })();
    return () => { cancelled = true; };
  }, [uid, attempt]);

  const view = useMemo(
    () =>
      loaded.status === 'ready'
        ? buildMySeasonView({ season: loaded.season, totals: loaded.totals, today: dhakaDateString(), lang, saved: savedPlan })
        : null,
    [loaded, lang, savedPlan]
  );

  if (loaded.status === 'loading') {
    return (
      <Card aria-busy="true" aria-label={bn ? 'আমার মৌসুম আনা হচ্ছে' : 'Loading my season'}>
        <div className="space-y-3 animate-pulse" aria-hidden="true">
          <div className="h-6 w-1/2 rounded-lg bg-stone-200 dark:bg-emerald-950" />
          <div className="h-5 w-3/4 rounded-lg bg-stone-200 dark:bg-emerald-950" />
          <div className="h-12 rounded-2xl bg-stone-200 dark:bg-emerald-950" />
        </div>
      </Card>
    );
  }

  // A failed load is not "no season": offering to start one could make a
  // farmer who is offline create a second season.
  if (loaded.status === 'error') {
    return (
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
          <Sprout className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span>{bn ? 'আমার মৌসুম' : 'My season'}</span>
        </h2>
        <p className="mt-1 text-base text-stone-700 dark:text-stone-300" role="status">
          {bn ? 'মৌসুমের তথ্য এখন আনা যায়নি' : 'Could not load your season right now'}
        </p>
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="mt-3 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-base font-bold active:scale-[0.98] transition-transform"
        >
          <RefreshCw className="w-5 h-5" aria-hidden="true" />
          <span>{bn ? 'আবার চেষ্টা করুন' : 'Try again'}</span>
        </button>
      </Card>
    );
  }

  if (!view) {
    return (
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
          <Sprout className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span>{bn ? 'আমার মৌসুম' : 'My season'}</span>
        </h2>
        <p className="mt-1 text-base text-stone-700 dark:text-stone-300">
          {bn ? 'ফসল, খরচ আর বিক্রির হিসাব এক জায়গায় রাখুন।' : 'Keep your crop, costs and sales in one place.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('krishi-profit')}
          className="mt-3 w-full min-h-[56px] rounded-2xl bg-emerald-700 text-white text-lg font-bold active:scale-[0.98] transition-transform"
        >
          {bn ? 'মৌসুম শুরু করুন' : 'Start a season'}
        </button>
      </Card>
    );
  }

  return (
    <Card>
      <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
        <span className="text-2xl leading-none" aria-hidden="true">{view.emoji}</span>
        <span className="min-w-0 truncate">{bn ? `আমার মৌসুম: ${view.crop}` : `My season: ${view.crop}`}</span>
      </h2>

      {view.dayLabel && (
        <p className="mt-1 text-base font-bold text-emerald-800 dark:text-emerald-300">{view.dayLabel}</p>
      )}

      {view.nextStep && (
        <p className="mt-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-base text-stone-900 dark:text-white leading-snug">
          <span className="font-bold">{bn ? 'পরের কাজ: ' : 'Next: '}</span>
          {view.nextStep.title}
          <span className="text-stone-700 dark:text-stone-300"> · {view.nextStep.when}</span>
        </p>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-stone-100 dark:bg-[#07140d] px-3 py-2">
          <dt className="text-sm text-stone-700 dark:text-stone-300">{bn ? 'খরচ এ পর্যন্ত' : 'Costs so far'}</dt>
          <dd className="text-lg font-bold text-stone-900 dark:text-white tabular-nums">{view.costs ?? '—'}</dd>
        </div>
        <div className="rounded-2xl bg-stone-100 dark:bg-[#07140d] px-3 py-2">
          <dt className="text-sm text-stone-700 dark:text-stone-300">{bn ? 'বিক্রি এ পর্যন্ত' : 'Sales so far'}</dt>
          <dd className="text-lg font-bold text-stone-900 dark:text-white tabular-nums">{view.sales ?? '—'}</dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={() => onNavigate('krishi-profit')}
        className="mt-3 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-base font-bold active:scale-[0.98] transition-transform"
      >
        <Wallet className="w-5 h-5" aria-hidden="true" />
        <span>{bn ? 'লাভ-খরচ' : 'Profit and cost'}</span>
        <ChevronRight className="w-5 h-5" aria-hidden="true" />
      </button>
    </Card>
  );
}
