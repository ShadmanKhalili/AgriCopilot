import React, { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { Language } from '../utils/translations';
import type { Tab } from '../nav/tabs';
import { useAppSettings } from '../context/AppSettingsContext';
import { useCropPlan } from '../hooks/useCropPlan';
import { useActiveSeason } from '../hooks/useActiveSeason';
import { useAuth } from './AuthProvider';
import { hasCalendar, upcomingCalendarTasks } from '../utils/cropCalendar';
import { toggleStageDone } from '../utils/cropPlan';
import { homeCalendarMode, seasonStageView } from '../utils/seasonStage';
import { cropDisplay } from '../utils/farmRecordView';
import { dhakaDateString } from '../utils/farmTaskDates';
import { isDay } from '../../netlify/functions/_shared/farm-record-model';
import { mainCropLabel } from '../data/mainCrops';
import { CROP_SCHEDULES } from '../data/cropCalendars';
import type { TodaySignal } from '../utils/todaySignals';
import toBn from '../utils/banglaNum';
import Card from './ui/Card';
import { areaRisks } from '../utils/climateZones';
import { describePlace } from '../utils/farmerContext';
import { sowingPromptVarietyLine } from '../utils/varietyAdvice';

interface Props {
  lang: Language;
  onNavigate: (tab: Tab) => void;
  /** Today's spray / irrigate / fertilise signals, when the weather is loaded. */
  signals?: TodaySignal[];
}

/** One calendar task as the list shows it, whichever plan it comes from. */
interface TaskRow {
  key: number;
  title: string;
  detail: string;
  /** Negative: overdue. */
  daysFromToday: number;
  type: 'fertilizer' | 'irrigation' | 'pesticide' | 'harvest' | undefined;
  onDone: () => void;
}

/**
 * The crop calendar on Home. The active season (a crop with a calendar and a
 * sowing date) drives it: the stages due this week, with ticks saved on the
 * season. An active season with a calendar crop but no sowing date gets the
 * "কবে লাগিয়েছেন?" prompt, saved on the season (`homeCalendarMode`). Only when
 * there is no active season at all does the older device crop plan apply: with
 * a saved sowing date it lists this week's calendar work; without one it asks
 * for the date for the farmer's main crop. It shows nothing when there is no
 * crop with a calendar.
 */
export default function HomeCalendarTasks({ lang, onNavigate, signals = [] }: Props) {
  const { mainCrop, place, location } = useAppSettings();
  const [plan, setPlan] = useCropPlan();
  const { user, isUserKnown } = useAuth();
  const active = useActiveSeason(user?.uid ?? null, lang);
  const today = dhakaDateString();
  const [dateDraft, setDateDraft] = useState(today);
  const bn = lang === 'bn';
  const num = (value: number) => (bn ? toBn(value) : String(value));

  // Wait for who is signed in and for the season, so the device plan's date
  // prompt does not flash up and then give way to the season's calendar.
  // A failed season load is not "no season": falling back to the device plan
  // (or its date prompt) could show the wrong crop's calendar, so show nothing.
  if (!isUserKnown || active.state.status === 'loading' || active.state.status === 'error') return null;

  // One source for the season: the active season drives the calendar; the
  // device crop plan only applies when there is no active season at all.
  const season = active.state.status === 'ready' ? active.state.season : null;
  const mode = homeCalendarMode(season, today);
  const seasonView = season && mode === 'season' ? seasonStageView(season, today) : null;

  // The area's climate risks (the upazila only when picked by name), for the
  // resilient-variety line under the sowing prompt.
  const placeDistrict = place?.district || describePlace(location)?.district || null;
  const risks = areaRisks(placeDistrict, place?.district ? place.upazila : null);
  const month = Number(today.slice(5, 7));

  /** "When did you plant?" with a date box; `onSave` gets the chosen day. */
  const askSowingDate = (cropName: string, onSave: (day: string) => void, cropKey?: string) => {
    const varietyLine = sowingPromptVarietyLine({ crop: cropKey, risks, month }, lang);
    return (
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
          <CalendarDays className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span>{bn ? `${cropName} কবে লাগিয়েছেন?` : `When did you plant your ${cropName.toLowerCase()}?`}</span>
        </h2>
        <p className="mt-1 text-base text-stone-700 dark:text-stone-300">
          {bn ? 'তারিখ দিলে কখন সার, সেচ ও পরিচর্যা করবেন তা মনে করিয়ে দেব।' : 'Give the date and we will remind you when to fertilise, irrigate and tend the crop.'}
        </p>
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <input
            type="date"
            value={dateDraft}
            max={today}
            onChange={(e) => setDateDraft(e.target.value)}
            aria-label={bn ? 'লাগানোর তারিখ' : 'Planting date'}
            className="min-h-[56px] rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#0c1c13] px-3 text-base font-bold text-stone-900 dark:text-white"
          />
          <button
            type="button"
            disabled={!isDay(dateDraft) || dateDraft > today}
            onClick={() => onSave(dateDraft)}
            className="min-h-[56px] px-5 rounded-2xl bg-emerald-700 text-white text-lg font-bold active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {bn ? 'ঠিক আছে' : 'Save'}
          </button>
        </div>
        {varietyLine && (
          <button
            type="button"
            onClick={() => onNavigate('climate-resilience')}
            className="mt-3 w-full min-h-[48px] rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-left text-base leading-snug text-emerald-900 dark:text-emerald-200"
          >
            {varietyLine}{bn ? ' · গাইড দেখুন' : ' · See the guide'}
          </button>
        )}
      </Card>
    );
  };

  let rows: TaskRow[];
  let cropLabel: string | null;

  if (mode === 'nothing') return null;
  if (season && mode === 'ask-sowing') {
    // The season has a calendar crop but no sowing date: save the date on the season.
    return askSowingDate(cropDisplay(season.crop, lang).name, (day) => active.setSowingDate(day), season.crop);
  }
  if (season && seasonView) {
    cropLabel = cropDisplay(season.crop, lang).name;
    rows = seasonView.dueSoon.slice(0, 3).map((stage) => ({
      key: stage.index,
      title: stage.title[lang],
      detail: stage.detail[lang],
      daysFromToday: stage.daysFromToday,
      type: stage.type,
      onDone: () => active.setStageDone(stage.index, true),
    }));
  } else {
    // No active season: the device crop plan, as before.
    if (!plan) {
      if (!mainCrop || !hasCalendar(mainCrop)) return null;
      const cropName = mainCropLabel(mainCrop, lang) ?? mainCrop;
      return askSowingDate(cropName, (day) => setPlan({ cropKey: mainCrop, sowingDate: day, completedStages: [] }), mainCrop);
    }

    cropLabel = mainCropLabel(plan.cropKey, lang);
    rows = upcomingCalendarTasks(plan, today)
      .slice(0, 3)
      .map((task) => ({
        key: task.stageIndex,
        title: task.title[lang],
        detail: task.detail[lang],
        daysFromToday: task.daysFromToday,
        type: CROP_SCHEDULES[plan.cropKey]?.stages[task.stageIndex]?.type,
        onDone: () => setPlan(toggleStageDone(plan, task.stageIndex)),
      }));
  }

  if (rows.length === 0) return null;

  const dayLabel = (days: number): string => {
    if (days === 0) return bn ? 'আজ' : 'Today';
    if (days < 0) return bn ? `${num(-days)} দিন আগে করার কথা ছিল` : `Was due ${-days} day${days === -1 ? '' : 's'} ago`;
    return bn ? `${num(days)} দিন পর` : `In ${days} day${days === 1 ? '' : 's'}`;
  };

  // Today's weather can override a calendar task that is due now: the calendar
  // type field says whether it is fertiliser or spray work.
  const warningFor = (row: TaskRow): TodaySignal | null => {
    if (row.daysFromToday > 0) return null;
    const kind = row.type === 'fertilizer' ? 'fertilise' : row.type === 'pesticide' ? 'spray' : null;
    const signal = kind ? signals.find((s) => s.kind === kind) : undefined;
    return signal && signal.status !== 'go' ? signal : null;
  };

  return (
    <Card>
      <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
        <CalendarDays className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <span>
          {bn ? 'ফসলের ক্যালেন্ডার' : 'Crop calendar'}
          {cropLabel ? `: ${cropLabel}` : ''}
        </span>
      </h2>
      <ul className="mt-3 space-y-2">
        {rows.map((row) => {
          const warning = warningFor(row);
          return (
            <li
              key={row.key}
              className={`rounded-2xl border p-3 ${row.daysFromToday <= 0 ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800' : 'border-stone-200 dark:border-emerald-900/60'}`}
            >
              <p className="text-sm font-bold text-amber-800 dark:text-amber-300">{dayLabel(row.daysFromToday)}</p>
              <p className="text-base font-bold text-stone-900 dark:text-white leading-snug">{row.title}</p>
              <p className="text-sm text-stone-700 dark:text-stone-300 leading-snug">{row.detail}</p>
              {warning && (
                <p role="alert" className="mt-1 text-sm font-bold text-red-800 dark:text-red-300 leading-snug">
                  {warning.title[lang]}{bn ? '। ' : '. '}{warning.reason[lang]}
                </p>
              )}
              <button
                type="button"
                onClick={row.onDone}
                className="mt-2 w-full min-h-[48px] rounded-xl border-2 border-stone-300 dark:border-emerald-900/60 text-stone-800 dark:text-stone-100 text-base font-bold active:scale-[0.98] transition-transform"
              >
                {bn ? 'হয়ে গেছে' : 'Done'}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">
        {bn ? 'সাধারণ নির্দেশনা — কৃষি অফিসারের সাথে মিলিয়ে নিন' : 'General guide — confirm with your agriculture officer'}
      </p>
      <button
        type="button"
        onClick={() => onNavigate('smart-planting')}
        className="mt-2 w-full min-h-[48px] text-base font-bold text-emerald-800 dark:text-emerald-300"
      >
        {bn ? 'পুরো ক্যালেন্ডার দেখুন' : 'See the full calendar'}
      </button>
    </Card>
  );
}
