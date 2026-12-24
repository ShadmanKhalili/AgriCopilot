import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { forceRefreshLocalCaches, formatCacheAge, getCacheSummary } from '../utils/offlineCache';
import type { Language } from '../utils/translations';
import { useNetworkStatus } from '../hooks/useNetworkStatus';

/** When weather and prices last reached this phone, and a button to fetch them again. */
export const DataStatusCard: React.FC<{ lang: Language }> = ({ lang }) => {
  const bn = lang === 'bn';
  const isOnline = useNetworkStatus();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => void getCacheSummary().then((s) => live && setLast(s.lastSyncTimestamp)).catch(() => undefined);
    read();
    window.addEventListener('agri:force-refresh-cache', read);
    window.addEventListener('storage', read);
    return () => {
      live = false;
      window.removeEventListener('agri:force-refresh-cache', read);
      window.removeEventListener('storage', read);
    };
  }, []);

  const refresh = async () => {
    setBusy(true);
    try {
      await forceRefreshLocalCaches();
      toast.success(bn ? 'নতুন তথ্য আনা হচ্ছে।' : 'Getting new information.');
    } catch (err) {
      console.error('Could not refresh the saved data:', err);
      toast.error(bn ? 'এখন আনা গেল না। আবার চেষ্টা করুন।' : 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 space-y-3">
      <div>
        <h4 className="text-base font-bold text-stone-900 dark:text-stone-100">{bn ? 'আবহাওয়া ও বাজার দরের তথ্য' : 'Weather and price information'}</h4>
        <p className="text-base text-stone-700 dark:text-stone-300">
          {last ? `${bn ? 'শেষ এসেছে' : 'Last received'}: ${formatCacheAge(last, lang)}` : bn ? 'এখনো কিছু আনা হয়নি।' : 'Nothing received yet.'}
        </p>
      </div>
      <button
        type="button"
        onClick={refresh}
        disabled={busy || !isOnline}
        className="w-full min-h-[48px] rounded-xl bg-emerald-800 text-white text-base font-bold flex items-center justify-center gap-2 disabled:opacity-60"
      >
        <RefreshCw className={`w-5 h-5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
        {!isOnline ? (bn ? 'ইন্টারনেট নেই' : 'No internet') : bn ? 'নতুন করে আনুন' : 'Get it again'}
      </button>
    </div>
  );
};
