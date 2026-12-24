import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAppSettings } from '../context/AppSettingsContext';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { freshTodayReading } from '../hooks/useTodayWeather';
import { fetchOfficialBulletin } from '../services/marketPrices';
import { askForFreshData, formatCacheAge, getCacheSummary } from '../utils/offlineCache';
import type { Language } from '../utils/translations';

/**
 * When weather and prices last reached this phone, and a button to fetch them
 * again. What is saved stays until something newer has arrived, so pressing it
 * with a weak signal costs nothing. It never uses one of the farmer's AI calls.
 */
export const DataStatusCard: React.FC<{ lang: Language }> = ({ lang }) => {
  const bn = lang === 'bn';
  const isOnline = useNetworkStatus();
  const { location } = useAppSettings();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<number | null>(null);

  const read = () => void getCacheSummary().then((s) => setLast(s.lastSyncTimestamp)).catch(() => undefined);
  useEffect(() => {
    read();
    window.addEventListener('storage', read);
    return () => window.removeEventListener('storage', read);
  }, []);

  const refresh = async () => {
    setBusy(true);
    try {
      const [weather, prices] = await Promise.all([
        location ? freshTodayReading(location) : Promise.resolve(null),
        fetchOfficialBulletin().catch(() => null),
      ]);
      const arrived = location ? weather !== null : prices !== null && !prices.stale;
      if (arrived) {
        askForFreshData(); // the Weather screen, when it is open, reads again too
        toast.success(bn ? 'নতুন তথ্য এসেছে।' : 'New information has arrived.');
      } else {
        toast.error(bn ? 'এখন আনা গেল না। আগের তথ্য ফোনে রয়ে গেছে।' : 'Could not get it now. What was saved is still on the phone.');
      }
    } finally {
      read();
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
