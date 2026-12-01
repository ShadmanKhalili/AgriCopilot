/**
 * The farmer's choice about reading the daily briefing aloud by itself, kept on
 * this phone only. Every storage access is guarded: a private window or a full
 * disk must never break Home.
 */

export type AutoReadPref = 'on' | 'off';

export const AUTOREAD_KEY = 'agri.briefing.autoread';
export const AUTOREAD_DAY_KEY = 'agri.briefing.autoread.day';

const read = (key: string): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string | null): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is blocked or full; the choice just is not remembered.
  }
};

/** 'on' or 'off' when the farmer chose, null when they were never asked (or the value is unknown). */
export const getAutoReadPref = (): AutoReadPref | null => {
  const value = read(AUTOREAD_KEY);
  return value === 'on' || value === 'off' ? value : null;
};

/** Remember the choice; null forgets it (the question is asked again). */
export const setAutoReadPref = (pref: AutoReadPref | null): void => {
  write(AUTOREAD_KEY, pref === 'on' || pref === 'off' ? pref : null);
};

/** The Dhaka day ('YYYY-MM-DD') the briefing was last read aloud by itself, or null. */
export const getLastAutoReadDay = (): string | null => {
  const value = read(AUTOREAD_DAY_KEY);
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
};

export const setLastAutoReadDay = (day: string): void => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) write(AUTOREAD_DAY_KEY, day);
};

/** True only when the farmer turned auto-read on and it has not already read today. */
export const shouldAutoRead = (pref: AutoReadPref | null, lastDay: string | null, today: string): boolean =>
  pref === 'on' && lastDay !== today;
