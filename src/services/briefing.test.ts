import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({
  ensureAiSession: vi.fn(async () => 'token-1'),
  getAppCheckHeader: vi.fn(async () => ({ 'X-Firebase-AppCheck': 'ac' })),
}));

import {
  LEGACY_BRIEFING_CACHE_KEY,
  briefingCacheKey,
  clearBriefingCaches,
  BRIEFING_CACHE_NAME,
  BriefingError,
  briefingDateLabel,
  briefingLabel,
  briefingSpeech,
  buildBriefingRequest,
  isTodays,
  loadBriefing,
  parseBriefing,
  readCachedBriefing,
  readLocalBriefing,
} from './briefing';
import type { Briefing } from './briefing';
import { ensureAiSession } from '../firebase';

const make = (over: Partial<Briefing> = {}): Briefing => ({
  date: '2026-12-01',
  lang: 'bn',
  headline: 'আজ স্প্রে করবেন না, বৃষ্টি হতে পারে।',
  lines: ['ধান ৪৫ দিনের।', 'আজ ২টি কাজ আছে।'],
  source: 'rules',
  createdAt: '2026-11-30T23:35:00.000Z',
  ...over,
});

const store = new Map<string, string>();
const entries = new Map<string, unknown>();
/** The push copy for farmer u1, as the service worker stores it. */
const pushed = {
  get value(): unknown { return entries.get(briefingCacheKey('u1')) ?? null; },
  set value(v: unknown) { if (v) entries.set(briefingCacheKey('u1'), v); else entries.delete(briefingCacheKey('u1')); },
};

const stubStorage = () => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
};

const stubCaches = () => {
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      expect(name).toBe(BRIEFING_CACHE_NAME);
      return {
        match: async (key: string) => (entries.has(key) ? new Response(JSON.stringify(entries.get(key))) : undefined),
        delete: async (key: string) => entries.delete(key),
      };
    },
  });
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  store.clear();
  entries.clear();
  stubStorage();
  stubCaches();
  vi.stubGlobal('navigator', { onLine: true });
  vi.mocked(ensureAiSession).mockResolvedValue('token-1');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('parseBriefing', () => {
  it('accepts a well-formed briefing', () => {
    expect(parseBriefing(make())).toEqual(make());
  });

  it('keeps the model only for an AI briefing, and trims and limits the lines', () => {
    const ai = parseBriefing({ ...make({ source: 'ai' }), model: 'm', lines: [' a ', '', 'b', 'c', 'd', 'e', 'f'] });
    expect(ai?.model).toBe('m');
    expect(ai?.lines).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(parseBriefing({ ...make(), model: 'm' })?.model).toBeUndefined();
  });

  it('rejects anything that is not shaped like a briefing', () => {
    expect(parseBriefing(null)).toBeNull();
    expect(parseBriefing('text')).toBeNull();
    expect(parseBriefing({ ...make(), date: 'today' })).toBeNull();
    expect(parseBriefing({ ...make(), lang: 'fr' })).toBeNull();
    expect(parseBriefing({ ...make(), headline: '  ' })).toBeNull();
    expect(parseBriefing({ ...make(), lines: 'x' })).toBeNull();
  });
});

describe('text helpers', () => {
  it('knows whether a briefing is for today', () => {
    expect(isTodays(make(), '2026-12-01')).toBe(true);
    expect(isTodays(make(), '2026-12-02')).toBe(false);
  });

  it('writes the date in Bangla numerals and month names', () => {
    expect(briefingDateLabel('2026-12-01', 'bn')).toBe('১ ডিসেম্বর');
    expect(briefingDateLabel('2026-03-25', 'bn')).toBe('২৫ মার্চ');
    expect(briefingDateLabel('2026-12-01', 'en')).toBe('1 Dec');
    expect(briefingDateLabel('nonsense', 'bn')).toBe('');
  });

  it('reads the headline and the lines, each ending in a full stop', () => {
    expect(briefingSpeech({ headline: 'হেডলাইন', lines: ['এক।', ' দুই '], lang: 'bn' })).toBe('হেডলাইন। এক। দুই।');
    expect(briefingSpeech({ headline: 'Head', lines: ['One.', 'Two'], lang: 'en' })).toBe('Head. One. Two.');
  });

  it('labels the source, and an offline copy from an earlier day with its date', () => {
    expect(briefingLabel(make({ source: 'ai' }), 'server', 'bn', '2026-12-01')).toBe('আপনার তথ্য থেকে লেখা');
    expect(briefingLabel(make(), 'server', 'bn', '2026-12-01')).toBe('নিয়ম থেকে তৈরি');
    // Today's copy from the phone is just today's briefing.
    expect(briefingLabel(make(), 'cache', 'bn', '2026-12-01')).toBe('নিয়ম থেকে তৈরি');
    expect(briefingLabel(make({ date: '2026-11-30' }), 'cache', 'bn', '2026-12-01')).toBe('গতকালের সারাংশ (অফলাইন)');
    expect(briefingLabel(make({ date: '2026-11-27' }), 'cache', 'bn', '2026-12-01')).toBe('২৭ নভেম্বর-এর সারাংশ (অফলাইন)');
    expect(briefingLabel(make({ date: '2026-11-27', lang: 'en' }), 'cache', 'en', '2026-12-01')).toBe('Briefing of 27 Nov (offline)');
  });
});

