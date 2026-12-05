import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Grid, Loader2, MapPin, MessageCircle } from 'lucide-react';
import type { Language } from '../utils/translations';
import type { Tab } from '../nav/tabs';
import { useAppSettings } from '../context/AppSettingsContext';
import { useTodayWeather } from '../hooks/useTodayWeather';
import { signalsSpeech, todaySignals } from '../utils/todaySignals';
import toBn from '../utils/banglaNum';
import Card from './ui/Card';
const HomeCalendarTasks = lazy(() => import('./HomeCalendarTasks'));
import { AskBar } from './assistant/AskBar';
import { ASK_HEADING } from '../constants/assistant';
import AreaWarningStrip from './home/AreaWarningStrip';
import TodayLightsRow from './home/TodayLightsRow';
import ToolGrid, { type CropDoctorMode } from './home/ToolGrid';
import { todayForRequest } from './assistant/assistantView';
import { useAuth } from './AuthProvider';
import { dhakaDateString, isTaskDue, restoreTask } from '../utils/farmTaskDates';
import toast from 'react-hot-toast';
import type { FarmTask } from '../services/farmTasks';
import type { ExpertRequestSeed } from '../utils/expertTypes';
import { dueFollowUps } from './home/followUpView';

// The briefing and season cards bring the request code and the crop-cost
// tables, so they load in their own chunk instead of the first download.
const BriefingCard = lazy(() => import('./home/BriefingCard'));
const MySeasonCard = lazy(() => import('./home/MySeasonCard'));
const HarvestSummaryNudge = lazy(() => import('./home/HarvestSummaryNudge'));
const FollowUpCheck = lazy(() => import('./home/FollowUpCheck'));
// The price strip brings the bulletin and price-history services; its own chunk.
const PriceStrip = lazy(() => import('./home/PriceStrip'));

interface Props {
  lang: Language;
  onNavigate: (tab: Tab) => void;
  /** Opens the crop doctor in photo or live video mode (live video is inside the crop doctor). */
  onOpenCropDoctor?: (mode: CropDoctorMode) => void;
  onOpenAllServices: () => void;
  onSetArea: () => void;
  /** The area's name as shown in the header, when known. */
  locationName: string | null;
  /** Expert replies the farmer has not read yet. */
  unreadExpertCount: number;
  /** A question typed or spoken in the Ask bar; the caller opens the assistant with it. */
  onAsk: (text: string, channel: 'text' | 'voice') => void;
  /** Opens the expert request with a pre-filled seed (from a crop that is getting worse). */
  onRequestExpert?: (seed: ExpertRequestSeed) => void;
}

/**
 * The simple Home screen, top to bottom: the daily briefing, the Ask bar (mic,
 * camera, live video), today's spray / irrigate / fertilise lights, my season,
 * my tasks, then eight big doors into the tools a farmer uses most.
 */
