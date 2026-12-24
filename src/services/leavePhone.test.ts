import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({ onPhone: false, pending: Promise.resolve() as Promise<void>, calls: [] as string[] }));

vi.mock('../firestore', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  waitForPendingWrites: () => s.pending,
  terminate: async () => void s.calls.push('terminate'),
  clearIndexedDbPersistence: async () => void s.calls.push('clearDb'),
}));
vi.mock('./briefing', () => ({ clearBriefingCaches: async (uid: string) => void s.calls.push(`briefing ${uid}`) }));
vi.mock('./deviceRecordMove', () => ({ hasDeviceRecord: () => s.onPhone, withDeviceRecordMoved: async () => undefined }));
vi.mock('./pushNotifications', () => ({ disableNotifications: async () => (s.calls.push('alerts off'), { ok: true }) }));

import { BEFORE_SIGN_OUT_EVENT, staysOnPhone } from '../utils/deviceData';
import { forgetPerson, sendWhatIsWaiting, stopAlerts } from './leavePhone';

const store = new Map<string, string>();
const localStorage = {
  get length() { return store.size; },
  key: (i: number) => [...store.keys()][i] ?? null,
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const page = Object.assign(new EventTarget(), { localStorage, sessionStorage: { length: 0, key: () => null, removeItem: () => {} } });
vi.stubGlobal('window', page);
afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  store.clear();
  s.onPhone = false;
  s.pending = Promise.resolve();
  s.calls = [];
});

describe('leaving a shared phone', () => {
  it('removes everything personal and keeps the look of the app and public prices', async () => {
    const personal = [
      'smart_krishi_global_location', 'krishi_place', 'krishi_main_crop', 'krishi_crop_plan', 'krishi_land_answers_v1',
      'krishi_plots_v1', 'krishi_seasons_v1', 'krishi_sales_v1', 'farmer_saved_prescriptions', 'agri.expertReadAt.v1',
      'agricopilot.farmProfile.syncedUid', 'krishi_farmer_profile_u1', 'krishi_farmer_events_u1', 'krishi_recovery_log_d1',
      'agri_cached_weather_best_24.0_89.1', 'something_added_next_year',
    ];
    const shared = ['krishi_lang', 'krishi_theme', 'krishi_ui_mode', 'krishi_onboarded', 'agri.marketBulletin.v1', 'agri_cached_market_rice_x'];
    for (const key of [...personal, ...shared]) localStorage.setItem(key, '1');
    await forgetPerson('u1', true);
    expect(personal.filter((k) => localStorage.getItem(k) !== null)).toEqual([]);
    expect(shared.filter((k) => localStorage.getItem(k) === null)).toEqual([]);
    expect(s.calls).toEqual(['briefing u1', 'terminate', 'clearDb']);
    expect(staysOnPhone('firestore_clients_x')).toBe(true);
  });

  it('keeps the unsent records of the account when they could not be sent', async () => {
    await forgetPerson('u1', false);
    expect(s.calls).toEqual(['briefing u1']);
  });

  it('knows whether everything reached the account', async () => {
    const heard = vi.fn();
    page.addEventListener(BEFORE_SIGN_OUT_EVENT, heard);
    expect(await sendWhatIsWaiting('u1', 50)).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    s.pending = new Promise(() => {}); // no internet: never confirmed
    expect(await sendWhatIsWaiting('u1', 20)).toBe(false);
    s.pending = Promise.resolve();
    s.onPhone = true; // the phone's own record could not be moved
    expect(await sendWhatIsWaiting('u1', 20)).toBe(false);
  });

  it('waits for a change that is still being saved, and says so when it could not be', async () => {
    let answer = Promise.resolve(true);
    const saver = (e: Event) => void (e as CustomEvent<Promise<boolean>[]>).detail.push(answer);
    page.addEventListener(BEFORE_SIGN_OUT_EVENT, saver);
    expect(await sendWhatIsWaiting('u1', 50)).toBe(true);
    answer = Promise.resolve(false);
    expect(await sendWhatIsWaiting('u1', 50)).toBe(false);
    answer = new Promise(() => {});
    expect(await sendWhatIsWaiting('u1', 20)).toBe(false);
    page.removeEventListener(BEFORE_SIGN_OUT_EVENT, saver);
  });

  it('turns the alerts of this phone off', async () => {
    await stopAlerts();
    expect(s.calls).toEqual(['alerts off']);
  });
});
