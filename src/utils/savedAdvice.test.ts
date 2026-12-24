import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSavedAdvice, saveAdvice, setAdviceAside, takeAdviceBack } from './savedAdvice';

const sheet = (rxId: string, crop = 'Rice') => ({ rxId, crop, diseaseName: 'Blast' }) as any;

describe('saved advice sheets', () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] });
  });

  it('gives back what was saved, newest first, once per sheet', () => {
    saveAdvice(sheet('a'), '1 Dec');
    saveAdvice(sheet('b'), '2 Dec');
    saveAdvice(sheet('a', 'Jute'), '3 Dec');
    expect(readSavedAdvice().map((s) => [s.rxId, s.crop, s.date])).toEqual([['a', 'Jute', '3 Dec'], ['b', 'Rice', '2 Dec']]);
  });

  it('waits for the owner when the sign-in ended from outside', () => {
    saveAdvice(sheet('a'), '1 Dec');
    setAdviceAside('u1');
    delete store.farmer_saved_prescriptions;
    takeAdviceBack('u2');
    expect(readSavedAdvice()).toEqual([]);
    saveAdvice(sheet('b'), '2 Dec');
    takeAdviceBack('u1');
    expect(readSavedAdvice().map((s) => s.rxId)).toEqual(['b', 'a']);
    expect(Object.keys(store)).toEqual(['farmer_saved_prescriptions']);
  });

  it('keeps at most 20 and survives broken storage', () => {
    for (let i = 0; i < 25; i += 1) saveAdvice(sheet(`s${i}`), '');
    expect(readSavedAdvice()).toHaveLength(20);
    store.farmer_saved_prescriptions = '{oops';
    expect(readSavedAdvice()).toEqual([]);
  });
});
