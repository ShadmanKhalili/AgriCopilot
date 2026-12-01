import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOREAD_DAY_KEY,
  AUTOREAD_KEY,
  getAutoReadPref,
  getLastAutoReadDay,
  setAutoReadPref,
  setLastAutoReadDay,
  shouldAutoRead,
} from './briefingPrefs';

describe('shouldAutoRead', () => {
  it('is true only when on and not yet read today', () => {
    expect(shouldAutoRead('on', null, '2026-12-01')).toBe(true);
    expect(shouldAutoRead('on', '2026-11-30', '2026-12-01')).toBe(true);
    expect(shouldAutoRead('on', '2026-12-01', '2026-12-01')).toBe(false);
    expect(shouldAutoRead('off', null, '2026-12-01')).toBe(false);
    expect(shouldAutoRead(null, null, '2026-12-01')).toBe(false);
  });
});

describe('stored preferences', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is null until the farmer chooses, then remembers the choice', () => {
    expect(getAutoReadPref()).toBeNull();
    setAutoReadPref('on');
    expect(store.get(AUTOREAD_KEY)).toBe('on');
    expect(getAutoReadPref()).toBe('on');
    setAutoReadPref('off');
    expect(getAutoReadPref()).toBe('off');
    setAutoReadPref(null);
    expect(getAutoReadPref()).toBeNull();
  });

  it('ignores a value it does not know', () => {
    store.set(AUTOREAD_KEY, 'maybe');
    expect(getAutoReadPref()).toBeNull();
  });

  it('keeps the last auto-read day, and only a real day', () => {
    expect(getLastAutoReadDay()).toBeNull();
    setLastAutoReadDay('2026-12-01');
    expect(store.get(AUTOREAD_DAY_KEY)).toBe('2026-12-01');
    expect(getLastAutoReadDay()).toBe('2026-12-01');
    setLastAutoReadDay('today');
    expect(getLastAutoReadDay()).toBe('2026-12-01');
    store.set(AUTOREAD_DAY_KEY, 'garbage');
    expect(getLastAutoReadDay()).toBeNull();
  });

  it('never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    });
    expect(getAutoReadPref()).toBeNull();
    expect(getLastAutoReadDay()).toBeNull();
    expect(() => setAutoReadPref('on')).not.toThrow();
    expect(() => setLastAutoReadDay('2026-12-01')).not.toThrow();
  });

  it('works with no storage at all', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(getAutoReadPref()).toBeNull();
    expect(() => setAutoReadPref('off')).not.toThrow();
  });
});
