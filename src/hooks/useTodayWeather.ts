import { useCallback, useEffect, useState } from 'react';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { todayWeatherFromFeed, type TodayWeather } from '../utils/todaySignals';
import { sortAlerts, type WeatherAlertItem } from '../utils/weatherAlertText';
import { dhakaDateString } from '../utils/farmTaskDates';
import { recordGlobalSync } from '../utils/offlineCache';
import { useOnReturn } from './useOnReturn';

interface Coordinates {
  latitude: number;
  longitude: number;
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; key: string; weather: TodayWeather; alerts: WeatherAlertItem[]; fetchedAt: number }
  | { status: 'error' };

// One reading per area is reused for a while, so going back to Home does not
// fetch the weather again.
const CACHE_MS = 15 * 60 * 1000;
/** A reading this old, or from another day, is never shown as today's advice. */
const SHOWN_AT_MOST_MS = 6 * 60 * 60 * 1000;

interface Reading {
  at: number;
  weather: TodayWeather;
  alerts: WeatherAlertItem[];
}
const cache = new Map<string, Reading>();

/** The last reading, kept on the phone so Home still has today's advice when it is opened with no signal. */
const SAVED_KEY = 'agri.todayReading.v1';

/** The screens that show a reading: told when a newer one arrives by another way ("get it again" in Profile). */
const screens = new Set<(key: string, reading: Reading) => void>();

const remember = (key: string, reading: Reading): void => {
  cache.set(key, reading);
  screens.forEach((show) => show(key, reading));
  recordGlobalSync(reading.at);
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ key, ...reading }));
  } catch {
    // No room on the phone: the reading lives until the app is closed.
  }
};

/** The reading for a place: from memory, or the one saved on the phone. */
const recall = (key: string): Reading | undefined => {
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || 'null');
    if (saved?.key !== key || typeof saved.at !== 'number' || saved.at > Date.now() || typeof saved.weather?.temp !== 'number') return undefined;
    const reading: Reading = { at: saved.at, weather: saved.weather, alerts: Array.isArray(saved.alerts) ? saved.alerts : [] };
    cache.set(key, reading);
    return reading;
  } catch {
    return undefined;
  }
};

/** May this reading still stand as today's advice while a newer one is fetched, or when none can be? */
export const stillToday = (at: number, now: number = Date.now()): boolean =>
  now - at < SHOWN_AT_MOST_MS && dhakaDateString(new Date(at)) === dhakaDateString(new Date(now));

const readyState = (key: string, r: Reading): State => ({ status: 'ready', key, weather: r.weather, alerts: r.alerts, fetchedAt: r.at });

const keyFor = (c: Coordinates): string => `${c.latitude.toFixed(2)}_${c.longitude.toFixed(2)}`;

const inFlight = new Map<string, Promise<Reading>>();

/** Fetch today's reading for a place and remember it. Calls for the same place at the same time share one request. */
const loadReading = (
  location: Coordinates,
  key: string,
  options: { timeoutMs: number; retries: number }
): Promise<Reading> => {
  const running = inFlight.get(key);
  if (running) return running;
  const started = (async () => {
    const response = await fetchWithTimeout(
      `/api/weathernext-3?latitude=${location.latitude}&longitude=${location.longitude}&timezone=auto`,
      options
    );
    if (!response.ok) throw new Error(`weather status ${response.status}`);
    const feed = await readJsonWithTimeout<any>(response, options.timeoutMs);
    const weather = todayWeatherFromFeed(feed);
    if (!weather) throw new Error('weather feed had no current reading');
    const reading: Reading = { at: Date.now(), weather, alerts: sortAlerts(feed?.alerts) };
    remember(key, reading);
    return reading;
  })().finally(() => {
    if (inFlight.get(key) === started) inFlight.delete(key);
  });
  inFlight.set(key, started);
  return started;
};

/** How long the assistant waits for a reading that Home has not fetched yet. */
const ASK_READING_TIMEOUT_MS = 3500;

/**
 * Today's reading for a question to the assistant: the one Home shows (same
 * cache and same feed), fetched once when there is none yet. Null when there is
 * no place or no reading in time; the question is then asked without one.
 */
export async function getTodayReading(
  location: Coordinates | null | undefined
): Promise<{ readingAt: string; weather: TodayWeather } | null> {
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return null;
  const key = keyFor(location);
  try {
    const hit = recall(key);
    const reading = hit && Date.now() - hit.at < CACHE_MS ? hit : await loadReading(location, key, { timeoutMs: ASK_READING_TIMEOUT_MS, retries: 0 });
    return { readingAt: new Date(reading.at).toISOString(), weather: reading.weather };
  } catch (error) {
    console.warn('No weather reading for the assistant:', error);
    return null;
  }
}

/** Fetch today's reading again, however new the last one is. Null when it did not arrive; the old one is kept. */
export const freshTodayReading = async (location: Coordinates): Promise<TodayWeather | null> => {
  try {
    return (await loadReading(location, keyFor(location), { timeoutMs: 10000, retries: 1 })).weather;
  } catch (error) {
    console.warn('Could not fetch the weather again:', error);
    return null;
  }
};

/**
 * Today's weather numbers for the Home screen's signals, and the warnings that
 * came with them. The reading is fetched again when the farmer comes back to the
 * app and it is more than 15 minutes old; the old one stays on the screen (with
 * its time) meanwhile, but never past the day it was read on.
 */
export function useTodayWeather(location: Coordinates | null) {
  const key = location ? keyFor(location) : null;
  const [state, setState] = useState<State>(() => {
    const hit = key ? recall(key) : undefined;
    return key && hit && stillToday(hit.at) ? readyState(key, hit) : { status: 'idle' };
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!location || !key) {
      setState({ status: 'idle' });
      return;
    }
    const hit = recall(key);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      setState(readyState(key, hit));
      return;
    }

    let cancelled = false;
    // An older reading of today stays (with its time) until the new one arrives.
    const keepOr = (other: State) => (prev: State): State =>
      prev.status === 'ready' && prev.key === key && stillToday(prev.fetchedAt)
        ? prev
        : hit && stillToday(hit.at) ? readyState(key, hit) : other;
    setState(keepOr({ status: 'loading' }));
    (async () => {
      try {
        const reading = await loadReading(location, key, { timeoutMs: 10000, retries: 1 });
        if (!cancelled) setState(readyState(key, reading));
      } catch (error) {
        console.warn('Could not load today\'s weather:', error);
        if (!cancelled) setState(keepOr({ status: 'error' }));
      }
    })();

    return () => {
      cancelled = true;
    };
    // `key` stands in for `location`: a new object with the same place must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  useEffect(() => {
    if (!key) return;
    const show = (place: string, reading: Reading) => {
      if (place === key) setState(readyState(key, reading));
    };
    screens.add(show);
    return () => void screens.delete(show);
  }, [key]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useOnReturn(() => {
    if (!key || state.status === 'loading') return;
    if (state.status !== 'ready' || Date.now() - state.fetchedAt >= CACHE_MS) retry();
  });

  return { state, retry };
}