export default function HomeToday({ lang, onNavigate, onOpenAllServices, onSetArea, locationName, unreadExpertCount, onAsk, onOpenCropDoctor, onRequestExpert }: Props) {
  const { location } = useAppSettings();
  const { state, retry } = useTodayWeather(location);
  const bn = lang === 'bn';
  const num = (value: number) => (bn ? toBn(Math.round(value)) : String(Math.round(value)));

  const signals = state.status === 'ready' ? todaySignals(state.weather) : [];

  // The farmer's own reminders, such as "check the crop again" after a diagnosis.
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [tasks, setTasks] = useState<FarmTask[]>([]);
  useEffect(() => {
    if (!uid) {
      setTasks([]);
      return;
    }
    let cancelled = false;
    // The task service brings the database library, so it is loaded on demand.
    import('../services/farmTasks')
      .then(({ listOpenTasks }) => listOpenTasks(uid))
      .then((list) => { if (!cancelled) setTasks(list); })
      .catch((error) => console.warn('Could not load reminders:', error));
    return () => { cancelled = true; };
  }, [uid]);

  const finishTask = useCallback((taskId: string) => {
    if (!uid) return;
    const done = tasks.find((task) => task.id === taskId);
    setTasks((list) => list.filter((task) => task.id !== taskId));
    import('../services/farmTasks')
      .then(({ markTaskDone }) => markTaskDone(uid, taskId))
      .catch((error) => {
        console.warn('Could not mark the reminder done:', error);
        // Put the task back so the farmer can see it was not saved.
        if (done) setTasks((list) => restoreTask(list, done, dhakaDateString()));
        toast.error(bn ? 'কাজটি সম্পন্ন হিসেবে রাখা যায়নি। আবার চেষ্টা করুন।' : 'Could not mark the task done. Please try again.');
      });
  }, [uid, tasks, bn]);

  const today = dhakaDateString();

  // A follow-up that is due asks "how is the crop now?" (at most two cards);
  // reminders, later follow-ups and any extra ones stay in the plain list.
  const checks = uid ? dueFollowUps(tasks, today).slice(0, 2) : [];
  const listed = tasks.filter((task) => !checks.includes(task));
  const removeTask = useCallback((taskId: string) => setTasks((list) => list.filter((task) => task.id !== taskId)), []);
  const restoreOne = useCallback((task: FarmTask) => setTasks((list) => restoreTask(list, task, dhakaDateString())), []);
  const addTask = useCallback((task: FarmTask) => setTasks((list) => restoreTask(list, task, dhakaDateString())), []);
  const dayLabel = (task: FarmTask): string => {
    if (isTaskDue(task, today)) return bn ? 'আজ করুন' : 'Do today';
    const days = Math.round((Date.parse(task.dueDate) - Date.parse(today)) / 86400000);
    return bn ? `${num(days)} দিন পর` : `In ${days} day${days === 1 ? '' : 's'}`;
  };

  // The same reading the assistant is given, so the briefing and Home never disagree.
  const todayReading = useMemo(
    () => (state.status === 'ready'
      ? todayForRequest({ readingAt: new Date(state.fetchedAt).toISOString(), weather: state.weather })
      : null),
    [state]
  );
  const fallbackText = state.status === 'ready' ? signalsSpeech(signals, lang) : null;

  return (
    <div className="max-w-xl mx-auto w-full space-y-4">
      <h1 className="sr-only">{bn ? 'আজ আপনার খামারে' : 'Your farm today'}</h1>

      <Suspense fallback={<div className="min-h-[120px] rounded-3xl bg-stone-100 dark:bg-emerald-950/40 animate-pulse" aria-hidden="true" />}>
        <BriefingCard lang={lang} uid={uid} todayReading={todayReading} fallbackText={fallbackText} />
      </Suspense>

      <Card>
        <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white mb-3">
          <MessageCircle className="w-6 h-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <span>{ASK_HEADING[bn ? 'bn' : 'en']}</span>
        </h2>
        <AskBar
          lang={lang}
          compact
          onAsk={onAsk}
          onCamera={() => (onOpenCropDoctor ? onOpenCropDoctor('static_upload') : onNavigate('agri-copilot'))}
          onLive={() => (onOpenCropDoctor ? onOpenCropDoctor('live_stream') : onNavigate('agri-copilot'))}
        />
      </Card>

      <Card>
        {!location ? (
          <div className="text-center space-y-3 py-2">
            <MapPin className="w-10 h-10 mx-auto text-amber-600" aria-hidden="true" />
            <p className="text-lg font-bold text-stone-900 dark:text-white">
              {bn ? 'আপনার এলাকা ঠিক করুন' : 'Set your area'}
            </p>
            <p className="text-base text-stone-700 dark:text-stone-300">
              {bn ? 'তাহলে আজকের আবহাওয়া ও করণীয় দেখাতে পারব।' : "Then we can show today's weather and what to do."}
            </p>
            <button
              type="button"
              onClick={onSetArea}
              className="w-full min-h-[56px] rounded-2xl bg-emerald-700 text-white text-lg font-bold active:scale-[0.98] transition-transform"
            >
              {bn ? 'এলাকা বেছে নিন' : 'Choose area'}
            </button>
          </div>
        ) : state.status === 'ready' ? (
          <TodayLightsRow
            lang={lang}
            signals={signals}
            weather={state.weather}
            locationName={locationName}
            onSetArea={onSetArea}
            onOpenWeather={() => onNavigate('weather-advisory')}
          />
        ) : state.status === 'error' ? (
          <div className="text-center space-y-3 py-2">
            <p className="text-lg font-bold text-stone-900 dark:text-white">
              {bn ? 'আজকের আবহাওয়া আনা যায়নি' : "Could not load today's weather"}
            </p>
            <p className="text-base text-stone-700 dark:text-stone-300">
              {bn ? 'ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।' : 'Check your connection and try again.'}
            </p>
            <button
              type="button"
              onClick={retry}
              className="w-full min-h-[56px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-lg font-bold active:scale-[0.98] transition-transform"
            >
              {bn ? 'আবার চেষ্টা করুন' : 'Try again'}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-3 py-8 text-stone-700 dark:text-stone-300" role="status">
            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            <span className="text-base font-bold">{bn ? 'আজকের আবহাওয়া আনা হচ্ছে...' : "Loading today's weather..."}</span>
          </div>
        )}
      </Card>

      <Suspense fallback={null}>
        <PriceStrip lang={lang} onNavigate={onNavigate} />
      </Suspense>

      <Suspense fallback={null}>
        <MySeasonCard lang={lang} uid={uid} onNavigate={onNavigate} />
      </Suspense>

      <Suspense fallback={null}>
        <HarvestSummaryNudge lang={lang} uid={uid} onNavigate={onNavigate} />
      </Suspense>

      {uid && checks.map((task) => (
        <Suspense key={task.id} fallback={null}>
          <FollowUpCheck
            lang={lang}
            uid={uid}
            task={task}
            onNavigate={onNavigate}
            onRequestExpert={onRequestExpert}
            onResolved={removeTask}
            onRestore={restoreOne}
            onReminderAdded={addTask}
          />
        </Suspense>
      ))}

      <AreaWarningStrip lang={lang} onNavigate={onNavigate} />

      {listed.length > 0 && (
        <Card>
          <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
            <BellRing className="w-6 h-6 text-amber-600" aria-hidden="true" />
            <span>{bn ? 'আমার কাজ' : 'My tasks'}</span>
          </h2>
          <ul className="mt-3 space-y-2">
            {listed.slice(0, 3).map((task) => {
              const due = isTaskDue(task, today);
              return (
                <li
                  key={task.id}
                  className={`rounded-2xl border p-3 ${due ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800' : 'border-stone-200 dark:border-emerald-900/60'}`}
                >
                  <p className="text-sm font-bold text-amber-800 dark:text-amber-300">{dayLabel(task)}</p>
                  <p className="text-base font-bold text-stone-900 dark:text-white leading-snug">{task.title}</p>
                  <div className={`mt-2 grid gap-2 ${task.kind === 'reminder' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {/* "Check crop" only fits a crop follow-up; a reminder the farmer set shows its own title and just Done. */}
                    {task.kind !== 'reminder' && (
                      <button
                        type="button"
                        onClick={() => onNavigate('agri-copilot')}
                        className="min-h-[48px] rounded-xl bg-emerald-700 text-white text-base font-bold active:scale-[0.98] transition-transform"
                      >
                        {bn ? 'ফসল দেখান' : 'Check crop'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => finishTask(task.id)}
                      className="min-h-[48px] rounded-xl border-2 border-stone-300 dark:border-emerald-900/60 text-stone-800 dark:text-stone-100 text-base font-bold active:scale-[0.98] transition-transform"
                    >
                      {bn ? 'হয়ে গেছে' : 'Done'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Suspense fallback={null}>
        <HomeCalendarTasks lang={lang} onNavigate={onNavigate} signals={signals} />
      </Suspense>

      <ToolGrid lang={lang} onNavigate={onNavigate} unreadExpertCount={unreadExpertCount} onOpenCropDoctor={onOpenCropDoctor} />

      <button
        type="button"
        onClick={onOpenAllServices}
        className="flex items-center justify-center gap-2 w-full min-h-[56px] rounded-2xl border-2 border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#0c1c13] text-lg font-bold text-stone-800 dark:text-stone-100 active:scale-[0.98] transition-transform"
      >
        <Grid className="w-6 h-6" aria-hidden="true" />
        <span>{bn ? 'সব সেবা দেখুন' : 'See all services'}</span>
      </button>

      <p className="text-center text-sm text-stone-600 dark:text-stone-400">
        {bn ? 'জরুরি হলে কৃষি কল সেন্টারে ফোন করুন: ১৬১২৩' : 'If urgent, call the Krishi Call Centre: 16123'}
      </p>
    </div>
  );
}
