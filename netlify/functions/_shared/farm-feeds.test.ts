import { describe, expect, it } from 'vitest';
import { dayFactsFromFeed, onceByKey, priceFactsFromBulletin, todayFactsFromFeed, todayFactsFromReading } from './farm-feeds.ts';
import { farmActions, todayActionInput, todayConditionsFromFeed } from './farm-actions.ts';

const bulletin = (items: any[], extra: Record<string, unknown> = {}) => ({
  source: 'DAM',
  sourceUrl: 'https://example.test',
  fetchedAt: '2026-11-30T20:00:00.000Z',
  stale: false,
  items,
  matched: [],
  missing: [],
  itemCount: items.length,
  ...extra,
});

describe('todayFactsFromFeed', () => {
  const feed = {
    current: { time: '2026-12-01T05:30', temperature_2m: 22, relative_humidity_2m: 80, wind_speed_10m: 30 },
    hourly: { time: ['2026-12-01T05:00', '2026-12-01T06:00'], precipitation_probability: [10, 70] },
    daily: { precipitation_probability_max: [70] },
    provider: 'Google Weather API',
  };

  it("gives the Home card's verdicts and today's numbers, with the reading time and provider", () => {
    const out = todayFactsFromFeed(feed)!;
    const expected = farmActions(todayActionInput(todayConditionsFromFeed(feed)!));
    expect(out.rules).toEqual(expected.map((a) => ({ kind: a.kind, status: a.status, reason: a.reason })));
    expect(out.weather).toEqual({
      tempC: 22,
      rainChancePct: 70,
      windKmh: 30,
      humidityPct: 80,
      asOf: '2026-12-01T05:30',
      source: 'Google Weather API',
    });
  });

  it('is null without a current reading', () => {
    expect(todayFactsFromFeed({})).toBeNull();
    expect(todayFactsFromFeed(null)).toBeNull();
  });
});

describe('dayFactsFromFeed', () => {
  // 05:30: a cool, calm dawn; the afternoon reaches 35 °C and 24 km/h.
  const dawn = {
    current: { time: '2026-12-01T05:30', temperature_2m: 18, relative_humidity_2m: 90, wind_speed_10m: 4 },
    hourly: { time: ['2026-12-01T05:00', '2026-12-01T06:00'], precipitation_probability: [0, 5] },
    daily: {
      time: ['2026-12-01', '2026-12-02'],
      precipitation_probability_max: [5, 10],
      temperature_2m_max: [35, 30],
      wind_speed_10m_max: [24, 8],
    },
    provider: 'Test',
  };

  it("judges the whole day: the day's highest temperature and wind, not the dawn reading", () => {
    const now = todayFactsFromFeed(dawn)!;
    const day = dayFactsFromFeed(dawn)!;
    // Home and the briefing agree, and a briefing made before dawn does not say "it is night".
    expect(now.rules).toEqual(day.rules);
    expect(now.weather).toMatchObject({ tempC: 18, windKmh: 4 });
    expect(day.rules.find((r) => r.kind === 'spray')).toMatchObject({ status: 'stop', reason: 'wind_strong' });
    expect(day.weather).toMatchObject({ tempC: 35, windKmh: 24, asOf: '2026-12-01T05:30', source: 'Test' });
  });

  it('keeps the current reading when the day has no maximum, and is null without a reading', () => {
    const noDaily = { ...dawn, daily: { precipitation_probability_max: [5] } };
    expect(dayFactsFromFeed(noDaily)!.weather).toMatchObject({ tempC: 18, windKmh: 4 });
    expect(dayFactsFromFeed({})).toBeNull();
  });
});

describe('todayFactsFromReading', () => {
  it('runs the same rules on the phone reading and keeps unknowns null', () => {
    const out = todayFactsFromReading({ readingAt: '2026-12-01T05:00:00.000Z', temp: 25, rainChanceToday: 90 });
    expect(out.weather).toEqual({ tempC: 25, rainChancePct: 90, windKmh: null, humidityPct: null, asOf: '2026-12-01T05:00:00.000Z', source: null });
    expect(out.rules.find((r) => r.kind === 'spray')?.status).toBe('stop');
  });
});

