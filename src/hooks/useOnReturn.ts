import { useEffect, useRef } from 'react';

/**
 * Runs `onReturn` when the farmer comes back to the app: the screen is unlocked,
 * another app is closed, or the internet returns. An installed app can stay in
 * memory for days, so a screen that only loads when it opens would keep showing
 * yesterday's advice as today's. While the app stays in front it also runs every
 * `everyMs`. The callback decides whether anything is old enough to load again.
 */
export function useOnReturn(onReturn: () => void, everyMs = 5 * 60 * 1000): void {
  const latest = useRef(onReturn);
  latest.current = onReturn;

  useEffect(() => {
    const run = () => {
      if (document.visibilityState === 'visible') latest.current();
    };
    document.addEventListener('visibilitychange', run);
    window.addEventListener('pageshow', run);
    window.addEventListener('online', run);
    const timer = window.setInterval(run, everyMs);
    return () => {
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('pageshow', run);
      window.removeEventListener('online', run);
      window.clearInterval(timer);
    };
  }, [everyMs]);
}
