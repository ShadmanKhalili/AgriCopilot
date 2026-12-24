import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { Language } from '../utils/translations';
import type { SeasonWithProgress } from '../services/seasons';
import { pickActiveSeason } from '../components/home/mySeasonView';
import { withStageDone } from '../utils/seasonStage';
import { onRecordChange } from '../utils/recordEvents';
import { useOnReturn } from './useOnReturn';

/**
 * The farmer's active season (Phase 13) for the Home cards, plus the
 * "হয়ে গেছে" tick that writes `completedStages` to it.
 *
 * Two Home cards use this (My season, and the crop calendar). They share one
 * load while both mount at once, and a tick made in one is announced to the
 * other through a window event, so they never disagree.
 */

/** Coming back to the app after this long reads the season again. */
const SEASON_FRESH_MS = 15 * 60 * 1000;

export const SEASON_PROGRESS_EVENT = 'krishi-season-progress';

export type ActiveSeasonState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error' }
  | { status: 'ready'; season: SeasonWithProgress };

/** The newest ticked list the screens know for each season (survives a card unmounting before an undo). */
const latestStages = new Map<string, number[]>();

/** A change to the active season that every card showing it should apply at once. */
type SeasonPatch = Partial<Pick<SeasonWithProgress, 'completedStages' | 'sowingDate'>>;

const announcePatch = (seasonId: string, patch: SeasonPatch): void => {
  if (patch.completedStages) latestStages.set(seasonId, patch.completedStages);
  try {
    window.dispatchEvent(new CustomEvent(SEASON_PROGRESS_EVENT, { detail: { seasonId, patch } }));
  } catch {
    // No window (tests): nothing is listening anyway.
  }
};

const announce = (seasonId: string, completedStages: number[]): void => announcePatch(seasonId, { completedStages });

/** One load of the seasons at a time per signed-in farmer; the database library loads on demand. */
let inflight: { uid: string | null; promise: Promise<SeasonWithProgress[]> } | null = null;
const loadSeasons = (uid: string | null): Promise<SeasonWithProgress[]> => {
  if (inflight && inflight.uid === uid) return inflight.promise;
  const promise = import('../services/seasons').then(({ listSeasons }) => listSeasons(uid));
  const entry = { uid, promise };
  inflight = entry;
  const clear = () => {
    if (inflight === entry) inflight = null;
  };
  promise.then(clear, clear);
  return promise;
};

interface TickArgs {
  uid: string | null;
  season: SeasonWithProgress;
  stageIndex: number;
  done: boolean;
  lang: Language;
}

/**
 * Tick (or un-tick) one calendar stage. The screens change at once; if the
 * save is refused or fails, that one stage goes back and a toast says so.
 */
async function tickSeasonStage(args: TickArgs): Promise<void> {
  const { uid, season, stageIndex, done, lang } = args;
  const bn = lang === 'bn';
  const toastId = `season-stage-${season.id}-${stageIndex}`;
  const before = latestStages.get(season.id) ?? season.completedStages ?? [];
  const after = withStageDone(before, stageIndex, done);
  if (after.length === before.length && after.every((n, i) => n === before[i])) return; // nothing changes

  announce(season.id, after);

  const fail = () => {
    announce(season.id, withStageDone(latestStages.get(season.id), stageIndex, !done));
    toast.dismiss(toastId);
    toast.error(bn ? 'এটি রাখা গেল না। আবার চেষ্টা করুন।' : 'Could not save this. Please try again.');
  };

  let pending: { saved: Promise<void> } | null = null;
  try {
    const { updateSeasonProgress } = await import('../services/farmRecord');
    pending = updateSeasonProgress(uid, season.id, { completedStages: after }, season);
  } catch (error) {
    console.warn('Could not tick the calendar stage:', error);
  }
  if (!pending) {
    fail();
    return;
  }
  pending.saved.catch((error) => {
    console.warn('The calendar tick was not saved:', error);
    fail();
  });

  if (!done) {
    toast.success(bn ? 'ফিরিয়ে নেওয়া হয়েছে' : 'Undone', { id: toastId });
    return;
  }
  // A tick can be taken back from the toast.
  toast(
    (t) =>
      createElement(
        'div',
        { className: 'flex items-center gap-2' },
        createElement('span', { className: 'text-base font-bold' }, bn ? 'হয়ে গেছে, লেখা হলো' : 'Marked as done'),
        createElement(
          'button',
          {
            type: 'button',
            className: 'min-h-[48px] min-w-[48px] px-3 rounded-xl text-base font-bold text-emerald-800 underline',
            onClick: () => {
              toast.dismiss(t.id);
              void tickSeasonStage({ ...args, done: false });
            },
          },
          bn ? 'ফিরিয়ে নিন' : 'Undo'
        )
      ),
    { id: toastId, duration: 6000 }
  );
}