describe('priceFactsFromBulletin', () => {
  it("uses the Market screen's line and label for the crop, dated by the bulletin's own date", () => {
    const b = bulletin([{ name: 'পেঁয়াজ - দেশী', low: 60, high: 70, changePct: 2.5, direction: 'up' }], {
      bulletinDate: '2026-12-01',
    });
    expect(priceFactsFromBulletin(b, 'onion', '2026-12-01')).toEqual({
      item: 'Onion',
      low: 60,
      high: 70,
      unit: 'BDT/kg',
      date: '2026-12-01',
      changePct: 2.5,
      stale: false,
    });
  });

  it('says a falling price fell, and names the goods', () => {
    const b = bulletin([{ name: 'নতুন আলু', nameEn: 'New potato', low: 20, high: 30, changePct: 18, direction: 'down' }], { bulletinDate: '2026-12-01' });
    expect(priceFactsFromBulletin(b, 'potato', '2026-12-01')).toMatchObject({ item: 'New potato', changePct: -18 });
  });

  it('never dates the price by the fetch day: unknown date is null and stale', () => {
    // Fetched on 1 Dec (Dhaka), but the page printed no date.
    const b = bulletin([{ name: 'পেঁয়াজ - দেশী', low: 60, high: 70, changePct: null, direction: 'flat' }]);
    expect(priceFactsFromBulletin(b, 'onion', '2026-12-01')).toMatchObject({ date: null, stale: true });
    // A bulletin dated after the day asked about is a mis-read: unknown.
    const ahead = { ...b, bulletinDate: '2026-12-05' };
    expect(priceFactsFromBulletin(ahead, 'onion', '2026-12-01')).toMatchObject({ date: null, stale: true });
  });

  it("is stale when the bulletin's day is before the day the briefing is for", () => {
    const b = bulletin([{ name: 'পেঁয়াজ - দেশী', low: 60, high: 70, changePct: null, direction: 'flat' }], {
      bulletinDate: '2026-11-30',
    });
    expect(priceFactsFromBulletin(b, 'onion', '2026-12-01')).toMatchObject({ date: '2026-11-30', stale: true });
    expect(priceFactsFromBulletin(b, 'onion', '2026-11-30')).toMatchObject({ date: '2026-11-30', stale: false });
  });

  it('says "not in the bulletin" (null) for crops the bulletin does not carry or does not list', () => {
    const b = bulletin([{ name: 'আলু (নতুন)', low: 20, high: 25, changePct: null, direction: 'flat' }]);
    expect(priceFactsFromBulletin(b, 'onion')).toBeNull();
    // No source for these: never rice for paddy.
    expect(priceFactsFromBulletin(b, 'paddy')).toBeNull();
    expect(priceFactsFromBulletin(bulletin([]), 'onion')).toBeNull();
    expect(priceFactsFromBulletin(b, '')).toBeNull();
  });

  it('marks a stale bulletin', () => {
    const b = bulletin([{ name: 'পেঁয়াজ - দেশী', low: 60, high: 70, changePct: null, direction: 'flat' }], {
      stale: true,
      bulletinDate: '2026-12-01',
    });
    expect(priceFactsFromBulletin(b, 'onion', '2026-12-01')?.stale).toBe(true);
  });
});

describe('onceByKey', () => {
  it('shares one load per key and forgets a failed one', async () => {
    let calls = 0;
    const load = onceByKey(async (key: string) => {
      calls += 1;
      if (key === 'bad' && calls < 3) throw new Error('x');
      return key;
    });
    expect(await Promise.all([load('a'), load('a')])).toEqual(['a', 'a']);
    expect(calls).toBe(1);
    await expect(load('bad')).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(await load('bad')).toBe('bad');
  });
});