describe('buildBriefingRequest', () => {
  const reading = { readingAt: '2026-12-01T00:00:00.000Z', temp: 27.4, rainChanceToday: 30, junk: 1 };

  it('sends the language only when there is no place or reading', () => {
    expect(buildBriefingRequest('bn')).toEqual({ lang: 'bn' });
  });

  it('takes the place in either spelling and cleans the reading', () => {
    const a = buildBriefingRequest('en', { latitude: 23.7, longitude: 90.4 }, reading);
    const b = buildBriefingRequest('en', { lat: 23.7, lon: 90.4 }, reading);
    expect(a).toEqual(b);
    expect(a).toEqual({ lang: 'en', location: { lat: 23.7, lon: 90.4 }, today: { readingAt: '2026-12-01T00:00:00.000Z', temp: 27.4, rainChanceToday: 30 } });
  });

  it('accepts the reading as the weather hook gives it', () => {
    const body = buildBriefingRequest('bn', null, { readingAt: reading.readingAt, weather: { temp: 20, humidity: 80 } });
    expect(body.today).toEqual({ readingAt: reading.readingAt, temp: 20, humidity: 80 });
  });

  it('drops a bad place and a bad reading', () => {
    expect(buildBriefingRequest('bn', { lat: 200, lon: 0 }, { temp: 20 })).toEqual({ lang: 'bn' });
  });
});

describe('local copy', () => {
  it('survives bad JSON and blocked storage', async () => {
    store.set('agri.briefing.v1.u1', '{nope');
    expect(readLocalBriefing('u1')).toBeNull();
    expect(readLocalBriefing(null)).toBeNull();
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(readLocalBriefing('u1')).toBeNull();
    expect(await readCachedBriefing('u1')).toBeNull();
  });
});

describe('readCachedBriefing', () => {
  it('is null when nothing is kept, and works with no Cache API', async () => {
    expect(await readCachedBriefing('u1')).toBeNull();
    vi.stubGlobal('caches', undefined);
    expect(await readCachedBriefing('u1')).toBeNull();
  });

  it('picks the newest of the local copy and the push copy', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make({ date: '2026-11-29' })));
    expect((await readCachedBriefing('u1'))?.date).toBe('2026-11-29');
    pushed.value = make({ date: '2026-11-30' });
    expect((await readCachedBriefing('u1'))?.date).toBe('2026-11-30');
    store.set('agri.briefing.v1.u1', JSON.stringify(make({ date: '2026-12-01' })));
    expect((await readCachedBriefing('u1'))?.date).toBe('2026-12-01');
  });

  it('breaks a tie on the same day by creation time', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make({ createdAt: '2026-11-30T23:35:00.000Z' })));
    pushed.value = make({ source: 'ai', createdAt: '2026-11-30T23:45:00.000Z' });
    expect((await readCachedBriefing('u1'))?.source).toBe('ai');
  });

  it('prefers the asked language on the same day', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make({ lang: 'en', headline: 'Do not spray today.', createdAt: '2026-11-30T23:50:00.000Z' })));
    pushed.value = make();
    expect((await readCachedBriefing('u1', 'bn'))?.lang).toBe('bn');
    expect((await readCachedBriefing('u1', 'en'))?.lang).toBe('en');
  });

  it('reads only the own push key of this farmer, never the old shared one, and deletes the old one', async () => {
    entries.set(LEGACY_BRIEFING_CACHE_KEY, make({ headline: 'Someone else' }));
    entries.set(briefingCacheKey('u2'), make({ headline: 'Another farmer' }));
    expect(await readCachedBriefing('u1')).toBeNull();
    expect(entries.has(LEGACY_BRIEFING_CACHE_KEY)).toBe(false);
    expect(entries.has(briefingCacheKey('u2'))).toBe(true);
    expect(await readCachedBriefing(null)).toBeNull();
    expect(briefingCacheKey('a/b c')).toBe('/__briefing/u/a%2Fb%20c');
  });

  it('never shows the local copy of another farmer', async () => {
    store.set('agri.briefing.v1.u2', JSON.stringify(make()));
    expect(readLocalBriefing('u1')).toBeNull();
    expect(await readCachedBriefing('u1')).toBeNull();
  });

  it('ignores a corrupt push copy', async () => {
    pushed.value = { date: 'x' };
    expect(await readCachedBriefing('u1')).toBeNull();
  });
});