/**
 * Save the sowing date on the season (device or account). The cards change at
 * once; if the save fails the date goes back and a toast says so.
 */
async function saveSeasonSowingDate(uid: string | null, season: SeasonWithProgress, sowingDate: string, lang: Language): Promise<void> {
  const bn = lang === 'bn';
  const previous = season.sowingDate;
  const previousStages = latestStages.get(season.id) ?? season.completedStages ?? [];
  announcePatch(season.id, { sowingDate });
  const fail = () => {
    announcePatch(season.id, { sowingDate: previous, completedStages: previousStages });
    toast.error(bn ? 'লাগানোর তারিখ রাখা গেল না। আবার চেষ্টা করুন।' : 'Could not save the planting date. Please try again.');
  };
  let pending: { item: SeasonWithProgress; saved: Promise<void> } | null = null;
  try {
    const { updateSeasonProgress } = await import('../services/farmRecord');
    pending = updateSeasonProgress(uid, season.id, { sowingDate }, season);
  } catch (error) {
    console.warn('Could not save the sowing date:', error);
  }
  if (!pending) {
    fail();
    return;
  }
  // The ticks may have been reset with a new date; take what the service kept.
  announcePatch(season.id, { sowingDate, completedStages: pending.item.completedStages ?? previousStages });
  pending.saved.catch((error) => {
    console.warn('The sowing date was not saved:', error);
    fail();
  });
}

/**
 * The active season (newest not harvested: `pickActiveSeason`) with its
 * progress, and `setStageDone` to tick or un-tick a calendar stage.
 * `uid` null means this device's own copy. `reload` loads again after an
 * error; `attempt` counts the reloads, for effects that depend on them.
 *
 * Home stays mounted behind the other screens. When the record changes there,
 * or the farmer comes back to the app after a while, the season is read again
 * quietly (the card keeps what it shows). `active` false (another screen is in
 * front) puts that off until Home is opened, so hidden cards read nothing.
 */
export function useActiveSeason(uid: string | null, lang: Language, active = true) {
  const [state, setState] = useState<ActiveSeasonState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const quiet = useRef(false);
  const loadedAt = useRef(0);
  const outdated = useRef(false);

  const refresh = useCallback(() => {
    outdated.current = false;
    quiet.current = true;
    inflight = null; // a load that started before the change would miss it
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => onRecordChange(() => {
    outdated.current = true;
    if (active) refresh();
  }), [active, refresh]);

  useEffect(() => {
    if (active && outdated.current) refresh();
  }, [active, refresh]);

  useOnReturn(() => {
    if (Date.now() - loadedAt.current < SEASON_FRESH_MS) return;
    outdated.current = true;
    if (active) refresh();
  });

  useEffect(() => {
    let cancelled = false;
    const wasQuiet = quiet.current;
    quiet.current = false;
    if (!wasQuiet) setState({ status: 'loading' });
    loadedAt.current = Date.now();
    loadSeasons(uid)
      .then((seasons) => {
        if (cancelled) return;
        const season = pickActiveSeason(seasons);
        if (!season) {
          setState({ status: 'none' });
          return;
        }
        latestStages.set(season.id, season.completedStages ?? []);
        setState({ status: 'ready', season });
      })
      .catch((error) => {
        console.warn('Could not load the season for Home:', error);
        loadedAt.current = 0; // so coming back online tries again
        // A quiet refresh that fails keeps what is on the screen.
        if (!cancelled) setState((prev) => (wasQuiet && prev.status !== 'loading' ? prev : { status: 'error' }));
      });
    return () => {
      cancelled = true;
    };
  }, [uid, attempt]);

  useEffect(() => {
    const onProgress = (event: Event) => {
      const detail = (event as CustomEvent<{ seasonId: string; patch: SeasonPatch }>).detail;
      if (!detail?.patch) return;
      setState((prev) =>
        prev.status === 'ready' && prev.season.id === detail.seasonId
          ? { status: 'ready', season: { ...prev.season, ...detail.patch } }
          : prev
      );
    };
    window.addEventListener(SEASON_PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(SEASON_PROGRESS_EVENT, onProgress);
  }, []);

  const reload = useCallback(() => {
    quiet.current = false;
    setAttempt((n) => n + 1);
  }, []);

  const setStageDone = useCallback(
    (stageIndex: number, done: boolean) => {
      if (state.status !== 'ready') return;
      void tickSeasonStage({ uid, season: state.season, stageIndex, done, lang });
    },
    [state, uid, lang]
  );

  const setSowingDate = useCallback(
    (sowingDate: string) => {
      if (state.status !== 'ready') return;
      void saveSeasonSowingDate(uid, state.season, sowingDate, lang);
    },
    [state, uid, lang]
  );

  return { state, attempt, reload, setStageDone, setSowingDate };
}
