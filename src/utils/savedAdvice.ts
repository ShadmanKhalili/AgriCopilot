import type { PrescriptionData } from './prescriptionData';

/**
 * Advice sheets the farmer kept on this phone, newest first. Cleared when they
 * sign out (deviceData.ts), like everything else that is personal.
 */
const KEY = 'farmer_saved_prescriptions';
const MAX = 20;

export type SavedAdvice = PrescriptionData & { date?: string };

export const readSavedAdvice = (): SavedAdvice[] => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((item) => item && typeof item.crop === 'string' && typeof item.diseaseName === 'string') : [];
  } catch {
    return [];
  }
};

/** Keeps the whole sheet. The same sheet saved again replaces the old copy. Throws when the phone has no room. */
export const saveAdvice = (data: PrescriptionData, date: string): void => {
  const others = readSavedAdvice().filter((item) => !(data.rxId && item.rxId === data.rxId));
  localStorage.setItem(KEY, JSON.stringify([{ ...data, date }, ...others].slice(0, MAX)));
};

/** Sheets of someone whose sign-in ended without them asking for it: kept under their id, shown to nobody else. */
export const SET_ASIDE_PREFIX = 'agri.adviceOf.';

/** The sign-in ended from outside (a changed password): the sheets exist only here, so they wait for their owner. */
export const setAdviceAside = (uid: string): void => {
  try {
    const list = localStorage.getItem(KEY);
    if (list && readSavedAdvice().length > 0) localStorage.setItem(SET_ASIDE_PREFIX + uid, list);
  } catch {
    // No room or no storage: nothing more can be done here.
  }
};

/** The owner is back: their sheets return to the list. */
export const takeAdviceBack = (uid: string): void => {
  try {
    const kept = localStorage.getItem(SET_ASIDE_PREFIX + uid);
    if (!kept) return;
    const now = readSavedAdvice();
    const seen = new Set(now.map((item) => item.rxId));
    const back = (JSON.parse(kept) as SavedAdvice[]).filter((item) => !item?.rxId || !seen.has(item.rxId));
    localStorage.setItem(KEY, JSON.stringify([...now, ...back].slice(0, MAX)));
    localStorage.removeItem(SET_ASIDE_PREFIX + uid);
  } catch {
    // Left where it is for the next time.
  }
};
