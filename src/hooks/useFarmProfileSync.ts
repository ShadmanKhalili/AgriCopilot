import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../components/AuthProvider';
import { useAppSettings } from '../context/AppSettingsContext';
import { useCropPlan } from './useCropPlan';
import { useLandAnswers } from './useLandAnswers';
import { BEFORE_SIGN_OUT_EVENT, type BeforeSignOutEvent } from '../utils/deviceData';
import { saveQueue } from '../utils/saveQueue';
import {
  farmProfileKey,
  hasOnboardingAnswers,
  mergeFarmProfile,
  readFarmProfile,
  readSyncedDoc,
  readSyncedUid,
  shouldServerWin,
  toFarmProfileDoc,
  writeFarmProfile,
  writeSyncedDoc,
  writeSyncedUid,
  type FarmProfileDoc,
} from '../services/farmProfile';

/** Wait this long after the last change before writing, so a burst is one write. */
export const FARM_PROFILE_DEBOUNCE_MS = 2000;

const isOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;

const urlHasLang = (): boolean => {
  try {
    const value = new URLSearchParams(window.location.search).get('lang');
    return value === 'en' || value === 'bn';
  } catch {
    return false;
  }
};

/**
 * Mirrors the farmer's onboarding answers into `users/{uid}/farm_profile/main`
 * for any signed-in user (guests included), and restores them on a new device.
 *
 * - First run per account: read the server document and merge it with the
 *   device field by field (device wins where it has a value; the server fills
 *   the gaps and is copied into the app). If a different account last synced
 *   on this device, the server wins instead. The merged profile is written back.
 * - After that, any change to language, place, position, main crop, crop
 *   plan or the land answers (not for guests) is saved (2 s debounce) when it differs from what
 *   was last read or written. The account is read again first, so a phone that was left open
 *   does not write its old values over newer ones from the farmer's other phone.
 * - Never writes before the server read has succeeded, so a failed read can
 *   not wipe a profile that exists. Offline: waits and retries on 'online'.
 *
 * Needs both AppSettingsProvider and AuthProvider above it. Never throws.
 */
