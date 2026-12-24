/**
 * The steps before and after sign-out, so a shared phone does not keep one
 * farmer's record, photos, place or alerts for the next person.
 */

import { BEFORE_SIGN_OUT_EVENT, clearPersonalDeviceData } from '../utils/deviceData';
import { clearBriefingCaches } from './briefing';
import { hasDeviceRecord, withDeviceRecordMoved } from './deviceRecordMove';
import { disableNotifications } from './pushNotifications';

/** How long sign-out waits for the last records to reach the account. */
export const SEND_WAIT_MS = 5000;

const within = async <T>(work: Promise<T>, ms: number, late: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(late), ms); })]);
  } catch {
    return late;
  } finally {
    clearTimeout(timer);
  }
};

const loadFirestore = async () => {
  const [fs, { db }] = await Promise.all([import('firebase/firestore'), import('../firestore')]);
  return { ...fs, db };
};

/** Send whatever is still waiting on this phone. True when the account has it all. */
export const sendWhatIsWaiting = async (uid: string, waitMs = SEND_WAIT_MS): Promise<boolean> => {
  const work: Promise<boolean>[] = [];
  window.dispatchEvent(new CustomEvent(BEFORE_SIGN_OUT_EVENT, { detail: work }));
  const saved = await within(Promise.all(work).then((done) => done.every(Boolean)), waitMs, false);
  if (!saved) return false;
  await withDeviceRecordMoved(uid, waitMs);
  if (hasDeviceRecord()) return false;
  const sent = loadFirestore().then(async ({ db, waitForPendingWrites }) => {
    await waitForPendingWrites(db);
    return true;
  });
  return within(sent, waitMs, false);
};

/** Stop this phone's alerts for the account. Must run while still signed in. */
export const stopAlerts = async (waitMs = SEND_WAIT_MS): Promise<void> => {
  await within(disableNotifications().then(() => undefined), waitMs, undefined);
};

/** Forget one person's saved morning briefings on this phone. */
export const forgetBriefings = (uid: string): Promise<void> => clearBriefingCaches(uid);

/**
 * After sign-out: remove what this phone kept. `allSent` false means Firestore
 * still holds records for that account that never reached the server. Those stay
 * in Firestore's own store (only that account can send them) and go out when
 * the farmer signs in on this phone again.
 */
export const forgetPerson = async (uid: string, allSent: boolean): Promise<void> => {
  await clearBriefingCaches(uid);
  clearPersonalDeviceData();
  if (!allSent) return;
  const cleared = loadFirestore().then(async ({ db, terminate, clearIndexedDbPersistence }) => {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  });
  await within(cleared, SEND_WAIT_MS, undefined);
};
