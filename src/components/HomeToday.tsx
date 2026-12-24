import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Grid, Loader2, MapPin, MessageCircle } from 'lucide-react';
import type { Language } from '../utils/translations';
import type { Tab } from '../nav/tabs';
import { useAppSettings } from '../context/AppSettingsContext';
import { useTodayWeather } from '../hooks/useTodayWeather';
import { useOnReturn } from '../hooks/useOnReturn';
import { onRecordChange } from '../utils/recordEvents';
import { signalsSpeech, todaySignals } from '../utils/todaySignals';
import Card from './ui/Card';
const HomeCalendarTasks = lazy(() => import('./HomeCalendarTasks'));
import { AskBar } from './assistant/AskBar';
import { ASK_HEADING } from '../constants/assistant';
import AreaWarningStrip from './home/AreaWarningStrip';
import WeatherWarningCard from './home/WeatherWarningCard';
import TodayLightsRow from './home/TodayLightsRow';
import ToolGrid, { type CropDoctorMode } from './home/ToolGrid';
import { todayForRequest } from './assistant/assistantView';
import { localHourOf } from '../../netlify/functions/_shared/farm-actions';
import { useAuth } from './AuthProvider';
import { dhakaDateString, restoreTask } from '../utils/farmTaskDates';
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
  /** False while another screen is in front; Home stays mounted behind it. */
  active?: boolean;
}

/**
 * The simple Home screen, top to bottom: the daily briefing, the Ask bar (mic,
 * camera, live video), today's spray / irrigate / fertilise lights, today's
 * work (one list: crop calendar and reminders), prices, my season, then big
 * doors into the tools a farmer uses most.
 */
export default function HomeToday({ lang, onNavigate, onOpenAllServices, onSetArea, locationName, unreadExpertCount, onAsk, onOpenCropDoctor, onRequestExpert, active = true }: Props) {
  const { location } = useAppSettings();
  const { state, retry } = useTodayWeather(location);
  const bn = lang === 'bn';

  const hourNow = localHourOf(new Date()) ?? undefined;
  const signals = state.status === 'ready' ? todaySignals(state.weather, hourNow) : [];

  // The farmer's own reminders, such as "check the crop again" after a diagnosis.
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [tasks, setTasks] = useState<FarmTask[]>([]);
  const today = dhakaDateString();
  // Read again when a reminder is added elsewhere, and on a new day. Nothing is
  // read while another screen is in front: `outdated` waits for Home to open.
  const [taskLoad, setTaskLoad] = useState(0);
  const [outdated, setOutdated] = useState(false);
  useEffect(() => onRecordChange(() => setOutdated(true)), []);
  useEffect(() => {
    if (!active || !outdated) return;
    setOutdated(false);
    setTaskLoad((n) => n + 1);
  }, [active, outdated]);
  const [, setSeen] = useState('');
  useOnReturn(() => setSeen(`${dhakaDateString()} ${localHourOf(new Date())}`)); // draws Home again on a new day, and when it gets dark
  useEffect(() => setTasks([]), [uid]);
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    // The task service brings the database library, so it is loaded on demand.
    import('../services/farmTasks')
      .then(({ listOpenTasks }) => listOpenTasks(uid))
      .then((list) => { if (!cancelled) setTasks(list); })
      .catch((error) => console.warn('Could not load reminders:', error));
    return () => { cancelled = true; };
  }, [uid, today, taskLoad]);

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

  // A follow-up that is due asks "how is the crop now?" (at most two cards);
  // reminders, later follow-ups and any extra ones go in the one task list.
  const checks = uid ? dueFollowUps(tasks, today).slice(0, 2) : [];
  const listed = tasks.filter((task) => !checks.includes(task));
  const removeTask = useCallback((taskId: string) => setTasks((list) => list.filter((task) => task.id !== taskId)), []);
  const restoreOne = useCallback((task: FarmTask) => setTasks((list) => restoreTask(list, task, dhakaDateString())), []);
  const addTask = useCallback((task: FarmTask) => setTasks((list) => restoreTask(list, task, dhakaDateString())), []);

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

      {state.status === 'ready' && (
        <WeatherWarningCard lang={lang} alerts={state.alerts} onOpenWeather={() => onNavigate('weather-advisory')} />
      )}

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
            fetchedAt={state.fetchedAt}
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
        <HomeCalendarTasks lang={lang} onNavigate={onNavigate} signals={signals} reminders={listed} onReminderDone={finishTask} inFront={active} />
      </Suspense>

      <Suspense fallback={null}>
        <PriceStrip lang={lang} onNavigate={onNavigate} />
      </Suspense>

      <Suspense fallback={null}>
        <MySeasonCard lang={lang} uid={uid} onNavigate={onNavigate} active={active} />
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

      <ToolGrid lang={lang} onNavigate={onNavigate} unreadExpertCount={unreadExpertCount} />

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
