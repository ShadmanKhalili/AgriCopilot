import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firestore', () => ({ db: {} }));
vi.mock('../firebase', () => ({ auth: { currentUser: null } }));
vi.mock('../appCheck', () => ({ getAppCheckHeader: async () => ({}) }));
vi.mock('firebase/firestore', () => ({}));

import { addSale, savePlot } from './farmRecord';
import { writeLocalStore } from './seasons';
import { DeviceStorageError, RECORDS_EVENT } from '../utils/recordEvents';

/** Signed out, everything is kept on the phone. A full phone must not say "saved". */
const stub = (setItem: () => void) => {
  const dispatched: string[] = [];
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem, removeItem: () => {} },
    dispatchEvent: (e: Event) => { dispatched.push(e.type); return true; },
  });
  return dispatched;
};
afterEach(() => vi.unstubAllGlobals());

const attempts = () => [
  savePlot(null, { name: 'Home field', landSize: 33, landUnit: 'decimal', tenure: 'own' })!.saved,
  addSale(null, 's1', { quantityMon: 5, pricePerMon: 1000, buyerType: 'trader', date: '2026-12-01' })!.saved,
];

describe('a phone with no storage left', () => {
  it('reports the failed save', async () => {
    const dispatched = stub(() => { throw new Error('QuotaExceededError'); });
    for (const saved of attempts()) await expect(saved).rejects.toBeInstanceOf(DeviceStorageError);
    expect(writeLocalStore({ seasons: [], expenses: [] })).toBe(false);
    expect(dispatched).toEqual([]);
  });

  it('saves and tells the screens when there is room', async () => {
    const dispatched = stub(() => {});
    for (const saved of attempts()) await expect(saved).resolves.toBeUndefined();
    expect(dispatched.length).toBeGreaterThan(0);
    expect(new Set(dispatched)).toEqual(new Set([RECORDS_EVENT]));
  });
});
