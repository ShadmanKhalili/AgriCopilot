import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, Leaf, RefreshCw, Sprout, Wallet } from 'lucide-react';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import { useActiveSeason } from '../../hooks/useActiveSeason';
import { dhakaDateString } from '../../utils/farmTaskDates';
import Card from '../ui/Card';
import { buildMySeasonView } from './mySeasonView';
import { seasonTotals, type Sale, type SeasonTotals } from '../../../netlify/functions/_shared/farm-record-model';
import type { Expense } from '../../utils/seasonMath';
import SeasonForecastPanel from '../farmRecord/SeasonForecastPanel';
import CropPicker from '../crop/CropPicker';
import { useAppSettings } from '../../context/AppSettingsContext';

interface Props {
  lang: Language;
  /** The signed-in farmer, or null for this device's own copy. */
  uid: string | null;
  onNavigate: (tab: Tab) => void;
}

type Money = { seasonId: string; totals: SeasonTotals; expenses: Expense[]; sales: Sale[] } | 'error' | null;

/**
 * "My season" on Home: the crop being grown, which day it is, how far through
 * its calendar it is, the stage due this week (with a "হয়ে গেছে" tick that is
 * saved on the season), the money so far and the estimated profit for the
 * season (Phase 14, with costs running over typical). Loads on demand (the database
 * library stays out of the first load). With no season it invites the farmer
 * to start one in the profit screen, or to see what to plant.
 */
export default function MySeasonCard({ lang, uid, onNavigate }: Props) {
  const bn = lang === 'bn';
  const { state, attempt, reload, setStageDone } = useActiveSeason(uid, lang);
  const season = state.status === 'ready' ? state.season : null;
  const seasonId = season?.id ?? null;
  const [money, setMoney] = useState<Money>(null);
  const { mainCrop, setMainCrop } = useAppSettings();
  const [pickingCrop, setPickingCrop] = useState(false);

  // The costs and sales of the active season. They do not change when a stage is ticked.
  useEffect(() => {
    if (!seasonId) {
      setMoney(null);
      return;
    }
    let cancelled = false;
    setMoney(null);
    (async () => {
      try {
        const [{ listExpenses }, { listSales }] = await Promise.all([
          import('../../services/seasons'),
          import('../../services/farmRecord'),
        ]);
        const [expenses, sales] = await Promise.all([listExpenses(uid, seasonId), listSales(uid, seasonId)]);
        if (!cancelled) setMoney({ seasonId, totals: seasonTotals(expenses, sales), expenses, sales });
      } catch (error) {
        console.warn('Could not load the season money for Home:', error);
        if (!cancelled) setMoney('error');
      }
    })();
    return () => { cancelled = true; };
  }, [uid, seasonId, attempt]);

  const current = money && money !== 'error' && money.seasonId === seasonId ? money : null;
  const totals = current ? current.totals : null;
  const loaded: 'loading' | 'none' | 'error' | 'ready' =
    state.status === 'ready' ? (money === 'error' ? 'error' : totals ? 'ready' : 'loading') : state.status;

  const view = useMemo(
    () => (season && totals ? buildMySeasonView({ season, totals, today: dhakaDateString(), lang }) : null),
    [season, totals, lang]
  );

  if (loaded === 'loading') {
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
  if (loaded === 'error') {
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
          onClick={reload}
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
        <button
          type="button"
          onClick={() => onNavigate('smart-planting')}
          className="mt-2 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-base font-bold active:scale-[0.98] transition-transform"
        >
          <Leaf className="w-5 h-5" aria-hidden="true" />
          <span>{bn ? 'কী লাগাবেন দেখুন' : 'See what to plant'}</span>
        </button>
        <button
          type="button"
          onClick={() => setPickingCrop((v) => !v)}
          aria-expanded={pickingCrop}
          className="mt-1 w-full min-h-[48px] text-base font-bold text-emerald-800 dark:text-emerald-300 underline underline-offset-4"
        >
          {bn ? 'ফসল বদলান' : 'Change my crop'}
        </button>
        {pickingCrop && (
          <CropPicker
            lang={lang}
            value={mainCrop}
            onChange={(id) => {
              setMainCrop(id);
              setPickingCrop(false);
            }}
          />
        )}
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

      {view.progress && (
        <div className="mt-2">
          <div
            role="progressbar"
            aria-label={bn ? 'মৌসুমের অগ্রগতি' : 'Season progress'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(view.progress.fraction * 100)}
            aria-valuetext={view.progress.valueText}
            className="h-2 rounded-full bg-stone-200 dark:bg-emerald-950 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
              style={{ width: `${Math.round(view.progress.fraction * 100)}%` }}
            />
          </div>
          {view.progress.caption && (
            <p className="mt-1 text-sm text-stone-700 dark:text-stone-300 leading-snug">{view.progress.caption}</p>
          )}
        </div>
      )}

      {view.due ? (
        <div className="mt-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-3">
          <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
            {bn ? 'এই সপ্তাহের কাজ · ' : 'This week · '}
            {view.due.when}
          </p>
          <p className="text-base font-bold text-stone-900 dark:text-white leading-snug">{view.due.title}</p>
          <p className="text-sm text-stone-700 dark:text-stone-300 leading-snug">{view.due.detail}</p>
          <button
            type="button"
            onClick={() => setStageDone(view.due!.index, true)}
            className="mt-2 flex items-center justify-center gap-2 w-full min-h-[48px] rounded-xl bg-emerald-700 text-white text-base font-bold active:scale-[0.98] transition-transform"
          >
            <Check className="w-5 h-5" aria-hidden="true" />
            <span>{bn ? 'হয়ে গেছে' : 'Done'}</span>
          </button>
        </div>
      ) : (
        view.nextStep && (
          <p className="mt-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-base text-stone-900 dark:text-white leading-snug">
            <span className="font-bold">{bn ? 'পরের কাজ: ' : 'Next: '}</span>
            {view.nextStep.title}
            <span className="text-stone-700 dark:text-stone-300"> · {view.nextStep.when}</span>
          </p>
        )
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

      {season && current && (
        <SeasonForecastPanel lang={lang} season={season} expenses={current.expenses} sales={current.sales} variant="home" />
      )}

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
