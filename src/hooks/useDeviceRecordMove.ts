import { useEffect } from 'react';
import { useAuth } from '../components/AuthProvider';
import { announceRecordChange } from '../utils/recordEvents';

/** Same keys as services/seasons.ts and services/farmRecord.ts, checked here without loading the database code. */
const DEVICE_RECORD_KEYS = ['krishi_seasons_v1', 'krishi_plots_v1', 'krishi_sales_v1'];

const phoneHasRecord = (): boolean => {
  try {
    return DEVICE_RECORD_KEYS.some((key) => window.localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
};

/**
 * Moves a record kept on the phone into the account as soon as the farmer has
 * one (their first question starts a guest account). Before, only the profit and
 * farm record screens did this, so until one was opened Home, the assistant and
 * the morning briefing said there was no season.
 */
export function useDeviceRecordMove(): void {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!uid || !phoneHasRecord()) return;
    let cancelled = false;
    import('../services/deviceRecordMove')
      .then(({ withDeviceRecordMoved }) => withDeviceRecordMoved(uid, 60_000))
      .then(() => { if (!cancelled) announceRecordChange(); })
      .catch((error) => console.warn('Could not move the phone record:', error));
    return () => { cancelled = true; };
  }, [uid]);
}
