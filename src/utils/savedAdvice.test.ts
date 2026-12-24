import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSavedAdvice, saveAdvice } from './savedAdvice';

const sheet = (rxId: string, crop = 'Rice') => ({ rxId, crop, diseaseName: 'Blast' }) as any;

describe('saved advice sheets', () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) });
  });

  it('gives back what was saved, newest first, once per sheet', () => {
    saveAdvice(sheet('a'), '1 Dec');
    saveAdvice(sheet('b'), '2 Dec');
    saveAdvice(sheet('a', 'Jute'), '3 Dec');
    expect(readSavedAdvice().map((s) => [s.rxId, s.crop, s.date])).toEqual([['a', 'Jute', '3 Dec'], ['b', 'Rice', '2 Dec']]);
  });

  it('keeps at most 20 and survives broken storage', () => {
    for (let i = 0; i < 25; i += 1) saveAdvice(sheet(`s${i}`), '');
    expect(readSavedAdvice()).toHaveLength(20);
    store.farmer_saved_prescriptions = '{oops';
    expect(readSavedAdvice()).toEqual([]);
  });
});