describe('clearBriefingCaches', () => {
  it('drops the local and push copies of this farmer only', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make()));
    store.set('agri.briefing.v1.u2', JSON.stringify(make()));
    pushed.value = make();
    entries.set(briefingCacheKey('u2'), make());
    entries.set(LEGACY_BRIEFING_CACHE_KEY, make());
    await clearBriefingCaches('u1');
    expect(store.has('agri.briefing.v1.u1')).toBe(false);
    expect(store.has('agri.briefing.v1.u2')).toBe(true);
    expect(entries.has(briefingCacheKey('u1'))).toBe(false);
    expect(entries.has(briefingCacheKey('u2'))).toBe(true);
    expect(entries.has(LEGACY_BRIEFING_CACHE_KEY)).toBe(false);
  });
  it('never throws, even with blocked storage and no Cache API', async () => {
    vi.stubGlobal('localStorage', { removeItem: () => { throw new Error('blocked'); } });
    vi.stubGlobal('caches', undefined);
    await expect(clearBriefingCaches('u1')).resolves.toBeUndefined();
    await expect(clearBriefingCaches(null)).resolves.toBeUndefined();
  });
});

describe('loadBriefing', () => {
  it('sends no request when signed out', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadBriefing({ uid: null, lang: 'bn' })).rejects.toMatchObject({ kind: 'signed-out' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts with the ID token and App Check, and keeps the answer on the phone', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ briefing: make({ source: 'ai', model: 'm' }), stored: true }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await loadBriefing({
      uid: 'u1',
      lang: 'bn',
      location: { latitude: 23.7, longitude: 90.4 },
      today: { readingAt: '2026-12-01T00:00:00.000Z', temp: 25 },
    });
    expect(result.from).toBe('server');
    expect(result.briefing.source).toBe('ai');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/briefing');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer token-1');
    expect(headers['X-Firebase-AppCheck']).toBe('ac');
    expect(JSON.parse(init.body as string)).toEqual({
      lang: 'bn',
      location: { lat: 23.7, lon: 90.4 },
      today: { readingAt: '2026-12-01T00:00:00.000Z', temp: 25 },
    });

    expect(readLocalBriefing('u1')?.source).toBe('ai');
    expect(store.has('agri.briefing.v1.u2')).toBe(false);
  });

  it('falls back to the newest copy on the phone when the network fails', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make({ date: '2026-11-30' })));
    pushed.value = make({ date: '2026-12-01', source: 'ai' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const result = await loadBriefing({ uid: 'u1', lang: 'bn' });
    expect(result.from).toBe('cache');
    expect(result.briefing.date).toBe('2026-12-01');
  });

  it('does not even try the network when the phone says it is offline', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make()));
    vi.stubGlobal('navigator', { onLine: false });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const result = await loadBriefing({ uid: 'u1', lang: 'bn' });
    expect(result.from).toBe('cache');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the copy on the phone for a server error or a bad answer, and throws when there is none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'x' }, 500)));
    await expect(loadBriefing({ uid: 'u1', lang: 'bn' })).rejects.toBeInstanceOf(BriefingError);
    await expect(loadBriefing({ uid: 'u1', lang: 'bn' })).rejects.toMatchObject({ kind: 'server' });

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'x' }, 401)));
    await expect(loadBriefing({ uid: 'u1', lang: 'bn' })).rejects.toMatchObject({ kind: 'auth' });

    store.set('agri.briefing.v1.u1', JSON.stringify(make({ date: '2026-11-30' })));
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ briefing: { nonsense: true } })));
    const result = await loadBriefing({ uid: 'u1', lang: 'bn' });
    expect(result).toMatchObject({ from: 'cache', briefing: { date: '2026-11-30' } });
  });

  it('uses the copy on the phone when no session can be started', async () => {
    vi.mocked(ensureAiSession).mockRejectedValue(new Error('no session'));
    store.set('agri.briefing.v1.u1', JSON.stringify(make()));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await loadBriefing({ uid: 'u1', lang: 'bn' })).from).toBe('cache');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the morning AI wording over a rule briefing made on the spot', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make({ source: 'ai', headline: 'এআই লেখা।' })));
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ briefing: make(), stored: false })));
    const result = await loadBriefing({ uid: 'u1', lang: 'bn' });
    expect(result.briefing.headline).toBe('এআই লেখা।');
    expect(readLocalBriefing('u1')?.source).toBe('ai');
  });

  it('saves a rule briefing made on the spot when nothing better is held', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ briefing: make(), stored: false })));
    const result = await loadBriefing({ uid: 'u1', lang: 'bn' });
    expect(result.from).toBe('server');
    expect(readLocalBriefing('u1')?.source).toBe('rules');
  });

  it('does not hide a cancelled request behind an old copy', async () => {
    store.set('agri.briefing.v1.u1', JSON.stringify(make()));
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => { controller.abort(); throw new DOMException('Aborted', 'AbortError'); }));
    await expect(loadBriefing({ uid: 'u1', lang: 'bn', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
