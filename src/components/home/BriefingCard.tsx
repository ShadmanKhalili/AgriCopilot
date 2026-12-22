import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sunrise } from 'lucide-react';
import type { Language } from '../../utils/translations';
import { useAppSettings } from '../../context/AppSettingsContext';
import { dhakaDateString } from '../../utils/farmTaskDates';
import { speakChecked, stopSpeaking } from '../../utils/speech';
import {
  getAutoReadPref,
  getLastAutoReadDay,
  setAutoReadPref,
  setLastAutoReadDay,
  shouldAutoRead,
  type AutoReadPref,
} from '../../utils/briefingPrefs';
import {
  briefingDateLabel,
  briefingLabel,
  briefingSpeech,
  isTodays,
  loadBriefing,
  readLocalBriefing,
  type Briefing,
  type TodayReading,
} from '../../services/briefing';
import Card from '../ui/Card';
import ListenButton from '../ui/ListenButton';

interface Props {
  lang: Language;
  /** The signed-in farmer (a guest has an id too). Null when signed out: no request is made. */
  uid: string | null;
  /** Today's weather reading, sent along so a briefing made on the spot can use it. */
  todayReading?: TodayReading | null;
  /** What Home would say on its own (the weather signals), shown when there is no briefing. */
  fallbackText?: string | null;
}

/** Every state says which farmer it belongs to; another farmer's state is never shown. */
type State =
  | { status: 'loading'; uid: string | null }
  | { status: 'ready'; uid: string | null; briefing: Briefing; from: 'server' | 'cache' }
  | { status: 'error'; uid: string | null };

const initialState = (uid: string | null): State => {
  const kept = readLocalBriefing(uid);
  return kept ? { status: 'ready', uid, briefing: kept, from: 'cache' } : { status: 'loading', uid };
};

const TITLE = { bn: 'আজকের সারাংশ', en: "Today's briefing" } as const;
const TITLE_OTHER_DAY = { bn: 'সারাংশ', en: 'Briefing' } as const;

/** Home's own one-line summary, used when there is no briefing to show. */
function FallbackCard({ lang, text }: { lang: Language; text: string }) {
  return (
    <Card aria-label={TITLE[lang]}>
      <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
        <Sunrise className="w-6 h-6 shrink-0 text-amber-600" aria-hidden="true" />
        <span>{TITLE[lang]}</span>
      </h2>
      <p className="mt-3 text-base font-bold text-stone-900 dark:text-white leading-snug">{text}</p>
      <div className="mt-3">
        <ListenButton text={text} lang={lang} />
      </div>
    </Card>
  );
}

/**
 * The first card on Home: the day's briefing, written by the server in the
 * morning (or made from the rules on the spot). It keeps showing the last one
 * with its date when there is no network, and can read itself aloud each
 * morning when the farmer asks for that.
 */
