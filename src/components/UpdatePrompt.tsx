import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { useAppSettings } from '../context/AppSettingsContext';
import { isNewVersionLive } from '../utils/appUpdate';

const CHECK_EVERY_MS = 30 * 60 * 1000;
const TOAST_ID = 'app-update';

/**
 * Offers a reload when a newer version of the app is live. It never reloads by
 * itself: the farmer may be in the middle of a form or a live call. It looks
 * when the app comes back to the front (at most every 30 minutes) and when a
 * screen's file could not be loaded.
 */
export default function UpdatePrompt() {
  const { lang } = useAppSettings();
  const bn = lang === 'bn';

  useEffect(() => {
    let lastCheck = Date.now();
    let dismissed = false;

    const check = async (force: boolean) => {
      if (document.visibilityState !== 'visible') return;
      if (!force && (dismissed || Date.now() - lastCheck < CHECK_EVERY_MS)) return;
      lastCheck = Date.now();
      if (!(await isNewVersionLive())) return;
      toast(
        (t) => (
          <div className="flex flex-col gap-2 text-base">
            <span className="font-bold">{bn ? 'অ্যাপের নতুন সংস্করণ এসেছে।' : 'A new version of the app is ready.'}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[48px] flex-1 rounded-xl bg-emerald-700 px-4 font-bold text-white"
              >
                {bn ? 'এখনই নিন' : 'Update now'}
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissed = true;
                  toast.dismiss(t.id);
                }}
                className="min-h-[48px] rounded-xl border border-slate-300 px-4 font-bold text-slate-700"
              >
                {bn ? 'পরে' : 'Later'}
              </button>
            </div>
          </div>
        ),
        { id: TOAST_ID, duration: Infinity, position: 'bottom-center', style: { marginBottom: 88 } }
      );
    };

    const onVisible = () => void check(false);
    const onLoadFailed = () => void check(true);
    const timer = setInterval(onVisible, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('vite:preloadError', onLoadFailed);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('vite:preloadError', onLoadFailed);
    };
  }, [bn]);

  return null;
}
