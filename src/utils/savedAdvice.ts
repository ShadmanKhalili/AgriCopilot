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
