import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const blobs = new Map<string, unknown>();
const getStoreMock = vi.fn((name: string) => ({
  get: async (key: string) => blobs.get(`${name}/${key}`) ?? null,
  setJSON: async (key: string, value: unknown) => {
    blobs.set(`${name}/${key}`, value);
  },
}));
vi.mock('@netlify/blobs', () => ({ getStore: (name: string) => getStoreMock(name) }));

import { readableBulletin, readStoredBulletin, saveStoredBulletin, type StoredBulletin } from './bulletin-store.ts';

const bulletin = (extra: Partial<StoredBulletin> = {}): StoredBulletin => ({
  source: 'DAM',
  sourceUrl: 'https://example.test',
  fetchedAt: new Date(Date.now() - 60_000).toISOString(),
  bulletinDate: null,
  items: [{ name: 'পেঁয়াজ - দেশী', low: 60, high: 64, changePct: null, direction: 'flat' }],
  ...extra,
});

const deployContext = (context: string | undefined) =>
  vi.stubGlobal('Netlify', context ? { context: { deploy: { context } } } : undefined);

beforeEach(() => {
  blobs.clear();
  getStoreMock.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bulletin store', () => {
  it('gives back exactly what was saved', async () => {
    deployContext('production');
    const saved = bulletin();
    expect(await saveStoredBulletin(saved)).toBe(true);
    expect(await readStoredBulletin()).toEqual(saved);
  });

  it('never lets a deploy preview write the prices the live site shows', async () => {
    deployContext('deploy-preview');
    await saveStoredBulletin(bulletin());
    deployContext('production');
    expect(await readStoredBulletin()).toBeNull();
    // Unknown is not production either.
    deployContext(undefined);
    await saveStoredBulletin(bulletin());
    deployContext('production');
    expect(await readStoredBulletin()).toBeNull();
  });

  it('answers null or false, never an error, when there is no store', async () => {
    getStoreMock.mockImplementation(() => {
      throw Object.assign(new Error('no environment'), { name: 'MissingBlobsEnvironmentError' });
    });
    expect(await readStoredBulletin()).toBeNull();
    expect(await saveStoredBulletin(bulletin())).toBe(false);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('refuses a copy it cannot trust', () => {
    expect(readableBulletin(null)).toBeNull();
    expect(readableBulletin({})).toBeNull();
    expect(readableBulletin(bulletin({ fetchedAt: 'yesterday' }))).toBeNull();
    expect(readableBulletin(bulletin({ fetchedAt: new Date(Date.now() + 3_600_000).toISOString() }))).toBeNull();
    expect(readableBulletin(bulletin({ items: [] }))).toBeNull();
    const bad = [
      { name: 'x', low: 0, high: 5 },
      { name: 'x', low: 9, high: 5 },
      { name: '', low: 1, high: 5 },
      { name: 'x', low: 'a', high: 5 },
    ] as any;
    expect(readableBulletin(bulletin({ items: bad }))).toBeNull();
  });
});