export default function BriefingCard({ lang, uid, todayReading, fallbackText }: Props) {
  const { location } = useAppSettings();
  const bn = lang === 'bn';

  const [rawState, setState] = useState<State>(() => initialState(uid));
  // Right after the farmer changes, the old state is still here for one render:
  // treat it as loading so the old account's briefing is never shown or read.
  const state: State = rawState.uid === uid ? rawState : { status: 'loading', uid };
  const [pref, setPref] = useState<AutoReadPref | null>(() => getAutoReadPref());

  // The latest place and reading, read when a request starts. They are not
  // dependencies: a new object with the same values must not fetch again.
  const placeRef = useRef(location);
  placeRef.current = location;
  const readingRef = useRef(todayReading);
  readingRef.current = todayReading;
  const hasReading = !!todayReading;
  const hasPlace = !!location;

  // Only the newest request may change what is shown (a farmer who signs out
  // and in again, or changes language, must not see the older answer).
  const requestRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const load = useCallback(() => {
    if (!uid) return;
    const id = ++requestRef.current;
    const controller = new AbortController();
    loadBriefing({ uid, lang, location: placeRef.current, today: readingRef.current, signal: controller.signal })
      .then(({ briefing, from }) => {
        if (requestRef.current === id) setState({ status: 'ready', uid, briefing, from });
      })
      .catch((error) => {
        if (requestRef.current !== id || controller.signal.aborted) return;
        console.warn('Could not load the briefing:', error);
        // Keep what is on screen (an older copy) rather than blanking it.
        setState((now) => (now.status === 'ready' && now.uid === uid ? now : { status: 'error', uid }));
      });
    return () => controller.abort();
  }, [uid, lang]);

  // Load when the farmer or the language changes, and once more when the
  // place or the weather reading first arrives (a briefing made on the spot
  // can then use them). That later load keeps the text on screen.
  const shownFor = useRef<string | null>(null);
  useEffect(() => {
    if (!uid) {
      requestRef.current += 1;
      shownFor.current = null;
      return;
    }
    const key = `${uid}|${lang}`;
    if (shownFor.current !== key) {
      shownFor.current = key;
      setState(initialState(uid));
    }
    return load();
  }, [uid, lang, hasPlace, hasReading, load]);

  // Back online with only an old copy on screen: ask again.
  useEffect(() => {
    if (!uid || typeof window === 'undefined') return;
    const onOnline = () => {
      const now = stateRef.current;
      if (now.status !== 'ready' || now.from === 'cache') load();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [uid, load]);

  // Leaving the card, or the farmer changing, must not leave the phone talking
  // what this card started by itself (the Listen button stops its own speech).
  const autoSpeakingRef = useRef(false);
  const mountedRef = useRef(true);
  const uidRef = useRef(uid);
  uidRef.current = uid;
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (autoSpeakingRef.current) {
        autoSpeakingRef.current = false;
        stopSpeaking();
      }
    };
  }, []);
  useEffect(() => {
    if (autoSpeakingRef.current) {
      autoSpeakingRef.current = false;
      stopSpeaking();
    }
  }, [uid]);

  const briefing = state.status === 'ready' ? state.briefing : null;
  const from = state.status === 'ready' ? state.from : 'server';
  const speech = briefing ? briefingSpeech(briefing) : '';
  const today = dhakaDateString();
  const todays = briefing ? isTodays(briefing, today) : false;

  // Read it aloud once a day, by itself, when the farmer asked for that.
  const triedDay = useRef<string | null>(null);
  useEffect(() => {
    if (!briefing || !todays || !speech) return;
    if (!shouldAutoRead(pref, getLastAutoReadDay(), today) || triedDay.current === today) return;
    triedDay.current = today;
    const readFor = uid;
    speakChecked(speech, briefing.lang, {
      onEnd: () => {
        autoSpeakingRef.current = false;
      },
    })
      .then((result) => {
        if (result !== 'started') return;
        if (!mountedRef.current || uidRef.current !== readFor) {
          // The card closed or the farmer changed while the voice was loading.
          stopSpeaking();
          return;
        }
        autoSpeakingRef.current = true;
        setLastAutoReadDay(today);
      })
      .catch(() => {
        // The browser may block speech before a tap; the Listen button still works.
      });
  }, [briefing, todays, speech, pref, today, uid]);

  const choose = (next: AutoReadPref | null) => {
    setAutoReadPref(next);
    setPref(next);
    if (next !== 'on') stopSpeaking();
    // Turning it on counts today as read only once it has really spoken.
    if (next === 'on') triedDay.current = null;
  };

  const title = (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-white">
        <Sunrise className="w-6 h-6 shrink-0 text-amber-600" aria-hidden="true" />
        <span>{todays || !briefing ? TITLE[lang] : TITLE_OTHER_DAY[lang]}</span>
      </h2>
      {briefing && (
        <span className="text-sm font-bold text-stone-600 dark:text-stone-400">
          {briefingDateLabel(briefing.date, briefing.lang)}
        </span>
      )}
    </div>
  );

  // Signed out: no request; Home's own signals line stands in.
  if (!uid) return fallbackText ? <FallbackCard lang={lang} text={fallbackText} /> : null;

  if (state.status === 'loading') {
    return (
      <Card aria-busy="true" aria-label={TITLE[lang]}>
        <div role="status">
          <span className="sr-only">{bn ? 'আজকের সারাংশ আনা হচ্ছে...' : 'Loading today\'s briefing...'}</span>
          <div className="h-6 w-2/3 rounded-lg bg-stone-200 dark:bg-emerald-900/50 animate-pulse" />
          <div className="mt-4 space-y-2">
            <div className="h-4 w-full rounded bg-stone-200 dark:bg-emerald-900/50 animate-pulse" />
            <div className="h-4 w-5/6 rounded bg-stone-200 dark:bg-emerald-900/50 animate-pulse" />
            <div className="h-4 w-3/4 rounded bg-stone-200 dark:bg-emerald-900/50 animate-pulse" />
          </div>
        </div>
      </Card>
    );
  }

  if (state.status === 'error' || !briefing) {
    // Home's own line, or one honest line with a retry; never a silent gap.
    if (fallbackText) return <FallbackCard lang={lang} text={fallbackText} />;
    return (
      <Card aria-label={TITLE[lang]}>
        {title}
        <p className="mt-2 text-base text-stone-700 dark:text-stone-300" role="status">
          {bn ? 'আজকের সারাংশ এখন আনা যায়নি।' : "Could not load today's briefing right now."}
        </p>
        <button
          type="button"
          onClick={() => {
            setState({ status: 'loading', uid });
            load();
          }}
          className="mt-3 w-full min-h-[48px] rounded-2xl border-2 border-emerald-700 text-emerald-800 dark:text-emerald-300 text-base font-bold active:scale-[0.98] transition-transform"
        >
          {bn ? 'আবার চেষ্টা করুন' : 'Try again'}
        </button>
      </Card>
    );
  }

  const label = briefingLabel(briefing, from, briefing.lang, today);
  const offlineNote = from === 'cache' && !todays;

  return (
    <Card aria-label={TITLE[lang]} className={offlineNote ? 'border-amber-300 dark:border-amber-800' : ''}>
      {title}

      <p className="mt-3 text-xl font-bold text-stone-900 dark:text-white leading-snug">{briefing.headline}</p>

      {briefing.lines.length > 0 && (
        <ul className="mt-3 space-y-2">
          {briefing.lines.map((line, index) => (
            <li key={index} className="flex gap-2 text-base text-stone-800 dark:text-stone-200 leading-snug">
              <span aria-hidden="true" className="mt-2 w-1.5 h-1.5 shrink-0 rounded-full bg-emerald-700 dark:bg-emerald-400" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className={`text-sm ${offlineNote ? 'font-bold text-amber-800 dark:text-amber-300' : 'text-stone-600 dark:text-stone-400'}`}>
          {label}
        </p>
        <ListenButton text={speech} lang={briefing.lang} className="shrink-0" />
      </div>

      {pref === null && (
        <div className="mt-3 rounded-2xl border border-stone-200 dark:border-emerald-900/60 p-3 space-y-2">
          <p className="text-base font-bold text-stone-900 dark:text-white">
            {bn ? 'প্রতিদিন সকালে নিজে থেকে পড়ে শোনাবে?' : 'Read it aloud by itself each morning?'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => choose('on')}
              className="min-h-[48px] rounded-xl bg-emerald-700 text-white text-base font-bold active:scale-[0.98] transition-transform"
            >
              {bn ? 'হ্যাঁ' : 'Yes'}
            </button>
            <button
              type="button"
              onClick={() => choose('off')}
              className="min-h-[48px] rounded-xl border-2 border-stone-300 dark:border-emerald-900/60 text-stone-800 dark:text-stone-100 text-base font-bold active:scale-[0.98] transition-transform"
            >
              {bn ? 'না' : 'No'}
            </button>
          </div>
        </div>
      )}

      {pref === 'on' && (
        <button
          type="button"
          onClick={() => choose('off')}
          className="mt-2 min-h-[48px] w-full text-base font-bold text-stone-700 dark:text-stone-300 underline underline-offset-4"
        >
          {bn ? 'নিজে পড়া বন্ধ করুন' : 'Turn off reading by itself'}
        </button>
      )}
    </Card>
  );
}
