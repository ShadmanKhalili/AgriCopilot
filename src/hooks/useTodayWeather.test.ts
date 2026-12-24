import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
vi.mock('../utils/fetchWithTimeout', () => ({
  fetchWithTimeout: (...args: unknown[]) => fetchMock(...args),
  readJsonWithTimeout: async (response: { json: () => Promise<unknown> }) => response.json(),
}));

import { getTodayReading, stillToday } from './useTodayWeather';

const feed = (temp: number) => ({ current: { temperature_2m: temp, time: '2026-11-29T10:00', relative_humidity_2m: 60 } });
const okResponse = (temp: number) => ({ ok: true, json: async () => feed(temp) });

let lat = 20;
beforeEach(() => {
  fetchMock.mockReset();
  // A new place each test: the reading cache lives for the whole module.
  lat += 1;
});

describe('getTodayReading', () => {
  it('gives the reading Home would show, with the time it was read', async () => {
    fetchMock.mockResolvedValue(okResponse(31));
    const reading = await getTodayReading({ latitude: lat, longitude: 90 });
    expect(reading?.weather.temp).toBe(31);
    expect(reading?.weather.humidity).toBe(60);
    expect(Number.isNaN(Date.parse(reading!.readingAt))).toBe(false);
  });

  it('reuses the cached reading and shares a request made at the same time', async () => {
    fetchMock.mockResolvedValue(okResponse(28));
    const place = { latitude: lat, longitude: 91 };
    const [a, b] = await Promise.all([getTodayReading(place), getTodayReading(place)]);
    await getTodayReading(place);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a?.readingAt).toBe(b?.readingAt);
  });

  it('gives null, never an error, when there is no place or the feed fails', async () => {
    expect(await getTodayReading(null)).toBeNull();
    expect(await getTodayReading({ latitude: NaN, longitude: 90 })).toBeNull();
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await getTodayReading({ latitude: lat, longitude: 92 })).toBeNull();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    expect(await getTodayReading({ latitude: lat, longitude: 93 })).toBeNull();
  });
});

describe('stillToday', () => {
  const at = Date.parse('2026-12-24T03:00:00Z'); // 09:00 in Dhaka
  it('keeps a reading of the same day for a few hours', () => {
    expect(stillToday(at, at + 2 * 3_600_000)).toBe(true);
    expect(stillToday(at, at + 7 * 3_600_000)).toBe(false);
  });
  it("never passes last night's reading off as today's", () => {
    const night = Date.parse('2026-12-24T17:30:00Z'); // 23:30 in Dhaka
    expect(stillToday(night, night + 3_600_000)).toBe(false);
  });
});

describe('with no signal', () => {
  it('keeps today\'s reading on the phone for the next time the app is opened', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    const place = { latitude: lat, longitude: 92 };
    fetchMock.mockResolvedValue(okResponse(27));
    await getTodayReading(place);
    vi.resetModules(); // the app was closed: memory is gone, the phone's store is not
    fetchMock.mockRejectedValue(new Error('offline'));
    const again = await import('./useTodayWeather');
    expect((await again.getTodayReading(place))?.weather.temp).toBe(27);
    expect(await again.getTodayReading({ latitude: lat, longitude: 93 })).toBeNull();
    expect(await again.freshTodayReading(place)).toBeNull(); // and the saved one is still there
    expect((await again.getTodayReading(place))?.weather.temp).toBe(27);
    vi.unstubAllGlobals();
  });
});
