import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const axiosGet = vi.hoisted(() => vi.fn());
vi.mock('axios', () => ({ default: { get: axiosGet } }));

import { handler } from '../weathernext-3.ts';

/**
 * /api/weathernext-3: which key it spends, what it sends upstream, and what a
 * failure shows the caller. axios is mocked, so nothing touches the network.
 */

const KEY_VARS = ['GOOGLE_WEATHER_API_KEY', 'GOOGLE_MAPS_API_KEY', 'GOOGLE_API_KEY', 'MAPS_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY'];
const saved: Record<string, string | undefined> = {};
let ipCounter = 0;

const call = (qs: Record<string, string>, headers: Record<string, string> = {}) =>
  handler(
    {
      httpMethod: 'GET',
      queryStringParameters: qs,
      headers: { 'x-nf-client-connection-ip': `198.51.100.${(++ipCounter % 250) + 1}`, ...headers },
    } as any,
    {} as any
  ) as Promise<{ statusCode: number; body: string }>;

const urlsCalled = () => axiosGet.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  for (const name of KEY_VARS) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  axiosGet.mockReset();
  axiosGet.mockRejectedValue(new Error('upstream down: secret-internal-detail'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const name of KEY_VARS) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  vi.restoreAllMocks();
});

describe('weathernext-3 handler', () => {
  it('rejects missing or out-of-range coordinates without calling upstream', async () => {
    for (const qs of [{}, { latitude: '23.8' }, { latitude: '95', longitude: '90' }, { latitude: 'x', longitude: '90' }]) {
      expect((await call(qs)).statusCode).toBe(400);
    }
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('never spends the browser-exposed VITE_ key, even when a caller sends it', async () => {
    process.env.VITE_GOOGLE_MAPS_API_KEY = 'browser-key';
    await call(
      { latitude: '23.81', longitude: '90.41', apiKey: 'caller-key' },
      { 'x-google-maps-key': 'caller-key' }
    );
    expect(urlsCalled().some((u) => u.includes('weather.googleapis.com'))).toBe(false);
    expect(JSON.stringify(axiosGet.mock.calls)).not.toMatch(/browser-key|caller-key/);
  });

  it('uses a server-side key, with snapped coordinates, for the Google calls', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'server-key';
    process.env.VITE_GOOGLE_MAPS_API_KEY = 'browser-key';
    await call({ latitude: '23.8123', longitude: '90.4177', timezone: 'x1', forecast_days: 'zzz' });
    const googleCalls = axiosGet.mock.calls.filter((c) => String(c[0]).includes('weather.googleapis.com'));
    expect(googleCalls.length).toBe(2);
    for (const [, options] of googleCalls) {
      expect(options.params.key).toBe('server-key');
      expect(options.params['location.latitude']).toBe(23.8);
      expect(options.params['location.longitude']).toBe(90.4);
    }
  });

  it('sends only an allowlisted timezone and forecast_days to Open-Meteo', async () => {
    await call({ latitude: '23.81', longitude: '90.41', timezone: 'x2%26past_days=9', forecast_days: '999' });
    const open = axiosGet.mock.calls.find((c) => String(c[0]).includes('open-meteo.com'));
    expect(open).toBeTruthy();
    expect(open![1].params.timezone).toBe('auto');
    expect(open![1].params.forecast_days).toBe(7);
  });

  it('does not leak the error message when generating the forecast fails', async () => {
    const res = await call({ latitude: '23.81', longitude: '90.41' });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.body).not.toContain('secret-internal-detail');
    expect(res.body).not.toContain('details');
  });

  describe('missing readings from Google', () => {
    const hour = (i: number, extra: object) => ({
      interval: { startTime: new Date(Date.UTC(2026, 11, 24, 3 + i)).toISOString() },
      temperature: { degrees: 24 },
      relativeHumidity: 60,
      wind: { speed: { value: 5 } },
      isDaytime: true,
      ...extra,
    });
    const google = (current: object, hourExtra: object) => {
      process.env.GOOGLE_MAPS_API_KEY = 'server-key';
      axiosGet.mockImplementation(async (url: string) => {
        if (url.includes('currentConditions')) return { data: { currentTime: '2026-12-24T03:00:00Z', isDaytime: true, ...current } };
        if (url.includes('forecast/hours')) return { data: { forecastHours: Array.from({ length: 12 }, (_, i) => hour(i, hourExtra)) } };
        throw new Error('open-meteo down');
      });
    };

    it('never turns a missing chance of rain into 0% and a safe day to spray', async () => {
      google({ temperature: { degrees: 24 }, wind: { speed: { value: 5 } } }, {});
      const res = await call({ latitude: '24.11', longitude: '89.11' });
      const body = JSON.parse(res.body);
      expect(res.statusCode).toBe(200);
      expect(body.source).toBe('google_weather_api');
      expect(body.hourly.precipitation_probability.every((p: unknown) => p === null)).toBe(true);
      expect(body.current.relative_humidity_2m).toBeNull();
      expect(body.agro_metrics.safe_spraying_window_detail).toBeNull();
      expect(body.farm_actions.today[0]).toMatchObject({ kind: 'spray', status: 'wait', reason: 'no_data' });
    });

    it('makes two Google calls, and damp air alone raises no disease warning', async () => {
      google({ temperature: { degrees: 14 }, dewPoint: { degrees: 13.5 }, relativeHumidity: 97, wind: { speed: { value: 3 } } }, { relativeHumidity: 97 });
      const res = await call({ latitude: '24.31', longitude: '89.31' });
      const body = JSON.parse(res.body);
      expect(body.source).toBe('google_weather_api');
      expect(urlsCalled().filter((u) => u.includes('weather.googleapis.com'))).toHaveLength(2);
      expect(JSON.stringify(body)).not.toMatch(/blight|fungal/i);
    });

    it('uses the other forecast when Google has no temperature, not a made-up 28 degrees', async () => {
      google({ relativeHumidity: 70 }, {});
      const res = await call({ latitude: '24.21', longitude: '89.21' });
      expect(urlsCalled().some((u) => u.includes('open-meteo.com'))).toBe(true);
      expect(res.statusCode).toBe(500); // both feeds without a reading: an honest failure
      expect(res.body).not.toContain('28');
    });
  });
});