export function useFarmProfileSync(): void {
  const { user, isGuest } = useAuth();
  const uid = user?.uid ?? null;
  const { lang, setLang, place, setPlace, location, setLocation, mainCrop, setMainCrop } = useAppSettings();
  const [cropPlan, setCropPlan] = useCropPlan();
  // Phase 14 land answers: in the account only for a signed-in farmer who is
  // not a guest; a guest keeps them on this device.
  const [landAnswers, setLandAnswers] = useLandAnswers();
  const syncLand = !isGuest;
  const landDecimals = syncLand ? landAnswers.landDecimals : null;
  const landTenure = syncLand ? landAnswers.landTenure : null;

  // Bumped on the browser's 'online' event to re-run a read or write that was skipped.
  const [onlineTick, setOnlineTick] = useState(0);
  // The uid whose server profile has been read; writes wait for it.
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  // Key of the profile the server is known to hold (read or last written).
  const serverKey = useRef<{ uid: string; key: string | null } | null>(null);

  const doc = useMemo(
    () => toFarmProfileDoc({ lang, mainCrop, place, location, cropPlan, landDecimals, landTenure }),
    [lang, mainCrop, place, location, cropPlan, landDecimals, landTenure]
  );
  const docKey = useMemo(() => farmProfileKey(doc), [doc]);

  // Always-current view for the async restore, which must not act on stale values.
  const latest = useRef({ doc, lang, setLang, setPlace, setLocation, setMainCrop, setCropPlan, location, syncLand, setLandAnswers });
  latest.current = { doc, lang, setLang, setPlace, setLocation, setMainCrop, setCropPlan, location, syncLand, setLandAnswers };
  const firstLang = useRef(lang);

  /** Put a merged profile into the app, touching only what differs. */
  const applyToDevice = useCallback((merged: FarmProfileDoc) => {
    const now = latest.current;
    const differs = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
    // The location goes first because setLocation clears the place.
    const locationChanged = !!merged.location && differs(merged.location, now.doc.location);
    if (locationChanged && merged.location) now.setLocation(merged.location);
    if (locationChanged || differs(merged.place, now.doc.place)) now.setPlace(merged.place);
    if (differs(merged.mainCrop, now.doc.mainCrop)) now.setMainCrop(merged.mainCrop);
    if (differs(merged.cropPlan, now.doc.cropPlan)) now.setCropPlan(merged.cropPlan);
    if (merged.lang !== now.lang) now.setLang(merged.lang);
    if (now.syncLand && (differs(merged.landDecimals, now.doc.landDecimals) || differs(merged.landTenure, now.doc.landTenure))) {
      now.setLandAnswers({ landDecimals: merged.landDecimals ?? null, landTenure: merged.landTenure ?? null });
    }
  }, []);

  const currentUid = useRef(uid);
  currentUid.current = uid;

  type Job = { uid: string; doc: FarmProfileDoc; key: string };

  /**
   * Save a change. The farmer's other phone may have written since this one last
   * looked, so the account is read again first and only what changed HERE since
   * then goes over it. True when the account has it.
   */
  const send = useCallback(async (job: Job): Promise<boolean> => {
    try {
      const server = await readFarmProfile(job.uid);
      const base = readSyncedDoc(job.uid);
      const merged = server
        ? mergeFarmProfile(job.doc, server, { base, deviceLangChosen: !base || base.lang !== job.doc.lang })
        : job.doc;
      const key = farmProfileKey(merged);
      if (!server || farmProfileKey(server) !== key) await writeFarmProfile(job.uid, merged);
      if (currentUid.current !== job.uid) return true; // somebody else is here now: leave their phone alone
      if (serverKey.current?.uid === job.uid) serverKey.current = { uid: job.uid, key };
      writeSyncedDoc(job.uid, merged);
      // Anything the farmer changed while this was on its way stays as it is.
      const now = latest.current.doc;
      applyToDevice(mergeFarmProfile(now, merged, { base: job.doc, deviceLangChosen: now.lang !== job.doc.lang }));
      return true;
    } catch (error: any) {
      // The queue keeps it, so the next change, reconnect or sign-out tries again.
      console.warn('[farm profile] could not save the profile', error?.code || error);
      return currentUid.current !== job.uid; // that person has left: nobody can send it any more
    }
  }, [applyToDevice]);

  // The write waiting for the debounce, with the uid it is meant for. Without
  // internet it stays waiting; 'online' re-runs the write effect.
  const [queue] = useState(() => saveQueue<Job>(send, isOnline));
  const flush = queue.flush;

  useEffect(() => {
    const retry = () => setOnlineTick((n) => n + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);

  // 1. First run per account: read the server profile, restore if this device is empty.
  useEffect(() => {
    if (!uid || !isOnline()) return;
    if (serverKey.current?.uid === uid) return;
    let cancelled = false;

    (async () => {
      try {
        const server = await readFarmProfile(uid);
        if (cancelled) return;
        const now = latest.current;

        if (server) {
          // Per-field merge: the device wins where it has a value, the server fills
          // the gaps. A different account signing in on this device: the server wins.
          const serverWins = shouldServerWin(readSyncedUid(), uid, true);
          // Keep a language the farmer picked since the page opened, or a ?lang= link.
          const picked = now.lang !== firstLang.current || urlHasLang();
          const base = readSyncedDoc(uid);
          const deviceLangChosen =
            picked || (hasOnboardingAnswers(now.doc) && !serverWins && !(base && base.lang === now.lang));
          const merged = mergeFarmProfile(now.doc, server, { serverWins, deviceLangChosen, base });

          applyToDevice(merged);
        }
        writeSyncedUid(uid);
        if (server) writeSyncedDoc(uid, server);

        // What the server holds, so a restore (or an unchanged device) triggers no write.
        serverKey.current = { uid, key: server ? farmProfileKey(server) : null };
        setLoadedUid(uid);
      } catch (error) {
        if (!cancelled) console.warn('[farm profile] could not read the saved profile', (error as any)?.code || error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [uid, onlineTick]);

  // 2. Write changes (debounced) once the server profile is known.
  useEffect(() => {
    if (!uid || loadedUid !== uid || serverKey.current?.uid !== uid) return;
    // While a save is on its way the account is about to change: a value put back
    // to what it was must then be sent as well.
    if (serverKey.current.key === docKey && !queue.sending()) {
      if (queue.waiting()?.uid === uid) queue.drop(); // changed back: nothing to send
      return;
    }
    queue.put({ uid, doc, key: docKey });
    if (!isOnline()) return; // the 'online' event bumps onlineTick and re-runs this
    const timer = setTimeout(() => void flush(), FARM_PROFILE_DEBOUNCE_MS);

    // Only the timer goes; the pending write stays so a flush can still send it.
    return () => clearTimeout(timer);
  }, [uid, loadedUid, docKey, doc, onlineTick, queue, flush]);

  // Send a pending write when the page is hidden or closed, and when this
  // account's sync ends (uid change or unmount), instead of dropping it.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const onClose = () => void flush();
    // Signing out empties the phone, so say whether the account has everything.
    const onSignOut = (event: Event) => {
      const work = (event as BeforeSignOutEvent).detail;
      if (!uid || !Array.isArray(work)) return;
      if (loadedUid === uid) {
        work.push(flush());
        return;
      }
      // The account was never read (no signal since the app opened).
      const base = readSyncedDoc(uid);
      const now = latest.current.doc;
      work.push(Promise.resolve(base ? farmProfileKey(base) === farmProfileKey(now) : !hasOnboardingAnswers(now)));
    };
    window.addEventListener('pagehide', onClose);
    window.addEventListener(BEFORE_SIGN_OUT_EVENT, onSignOut);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onClose);
      window.removeEventListener(BEFORE_SIGN_OUT_EVENT, onSignOut);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flush, uid, loadedUid]);

  useEffect(() => () => void flush(), [uid, flush]);
}
