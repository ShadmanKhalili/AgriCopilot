import { WifiOff } from 'lucide-react';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import type { Language } from '../utils/translations';

/** One line under the header while the phone is offline. It takes its own space, so it never covers the menu. */
export default function OfflineBanner({ lang }: { lang: Language }) {
  const isOnline = useNetworkStatus();
  return (
    <div role="status" aria-live="polite" className="shrink-0">
      {!isOnline && (
        <p className="flex items-center justify-center gap-2 bg-amber-100 px-3 py-2 text-center text-base font-bold leading-snug text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          <WifiOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{lang === 'bn' ? 'ইন্টারনেট নেই। শুধু আগে আনা তথ্য দেখা যাবে।' : 'No internet. Only what was loaded before can be shown.'}</span>
        </p>
      )}
    </div>
  );
}
