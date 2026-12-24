import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetWeatherBudgetForTests, mayPayForWeather, nearBangladesh, paidLookupsPerDay } from './weather-budget';

const counter = (value: number) =>
  vi.fn(async (_path: string, _init?: RequestInit) =>
    new Response(JSON.stringify({ writeResults: [{ transformResults: [{ integerValue: String(value) }] }] }), { status: 200 }));

beforeEach(() => {
  __resetWeatherBudgetForTests();
  delete process.env.WEATHER_PAID_LOOKUPS_PER_DAY;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('paid weather', () => {
  it('covers every corner of Bangladesh and nothing far away', () => {
    for (const [lat, lon] of [[26.6, 88.4], [20.6, 92.3], [21.6, 89.1], [24.9, 92.5], [23.8, 90.4]]) expect(nearBangladesh(lat, lon)).toBe(true);
    for (const [lat, lon] of [[51.5, -0.1], [13.7, 100.5], [28.6, 77.2], [0, 0]]) expect(nearBangladesh(lat, lon)).toBe(false);
  });

  it('never pays for a place elsewhere, and asks the counter nothing', async () => {
    const fetcher = counter(1);
    expect(await mayPayForWeather(51.5, -0.1, { fetcher, configured: true })).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('stops at the daily number and remembers it for the day', async () => {
    const fetcher = counter(paidLookupsPerDay() + 1);
    expect(await mayPayForWeather(23.8, 90.4, { fetcher, configured: true })).toBe(false);
    expect(await mayPayForWeather(23.8, 90.4, { fetcher, configured: true })).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await mayPayForWeather(23.8, 90.4, { fetcher: counter(1), configured: true, now: new Date(Date.now() + 86_400_000) })).toBe(true);
  });

  it('keeps the forecast when the counter is not there', async () => {
    expect(await mayPayForWeather(23.8, 90.4, { configured: false })).toBe(true);
    expect(await mayPayForWeather(23.8, 90.4, { fetcher: async () => new Response('', { status: 500 }), configured: true })).toBe(true);
  });
});
