import type { ShopDivisions } from './shop-crops.ts';
import { describe, expect, it, vi } from 'vitest';
import {
  TOOL_DECLARATIONS,
  TOOL_NAMES,
  canonicalCrop,
  createAssistantTools,
  findBulletinItems,
  matchMarket,
  quickAnswerFromTools,
  resolveLocation,
  type AssistantToolDeps,
} from './assistant-tools.ts';
import { farmActions, farmActionsFromFeed, todayActionInput, weekActionsFromFeed } from './farm-actions.ts';
import { matchCommodities } from './market-prices.ts';
import { cleanAnswer, type TodayReading } from './assistant-core.ts';
import { signalsSpeech, todaySignals } from '../../../src/utils/todaySignals.ts';
import type { FarmerFacts, ForecastInputFacts } from './farmer-context.ts';
import type { BulletinPayload } from './market-bulletin.ts';
import { PriceSourcePausedError } from './price-source.ts';
import { seasonForecast } from './money-model.ts';
import { historyPoints, isStorableCrop, priceTrend, sellHint, type PriceHistoryDoc } from './price-trend.ts';
import { CROP_BENCHMARKS } from '../../../src/data/cropBenchmarks.ts';
import { forecastHeadline, overItemLines } from '../../../src/utils/seasonForecastView.ts';

const signal = new AbortController().signal;

/** A /api/weathernext-3 shaped payload: rain possible today, calm wind. */
const FEED = {
  provider: 'Open-Meteo (5 km grid)',
  current: { time: '2026-11-28T09:00', temperature_2m: 26, relative_humidity_2m: 70, wind_speed_10m: 8 },
  hourly: {
    time: ['2026-11-28T09:00', '2026-11-28T10:00', '2026-11-28T11:00'],
    precipitation_probability: [10, 30, 20],
  },
  daily: {
    time: ['2026-11-28', '2026-11-29', '2026-11-30'],
    precipitation_probability_max: [30, 70, 5],
    temperature_2m_max: [28, 27, 29],
    temperature_2m_min: [17, 18, 16],
    wind_speed_10m_max: [10, 12, 9],
  },
};

const BULLETIN: BulletinPayload = {
  source: 'DAM',
  sourceUrl: 'https://market.dam.gov.bd/market_daily_price_report',
  fetchedAt: '2026-11-28T03:00:00.000Z',
  stale: false,
  items: [
    { name: 'পেঁয়াজ (দেশী)', low: 110, high: 120, changePct: 2, direction: 'up' },
    { name: 'বোরো চাল - মোটা', low: 52, high: 55, changePct: 0, direction: 'flat' },
    { name: 'বোরো চাল - সরু', low: 72, high: 75, changePct: 0, direction: 'flat' },
    { name: 'কাঁচা মরিচ', low: 80, high: 100, changePct: -5, direction: 'down' },
  ],
  matched: [],
  missing: [],
  itemCount: 4,
};

const FACTS: FarmerFacts = {
  today: '2026-11-28',
  profile: { mainCrop: 'potato', location: { latitude: 24.1234, longitude: 89.0567 } },
  season: {
    source: 'season_record',
    crop: 'potato',
    cropName: 'Potato',
    sowingDate: '2026-11-01',
    dayNumber: 28,
    calendarStage: 'Vegetative growth',
    nextStep: { name: 'Earthing up', action: 'Earth up the rows', dueDate: '2026-12-05', inDays: 7 },
    calendarNote: null,
  },
  money: {
    currency: 'BDT',
    costTotal: 12500,
    costCount: 4,
    salesTotal: null,
    soldMon: null,
    profit: null,
    topCategories: [{ category: 'seed', label: 'Seed', amount: 8000 }],
  },
  tasks: [{ title: 'Irrigate plot 2', dueDate: '2026-11-27', overdue: true, crop: 'potato' }],
  area: {
    areaName: 'Ishwardi, Pabna',
    warnings: [{ crop: 'potato', problem: 'late blight', farmers: 4, lastDay: '2026-11-26' }],
    localPrice: null,
  },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const SHOP: ShopDivisions = {
  dhaka: { date: '2026-11-27', url: 'https://x.test/d.pdf', prices: { tomato: { low: 70, high: 120 }, chili: { low: 60, high: 100 } } },
  khulna: { date: '2026-11-28', url: 'https://x.test/k.pdf', prices: { tomato: { low: 80, high: 90 } } },
};

const makeDeps = (over: Partial<AssistantToolDeps> = {}): AssistantToolDeps & { weatherCalls: Array<[number, number]> } => {
  const weatherCalls: Array<[number, number]> = [];
  return {
    weatherCalls,
    fetchWeatherFeed: async (lat, lon) => {
      weatherCalls.push([lat, lon]);
      return FEED;
    },
    getBulletin: async () => BULLETIN,
    getShopPrices: async () => SHOP,
    adminFetch: async () => json(404, {}),
    now: () => new Date('2026-11-28T04:00:00Z'),
    ...over,
  };
};

const make = (
  facts: FarmerFacts = FACTS,
  location: { lat: number; lon: number } | null = null,
  deps = makeDeps(),
  lang: 'bn' | 'en' = 'bn',
  reading: TodayReading | null = null
) => ({ runner: createAssistantTools({ uid: 'farmer-1', lang, facts, location, reading, deps }), deps });

describe('declarations', () => {
  it('declares the read tools, then the proposal and open tools; none takes a uid, path or URL', () => {
    expect(TOOL_NAMES).toEqual([
      'get_today_farm_actions',
      'get_week_forecast',
      'get_my_season',
      'get_my_money',
      'get_market_price',
      'get_price_trend',
      'get_area_warnings',
      'get_open_tasks',
      'lookup_disease',
      'propose_add_reminder',
      'propose_log_cost',
      'propose_log_sale',
      'propose_set_sowing_date',
      'propose_remember_fact',
      'open_screen',
    ]);
    for (const d of TOOL_DECLARATIONS) {
      expect(d.name).toMatch(/^(get|lookup|propose)_|^open_screen$/);
      // No tool takes a uid, a path or a URL from the model.
      expect(Object.keys((d.parameters as any)?.properties ?? {})).not.toEqual(expect.arrayContaining(['uid']));
      expect(JSON.stringify(d.parameters ?? {})).not.toMatch(/uid|url|path/i);
    }
  });

  it('omits parameters entirely for tools without arguments (no empty OBJECT schema)', () => {
    const noArgs = ['get_today_farm_actions', 'get_week_forecast', 'get_my_season', 'get_area_warnings', 'get_open_tasks'];
    for (const d of TOOL_DECLARATIONS) {
      if (noArgs.includes(d.name)) expect('parameters' in d).toBe(false);
      else expect(Object.keys((d.parameters as any).properties).length).toBeGreaterThan(0);
    }
  });
});

describe('resolveLocation', () => {
  it('prefers the request location, else the farm profile, rounded to 2 decimals', () => {
    expect(resolveLocation({ location: { lat: 23.811, lon: 90.4125 }, facts: FACTS })).toEqual({ lat: 23.81, lon: 90.41, from: 'request' });
    expect(resolveLocation({ location: null, facts: FACTS })).toEqual({ lat: 24.12, lon: 89.06, from: 'farm_profile' });
    expect(resolveLocation({ location: null, facts: {} })).toBeNull();
  });
});

describe('weather tools', () => {
  it('today: the same verdicts the Home card computes from the same feed', async () => {
    const { runner, deps } = make();
    const out: any = await runner.run('get_today_farm_actions', {}, signal);
    expect(out.source).toBe('rules');
    const expected = farmActionsFromFeed(FEED)!.today;
    expect(out.actions.map((a: any) => ({ kind: a.kind, status: a.status, reason: a.reason }))).toEqual(expected);
    expect(out.actions[0]).toMatchObject({ kind: 'spray', status: 'wait', reason: 'rain_possible' });
    expect(out.actions[0].why).toContain('25%');
    expect(out.weather).toMatchObject({ tempC: 26, windKmh: 8, humidityPct: 70, rainChanceNext12hPct: 30, soilMoisture: null });
    expect(out.location).toEqual({ lat: 24.12, lon: 89.06, from: 'farm_profile' });
    expect(deps.weatherCalls).toEqual([[24.12, 89.06]]);
  });

  it('week: weekActionsFromFeed, and one feed fetch shared with today', async () => {
    const { runner, deps } = make(FACTS, { lat: 23.8, lon: 90.4 });
    await runner.run('get_today_farm_actions', {}, signal);
    const out: any = await runner.run('get_week_forecast', {}, signal);
    expect(out.source).toBe('weather_forecast');
    const week = weekActionsFromFeed(FEED);
    expect(out.days.map((d: any) => d.date)).toEqual(week.map((d) => d.date));
    expect(out.days[1]).toMatchObject({ date: '2026-11-29', rainChancePct: 70, tempMaxC: 27, tempMinC: 18 });
    expect(out.days[1].actions[0]).toEqual({ kind: 'spray', status: 'stop', reason: 'rain_likely' });
    expect(deps.weatherCalls).toEqual([[23.8, 90.4]]);
  });

  it('says the location is unknown instead of guessing', async () => {
    const { runner, deps } = make({ ...FACTS, profile: { mainCrop: 'potato' } });
    const out: any = await runner.run('get_today_farm_actions', {}, signal);
    expect(out).toMatchObject({ source: 'app_data', status: 'location_unknown' });
    expect((await runner.run('get_week_forecast', {}, signal) as any).status).toBe('location_unknown');
    expect(deps.weatherCalls).toEqual([]);
  });

  const READING: TodayReading = {
    readingAt: '2026-11-28T03:50:00.000Z',
    temp: 34,
    humidity: 60,
    windSpeed: 9,
    rainChanceToday: 10,
    rainChanceNext12h: 5,
    soilMoisture: 0.2,
  };

  it('today: uses the client reading with the same rules as Home, and does not fetch', async () => {
    const { runner, deps } = make(FACTS, null, makeDeps(), 'bn', READING);
    const out: any = await runner.run('get_today_farm_actions', {}, signal);
    expect(out.source).toBe('rules');
    const { readingAt: _at, ...c } = READING;
    expect(out.actions.map((a: any) => ({ kind: a.kind, status: a.status, reason: a.reason }))).toEqual(farmActions(todayActionInput(c)));
    expect(out.actions[0]).toMatchObject({ kind: 'spray', status: 'wait', reason: 'too_hot' });
    expect(out.weather).toMatchObject({ tempC: 34, windKmh: 9, soilMoisture: 0.2, readingAt: READING.readingAt });
    expect(out.date).toBe('2026-11-28');
    expect(deps.weatherCalls).toEqual([]);
  });

  it('today: the client reading works without a known location; the week tool still fetches', async () => {
    const { runner, deps } = make({ ...FACTS, profile: {} }, null, makeDeps(), 'bn', READING);
    expect((await runner.run('get_today_farm_actions', {}, signal) as any).source).toBe('rules');
    expect((await runner.run('get_week_forecast', {}, signal) as any).status).toBe('location_unknown');
    const withLoc = make(FACTS, { lat: 23.8, lon: 90.4 }, makeDeps(), 'bn', READING);
    await withLoc.runner.run('get_week_forecast', {}, signal);
    expect(withLoc.deps.weatherCalls).toEqual([[23.8, 90.4]]);
    expect(deps.weatherCalls).toEqual([]);
  });

  it('throws (tool failed) when the feed fails or has no current reading, and retries next time', async () => {
    let n = 0;
    const deps = makeDeps({
      fetchWeatherFeed: async () => {
        n += 1;
        if (n === 1) throw new Error('weather_500');
        return { daily: {} };
      },
    });
    const { runner } = make(FACTS, null, deps);
    await expect(runner.run('get_today_farm_actions', {}, signal)).rejects.toThrow();
    await expect(runner.run('get_today_farm_actions', {}, signal)).rejects.toThrow('no_current_reading');
    expect(n).toBe(2);
  });
});

describe('farmer record tools', () => {
  it('season', async () => {
    const out: any = await make().runner.run('get_my_season', {}, signal);
    expect(out).toMatchObject({
      source: 'farmer_records',
      season: { crop: 'potato', cropNameBn: 'আলু', dayNumber: 28, stageNow: 'Vegetative growth', nextStep: { dueDate: '2026-12-05' } },
    });
    expect((await make({ ...FACTS, season: null }).runner.run('get_my_season', {}, signal) as any).season).toBeNull();
    await expect(make({ ...FACTS, season: undefined }).runner.run('get_my_season', {}, signal)).rejects.toThrow();
  });

  it('money for the active season, also when the crop is named in Bangla', async () => {
    for (const crop of [undefined, 'potato', 'আলু', 'Potato']) {
      const out: any = await make().runner.run('get_my_money', crop ? { crop } : {}, signal);
      expect(out).toMatchObject({ source: 'farmer_records', found: true, active: true, money: { costTotal: 12500, salesTotal: null, profit: null } });
    }
  });

  it('money for another named crop reads only this uid\'s seasons', async () => {
    const paths: string[] = [];
    const adminFetch = vi.fn(async (path: string) => {
      paths.push(path);
      if (path.startsWith('/documents/users/farmer-1/seasons?')) {
        return json(200, {
          documents: [
            { name: 'x/seasons/s1', fields: { crop: { stringValue: 'paddy_boro' }, stage: { stringValue: 'harvested' }, updatedAt: { stringValue: '2026-05-01' } } },
            { name: 'x/seasons/s2', fields: { crop: { stringValue: 'paddy_aman' }, stage: { stringValue: 'harvested' }, updatedAt: { stringValue: '2026-10-01' } } },
            { name: 'x/seasons/s3', fields: { crop: { stringValue: 'potato' } } },
          ],
        });
      }
      if (path.includes('/seasons/s2/expenses')) {
        return json(200, { documents: [{ name: 'e1', fields: { amount: { integerValue: '3000' }, category: { stringValue: 'seed' } } }] });
      }
      if (path.includes('/seasons/s2/sales')) {
        return json(200, { documents: [{ name: 'x1', fields: { quantityMon: { integerValue: '10' }, pricePerMon: { integerValue: '1200' } } }] });
      }
      return json(404, {});
    });
    const { runner } = make(FACTS, null, makeDeps({ adminFetch }));
    const out: any = await runner.run('get_my_money', { crop: 'ধান' }, signal);
    expect(out).toMatchObject({ found: true, crop: 'paddy_aman', active: false, money: { costTotal: 3000, salesTotal: 12000, profit: 9000 } });
    expect(paths.every((p) => p.startsWith('/documents/users/farmer-1/'))).toBe(true);
  });

  it.each([
    ['part of the crop is unsold', { stage: { stringValue: 'harvested' }, harvestMon: { integerValue: '40' } }, true, -3000, true],
    ['all of it is sold', { stage: { stringValue: 'harvested' }, harvestMon: { integerValue: '5' } }, true, -3000, false],
    ['the crop failed', { stage: { stringValue: 'harvested' }, harvestMon: { integerValue: '0' } }, false, -9000, false],
  ])('costs above sales: %s', async (_name, fields, sold, profit, notAllSold) => {
    const adminFetch = vi.fn(async (path: string) => {
      if (path.startsWith('/documents/users/farmer-1/seasons?')) {
        return json(200, { documents: [{ name: 'x/seasons/s1', fields: { crop: { stringValue: 'onion' }, ...fields } }] });
      }
      if (path.includes('/expenses')) {
        return json(200, { documents: [{ name: 'e1', fields: { amount: { integerValue: '9000' }, category: { stringValue: 'seeds' } } }] });
      }
      if (path.includes('/sales') && sold) {
        return json(200, { documents: [{ name: 'x1', fields: { quantityMon: { integerValue: '5' }, pricePerMon: { integerValue: '1200' } } }] });
      }
      return json(404, {});
    });
    const { runner } = make(FACTS, null, makeDeps({ adminFetch }));
    const out: any = await runner.run('get_my_money', { crop: 'onion' }, signal);
    expect(out.money.profit).toBe(profit);
    expect(out.money.cropNotAllSold === true).toBe(notAllSold);
  });

  it('money for a named crop prefers an open season over a newer harvested one', async () => {
    const asked: string[] = [];
    const adminFetch = vi.fn(async (path: string) => {
      if (path.startsWith('/documents/users/farmer-1/seasons?')) {
        return json(200, {
          documents: [
            { name: 'x/seasons/old', fields: { crop: { stringValue: 'onion' }, stage: { stringValue: 'harvested' }, updatedAt: { stringValue: '2026-11-20' } } },
            { name: 'x/seasons/open1', fields: { crop: { stringValue: 'onion' }, stage: { stringValue: 'growing' }, updatedAt: { stringValue: '2026-09-01' } } },
            { name: 'x/seasons/open2', fields: { crop: { stringValue: 'onion' }, stage: { stringValue: 'sowing' }, updatedAt: { stringValue: '2026-10-01' } } },
          ],
        });
      }
      const m = /seasons\/([^/]+)\/expenses/.exec(path);
      if (m) asked.push(m[1]);
      return json(404, {});
    });
    const out: any = await make(FACTS, null, makeDeps({ adminFetch })).runner.run('get_my_money', { crop: 'পেঁয়াজ' }, signal);
    expect(out).toMatchObject({ found: true, active: true });
    expect(asked).toEqual(['open2']);
  });

  it('money: a crop with no season is unknown, not zero', async () => {
    const adminFetch = async () => json(200, { documents: [] });
    const out: any = await make(FACTS, null, makeDeps({ adminFetch })).runner.run('get_my_money', { crop: 'onion' }, signal);
    expect(out).toMatchObject({ source: 'farmer_records', found: false });
    expect(out.money).toBeUndefined();
  });

  it('money: unknown facts make the tool fail', async () => {
    await expect(make({ ...FACTS, money: undefined }).runner.run('get_my_money', {}, signal)).rejects.toThrow();
  });

  it('open tasks and area warnings', async () => {
    const tasks: any = await make().runner.run('get_open_tasks', {}, signal);
    expect(tasks).toMatchObject({ source: 'farmer_records', tasks: [{ title: 'Irrigate plot 2', overdue: true }] });
    const area: any = await make().runner.run('get_area_warnings', {}, signal);
    expect(area).toMatchObject({ source: 'app_data', areaKnown: true, area: 'Ishwardi, Pabna', warnings: [{ farmers: 4 }] });
    expect((await make({ ...FACTS, area: null }).runner.run('get_area_warnings', {}, signal) as any).areaKnown).toBe(false);
    await expect(make({ ...FACTS, tasks: undefined }).runner.run('get_open_tasks', {}, signal)).rejects.toThrow();
  });
});

describe('get_market_price', () => {
  it('gives no figure and tells the AI not to guess while the price source is off', async () => {
    const { runner } = make(FACTS, null, makeDeps({ getBulletin: async () => { throw new PriceSourcePausedError(); } }));
    const out: any = await runner.run('get_market_price', { crop: 'পেঁয়াজ' }, signal);
    expect(out).toMatchObject({ found: false, paused: true });
    expect(out.note).toMatch(/never state, estimate or remember a price/i);
    expect(JSON.stringify(out)).not.toMatch(/"(low|high)":|৳|taka \d/);
  });

  it('reads the bulletin range and date', async () => {
    const out: any = await make().runner.run('get_market_price', { crop: 'পেঁয়াজ' }, signal);
    expect(out).toMatchObject({
      source: 'govt_bulletin',
      found: true,
      date: null,
      fetchedOn: '2026-11-28',
      stale: false,
      prices: [{ item: 'পেঁয়াজ (দেশী)', low: 110, high: 120, per: 'kg' }],
    });
    expect(out.note).toContain('WHOLESALE');
    expect(out.note).toContain('against a week earlier');
    const en: any = await make().runner.run('get_market_price', { crop: 'Onion' }, signal);
    expect(en.prices[0].low).toBe(110);
  });

  it('rice / paddy: lists the rice items and says it is rice, not paddy', async () => {
    const out: any = await make().runner.run('get_market_price', { crop: 'ধান' }, signal);
    expect(out.prices.map((p: any) => p.item)).toEqual(['বোরো চাল - মোটা', 'বোরো চাল - সরু']);
    expect(out.prices.map((p: any) => p.label)).toEqual(['Coarse Rice', 'Fine Rice (Miniket)']);
    expect(out.note).toContain('not paddy');
  });

  it("puts the Market screen's matched item first, with its label, extra hits after", async () => {
    const items = [
      { name: 'রসুন - আমদানিকৃত', low: 200, high: 220, changePct: 0, direction: 'flat' as const },
      { name: 'রসুন - দেশী', low: 150, high: 170, changePct: 1, direction: 'up' as const },
    ];
    const { runner } = make(FACTS, null, makeDeps({ getBulletin: async () => ({ ...BULLETIN, items }) }));
    const out: any = await runner.run('get_market_price', { crop: 'রসুন' }, signal);
    const screen = matchCommodities(items).matched.find((m) => m.id === 'natore_garlic')!;
    expect(out.prices[0]).toMatchObject({ item: screen.item!.name, label: screen.label, low: 150, high: 170 });
    expect(out.prices[1]).toMatchObject({ item: 'রসুন - আমদানিকৃত', label: null });
    expect(matchMarket(items, 'garlic', 'garlic').primary.map((p) => p.id)).toEqual(['natore_garlic']);
    // The screen's own English label also finds it.
    expect(matchMarket(BULLETIN.items, 'green_chilli', 'Green Chilli').primary[0].label).toBe('Green Chilli');
  });

  it('names the new harvest and the old stock apart, each once', async () => {
    const fresh = { name: 'নতুন আলু', nameEn: 'New potato', low: 20, high: 30, retail: { low: 30, high: 50 }, changePct: 18, direction: 'down' as const };
    const old = { name: 'পুরোনো আলু', nameEn: 'Old potato', low: 14, high: 18, retail: null, changePct: 18, direction: 'down' as const };
    const ask = async (items: BulletinPayload['items'], crop: string): Promise<any> =>
      make(FACTS, null, makeDeps({ getBulletin: async () => ({ ...BULLETIN, items }) })).runner.run('get_market_price', { crop }, signal);
    for (const crop of ['আলু', 'potato']) {
      const both = await ask([fresh, old], crop);
      expect(both.prices.map((p: any) => p.label), crop).toEqual(['New potato', 'Old potato']);
      expect(both.prices[0].retail).toEqual({ low: 30, high: 50 });
      expect((await ask([old], crop)).prices.map((p: any) => p.label), crop).toEqual(['Old potato']);
    }
  });

  it('says clearly when the app has no price for the crop', async () => {
    for (const crop of ['আলু', 'dragon fruit']) {
      const out: any = await make().runner.run('get_market_price', { crop }, signal);
      expect(out).toMatchObject({ source: 'govt_bulletin', found: false });
      expect(out.note).toContain("not in today's government bulletin");
      expect(out.prices).toBeUndefined();
    }
  });

  it("uses the bulletin's own date when it prints one, and says so when it does not", async () => {
    const { runner } = make(FACTS, null, makeDeps({ getBulletin: async () => ({ ...BULLETIN, bulletinDate: '2026-11-26' }) }));
    const dated: any = await runner.run('get_market_price', { crop: 'onion' }, signal);
    expect(dated.date).toBe('2026-11-26');
    const undated: any = await make().runner.run('get_market_price', { crop: 'onion' }, signal);
    expect(undated.note).toContain('prints no date');
    expect(quickAnswerFromTools([{ name: 'get_market_price', result: undated }], 'en')).toContain('list date not known, fetched 2026-11-28');
  });

  it('labels a stale bulletin', async () => {
    const { runner } = make(FACTS, null, makeDeps({ getBulletin: async () => ({ ...BULLETIN, stale: true }) }));
    const out: any = await runner.run('get_market_price', { crop: 'onion' }, signal);
    expect(out).toMatchObject({ stale: true, found: true });
    expect(out.note).toContain('last known');
  });

  describe('a crop that only has a shop price', () => {
    const inKhulna: FarmerFacts = { ...FACTS, profile: { ...FACTS.profile, place: { district: 'Satkhira' } } as FarmerFacts['profile'] };

    it("gives the farmer's own division, always as a shop price", async () => {
      const out: any = await make(inKhulna).runner.run('get_market_price', { crop: 'টমেটো' }, signal);
      expect(out).toMatchObject({ found: true, priceType: 'shop', date: '2026-11-28', shop: { city: 'Khulna', low: 80, high: 90 } });
      expect(out.otherCities).toEqual([{ city: 'Dhaka', cityBn: 'ঢাকা', date: '2026-11-27', low: 70, high: 120 }]);
      expect(out.note).toContain('not what a farmer gets');
      const bn = quickAnswerFromTools([{ name: 'get_market_price', result: out }], 'bn');
      expect(bn).toContain('খুলনা শহরের দোকানে ৳80–90');
      expect(bn).toContain('কৃষক এর চেয়ে কম পান');
      expect(quickAnswerFromTools([{ name: 'get_market_price', result: out }], 'en')).toContain('farmers get less');
    });

    it('says when it is another city, and when there is no price at all', async () => {
      const chili: any = await make(inKhulna).runner.run('get_market_price', { crop: 'chili' }, signal);
      expect(chili.shop.city).toBe('Dhaka');
      expect(chili.note).toContain('another city');
      const none: any = await make(inKhulna).runner.run('get_market_price', { crop: 'brinjal' }, signal);
      expect(none).toMatchObject({ found: false });
      expect(none.shop).toBeUndefined();
      const paused = makeDeps({ getShopPrices: async () => { throw new PriceSourcePausedError(); } });
      expect(await make(inKhulna, null, paused).runner.run('get_market_price', { crop: 'chili' }, signal)).toMatchObject({ found: false });
      const down = makeDeps({ getShopPrices: async () => { throw new Error('down'); } });
      await expect(make(inKhulna, null, down).runner.run('get_market_price', { crop: 'chili' }, signal)).rejects.toThrow('down');
    });
  });

  it('fails when the bulletin cannot be read', async () => {
    const { runner } = make(FACTS, null, makeDeps({ getBulletin: async () => { throw new Error('down'); } }));
    await expect(runner.run('get_market_price', { crop: 'onion' }, signal)).rejects.toThrow();
  });

  it('findBulletinItems matches Bangla whatever the input form', () => {
    expect(findBulletinItems(BULLETIN.items, 'chili', 'chilli')[0].name).toBe('কাঁচা মরিচ');
    expect(findBulletinItems(BULLETIN.items, 'potato', 'potato')).toEqual([]);
  });
});

describe('quickAnswerFromTools', () => {
  it("today: the Home card's own sentences from the tool's numbers, in the answer language", async () => {
    const result: any = await make().runner.run('get_today_farm_actions', {}, signal);
    const bn = quickAnswerFromTools([{ name: 'get_today_farm_actions', result }], 'bn')!;
    const home = todaySignals({ temp: 26, humidity: 70, windSpeed: 8, rainChanceToday: 30, rainChanceNext12h: 30 });
    expect(bn).toContain(signalsSpeech(home, 'bn'));
    expect(home[0].status).toBe(result.actions[0].status);
    expect(quickAnswerFromTools([{ name: 'get_today_farm_actions', result }], 'en')).toContain(signalsSpeech(home, 'en'));
  });

  it('market: the bulletin range with date in Bangla digits after cleaning, or the not-in-bulletin line', async () => {
    const onion: any = await make().runner.run('get_market_price', { crop: 'পেঁয়াজ' }, signal);
    const bn = cleanAnswer(quickAnswerFromTools([{ name: 'get_market_price', result: onion }], 'bn')!, 'bn');
    expect(bn).toContain('পেঁয়াজ (দেশী): ৳১১০–১২০');
    expect(bn).toContain('২০২৬-১১-২৮');
    const en = quickAnswerFromTools([{ name: 'get_market_price', result: onion }], 'en')!;
    expect(en).toContain('Onion: Tk 110–120');
    const potato: any = await make().runner.run('get_market_price', { crop: 'আলু' }, signal);
    expect(quickAnswerFromTools([{ name: 'get_market_price', result: potato }], 'bn')).toContain('আলু: অ্যাপে এখন এর সরকারি দাম নেই');
    expect(quickAnswerFromTools([{ name: 'get_market_price', result: potato }], 'en')).toContain('Potato: the app has no government price for this now');
  });

  it('price trend: the hint, marked as an estimate', () => {
    const onion = { source: 'govt_bulletin', crop: 'onion', cropName: 'পেঁয়াজ', found: true, hint: 'দাম গত ২ সপ্তাহে প্রায় একই আছে।' };
    expect(quickAnswerFromTools([{ name: 'get_price_trend', result: onion as any }], 'bn')).toBe(
      'পেঁয়াজ: দাম গত ২ সপ্তাহে প্রায় একই আছে। (আনুমানিক পরামর্শ)'
    );
  });

  it('is null when no today or market data came back', () => {
    expect(quickAnswerFromTools([], 'bn')).toBeNull();
    expect(quickAnswerFromTools([{ name: 'get_my_season', result: { source: 'farmer_records' } }], 'bn')).toBeNull();
    expect(quickAnswerFromTools([{ name: 'get_today_farm_actions', result: { source: 'app_data', status: 'location_unknown' } }], 'bn')).toBeNull();
    expect(quickAnswerFromTools([{ name: 'get_market_price', result: { source: 'govt_bulletin', found: false } }], 'en')).toBeNull();
  });
});

describe('lookup_disease', () => {
  it('finds an entry by English or Bangla name, in the answer language', async () => {
    const bn: any = await make().runner.run('lookup_disease', { name: 'late blight', crop: 'potato' }, signal);
    expect(bn).toMatchObject({ source: 'app_data', found: true });
    expect(bn.diseases[0].name.toLowerCase()).toContain('late blight');
    expect(bn.diseases[0].symptoms).toMatch(/[ঀ-৿]/);
    const en: any = await make(FACTS, null, makeDeps(), 'en').runner.run('lookup_disease', { name: bn.diseases[0].nameBn }, signal);
    expect(en.found).toBe(true);
    expect(en.diseases[0].symptoms).not.toMatch(/[ঀ-৿]/);
  });

  it('says when it is not in the reference', async () => {
    const out: any = await make().runner.run('lookup_disease', { name: 'zzzz unknown' }, signal);
    expect(out).toMatchObject({ source: 'app_data', found: false });
  });
});

describe('canonicalCrop', () => {
  it('maps names to one key', () => {
    expect(canonicalCrop('আলু')).toBe('potato');
    expect(canonicalCrop('Rice')).toBe('paddy');
    expect(canonicalCrop('paddy_boro')).toBe('paddy');
    expect(canonicalCrop('Chilli')).toBe('chili');
    expect(canonicalCrop('')).toBe('');
    expect(canonicalCrop(undefined)).toBe('');
  });

  it('rejects an unknown tool', async () => {
    await expect(make().runner.run('write_cost', {}, signal)).rejects.toThrow('unknown_tool');
  });
});

describe('proposal tools and the farmer\'s own words', () => {
  const seasonsBody = { documents: [{ name: 'x/seasons/s1', fields: { crop: { stringValue: 'potato' }, stage: { stringValue: 'growing' } } }] };

  it('without the farmer\'s words nothing is proposed; with them the amount passes; seasons are read 100 at a time', async () => {
    const paths: string[] = [];
    const adminFetch = vi.fn(async (path: string) => {
      paths.push(path);
      return json(200, seasonsBody);
    });
    const deps = makeDeps({ adminFetch });
    const none = createAssistantTools({ uid: 'farmer-1', lang: 'bn', facts: FACTS, location: null, deps });
    await expect(none.run('propose_log_cost', { amount: 900, category: 'fertilizer' }, signal)).rejects.toMatchObject({
      name: 'ToolArgError',
      reason: expect.stringMatching(/^amount_not_in_message/),
    });
    const said = createAssistantTools({ uid: 'farmer-1', lang: 'bn', facts: FACTS, location: null, farmerTexts: ['আজ ৯০০ টাকার ইউরিয়া কিনলাম'], deps });
    await said.run('propose_log_cost', { amount: 900, category: 'fertilizer' }, signal);
    expect(said.actions!().proposals).toHaveLength(1);
    expect(paths.some((p) => p.startsWith('/documents/users/farmer-1/seasons?pageSize=100'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Phase 14: the season estimate and the price trend
// ---------------------------------------------------------------------------

/** Potato on 1 bigha (33 decimals), sown 1 Nov, fertiliser well over typical. */
const POTATO_INPUT: ForecastInputFacts = {
  season: { crop: 'potato', stage: 'growing', sowingDate: '2026-11-01', expectedYieldMon: 0, expectedPricePerMon: 0 },
  landDecimals: 33,
  expenses: [
    { category: 'seeds', amount: 8000 },
    { category: 'fertilizer', amount: 12000 },
    { category: 'labor', amount: 1500 },
  ],
  sales: [],
};

const homeForecast = (input: ForecastInputFacts, marketPrice: { perMon: number; source: 'bulletin' } | null = null) =>
  seasonForecast({
    ...input,
    benchmark: CROP_BENCHMARKS[input.season.crop] ?? null,
    today: '2026-11-28',
    marketPrice,
  });

describe('get_my_money: the season estimate', () => {
  it("gives the Home card's numbers and wording for the active season", async () => {
    const facts: FarmerFacts = { ...FACTS, forecastInput: POTATO_INPUT };
    const out: any = await make(facts).runner.run('get_my_money', {}, signal);
    const home = homeForecast(POTATO_INPUT);
    const head = forecastHeadline(home, 'bn')!;
    expect(out.estimate).toMatchObject({
      headline: `${head.label}: ${head.amount}`,
      expectedNet: home.expectedNet,
      costSoFar: 21500,
      expectedCost: home.expectedCost,
      pricePerMon: { value: home.pricePerMon!.value, source: 'benchmark', label: 'আনুমানিক' },
      confidence: home.confidence,
    });
    expect(out.estimate.overTypical.map((o: any) => o.line)).toEqual(overItemLines(home, 'bn'));
    expect(out.estimate.overTypical[0]).toMatchObject({ item: 'fertilizer', spent: 12000 });
    expect(out.estimate.missing).toContain('বাজারদর বা বিক্রির দাম');
    expect(out.notes.estimate).toMatch(/estimate/);
    // Kept small for the model.
    expect(JSON.stringify(out).length).toBeLessThan(2500);
  });

  it('uses the low end of the bulletin per mon for onion, as Home does; never rice for paddy', async () => {
    const onion: ForecastInputFacts = { ...POTATO_INPUT, season: { ...POTATO_INPUT.season, crop: 'onion' } };
    const facts: FarmerFacts = { ...FACTS, season: { ...FACTS.season!, crop: 'onion' }, forecastInput: onion };
    const out: any = await make(facts).runner.run('get_my_money', {}, signal);
    // পেঁয়াজ (দেশী) 110–120 a kg -> 110 × 40.
    expect(out.estimate.pricePerMon).toMatchObject({ value: 4400, source: 'bulletin', label: 'সরকারি তথ্য' });
    expect(out.estimate.expectedNet).toEqual(homeForecast(onion, { perMon: 4400, source: 'bulletin' }).expectedNet);

    const paddy: ForecastInputFacts = { ...POTATO_INPUT, season: { ...POTATO_INPUT.season, crop: 'paddy_boro' } };
    const getBulletin = vi.fn(async () => BULLETIN);
    const p: any = await make(
      { ...FACTS, season: { ...FACTS.season!, crop: 'paddy_boro' }, forecastInput: paddy },
      null,
      makeDeps({ getBulletin })
    ).runner.run('get_my_money', {}, signal);
    expect(getBulletin).not.toHaveBeenCalled();
    expect(p.estimate.pricePerMon.source).not.toBe('bulletin');
  });

  it('a bulletin that cannot be read leaves the bulletin price out (Home has none either)', async () => {
    const onion: ForecastInputFacts = { ...POTATO_INPUT, season: { ...POTATO_INPUT.season, crop: 'onion' } };
    const deps = makeDeps({ getBulletin: async () => { throw new Error('down'); } });
    const out: any = await make({ ...FACTS, season: { ...FACTS.season!, crop: 'onion' }, forecastInput: onion }, null, deps).runner.run('get_my_money', {}, signal);
    expect(out.estimate.expectedNet).toEqual(homeForecast(onion).expectedNet);
    expect(out.estimate.pricePerMon.source).toBe('benchmark');
  });

  it('says so when there is no estimate, without failing the money answer', async () => {
    const none: any = await make({ ...FACTS, forecastInput: null }).runner.run('get_my_money', {}, signal);
    expect(none).toMatchObject({ found: true, estimate: null, money: { costTotal: 12500 } });
    expect(none.notes.estimate).toMatch(/No season estimate/);
    const unknown: any = await make({ ...FACTS, forecastInput: undefined }).runner.run('get_my_money', {}, signal);
    expect(unknown.estimate).toBeNull();
    expect(unknown.notes.estimate).toMatch(/could not be read/);
  });
});

const historyDoc = (date: string, items: Record<string, [number, number, string?]>) => ({
  name: `projects/p/databases/(default)/documents/priceHistory/${date}`,
  fields: {
    date: { stringValue: date },
    items: {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(items).map(([id, [low, high, unit]]) => [
            id,
            { mapValue: { fields: { low: { integerValue: String(low) }, high: { integerValue: String(high) }, unit: { stringValue: unit ?? 'kg' } } } },
          ])
        ),
      },
    },
  },
});

/** Onion rising from 80–90 to 100–110 over 20 days; rice flat. Newest first, as the list returns them. */
const HISTORY = [
  historyDoc('2026-11-28', { faridpur_onion: [100, 110], dinajpur_rice: [52, 55] }),
  historyDoc('2026-11-24', { faridpur_onion: [96, 104], dinajpur_rice: [52, 55] }),
  historyDoc('2026-11-20', { faridpur_onion: [90, 100], dinajpur_rice: [52, 55] }),
  historyDoc('2026-11-14', { faridpur_onion: [85, 95], dinajpur_rice: [52, 55] }),
  historyDoc('2026-11-08', { faridpur_onion: [80, 90], dinajpur_rice: [52, 55] }),
];

const historyDeps = (documents: unknown[] = HISTORY) => {
  const paths: string[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const adminFetch = vi.fn(async (path: string, init?: RequestInit) => {
    paths.push(path);
    inits.push(init);
    return json(200, { documents });
  });
  return { deps: makeDeps({ adminFetch }), paths, inits, adminFetch };
};

const asDays = (docs: any[]): PriceHistoryDoc[] =>
  docs.map((d) => ({
    date: d.fields.date.stringValue,
    items: Object.fromEntries(
      Object.entries<any>(d.fields.items.mapValue.fields).map(([id, v]) => [
        id,
        { low: Number(v.mapValue.fields.low.integerValue), high: Number(v.mapValue.fields.high.integerValue), unit: 'kg' },
      ])
    ),
  }));

describe('get_price_trend', () => {
  it('declares one crop argument', () => {
    const d = TOOL_DECLARATIONS.find((t) => t.name === 'get_price_trend')!;
    expect(Object.keys((d.parameters as any).properties)).toEqual(['crop']);
  });

  it("reads the last 60 stored days with one GET and gives the Market card's trend and hint", async () => {
    const { deps, paths, inits } = historyDeps();
    const { runner } = make(FACTS, null, deps);
    const out: any = await runner.run('get_price_trend', { crop: 'পেঁয়াজ' }, signal);
    const trend = priceTrend(historyPoints(asDays(HISTORY), 'faridpur_onion'), '2026-11-28');
    const hint = sellHint({ trend, storable: true });
    expect(out).toMatchObject({
      source: 'govt_bulletin',
      found: true,
      inGovtList: true,
      crop: 'onion',
      storable: true,
      unit: 'কেজি',
      latest: { date: '2026-11-28', low: 100, high: 110, lowPerMon: 4000, highPerMon: 4400 },
      change14dPct: trend.change14d,
      change30dPct: trend.change30d,
      direction: 'up',
      enoughData: true,
      daysOfData: 5,
      hint: hint.text.bn,
      sources: { price: 'সরকারি তথ্য', hint: 'আনুমানিক' },
    });
    expect(out.hint).toContain('দাম আবার কমতেও পারে');
    expect(paths).toEqual(['/documents/priceHistory?pageSize=60&orderBy=__name__%20desc']);
    expect(inits[0]?.method).toBeUndefined();
    // One read per turn.
    await runner.run('get_price_trend', { crop: 'onion' }, signal);
    expect(paths).toHaveLength(1);
  });

  it('answers in English and adds the local farmer price when the area has one for this crop', async () => {
    const { deps } = historyDeps();
    const local = { crop: 'onion', avgPerMon: 3600, lowPerMon: 3400, highPerMon: 3800, farmers: 4, lastDay: '2026-11-27' };
    const facts: FarmerFacts = { ...FACTS, area: { ...FACTS.area!, localPrice: local } };
    const out: any = await make(facts, null, deps, 'en').runner.run('get_price_trend', { crop: 'onion' }, signal);
    const trend = priceTrend(historyPoints(asDays(HISTORY), 'faridpur_onion'), '2026-11-28');
    expect(out.hint).toBe(sellHint({ trend, storable: true, localPrice: { avgPerMon: 3600, farmers: 4 } }).text.en);
    expect(out.localPrice).toMatchObject({ avgPerMon: 3600, farmers: 4 });
    expect(out.sources).toEqual({ price: 'Government data', hint: 'Estimate' });
  });

  it('a crop not in the government list is a clear answer, not an error, and reads nothing', async () => {
    const { deps, adminFetch } = historyDeps();
    for (const crop of ['ধান', 'tomato', 'something odd']) {
      const out: any = await make(FACTS, null, deps).runner.run('get_price_trend', { crop }, signal);
      expect(out).toMatchObject({ source: 'govt_bulletin', found: false, inGovtList: false });
      expect(out.latest).toBeUndefined();
    }
    const paddy: any = await make(FACTS, null, deps).runner.run('get_price_trend', { crop: 'ধান' }, signal);
    expect(paddy.text).toBe('ধান-এর সরকারি পাইকারি দাম অ্যাপে নেই, তাই দামের ধারা দেখানো যাচ্ছে না।');
    expect(paddy.storable).toBe(isStorableCrop('paddy'));
    expect(adminFetch).not.toHaveBeenCalled();
  });

  it("uses the active season's crop when none is named", async () => {
    const out: any = await make(FACTS, null, historyDeps().deps).runner.run('get_price_trend', {}, signal);
    expect(out).toMatchObject({ crop: 'potato', found: true, latest: null });
  });

  it('says how few days there are when history is short, or none', async () => {
    const short: any = await make(FACTS, null, historyDeps(HISTORY.slice(0, 2)).deps).runner.run('get_price_trend', { crop: 'onion' }, signal);
    expect(short).toMatchObject({ found: true, enoughData: false, direction: 'unknown', daysOfData: 2 });
    expect(short.hint).toBe('এখনো যথেষ্ট দামের তথ্য জমেনি (২ দিনের তথ্য আছে)।');
    const empty: any = await make(FACTS, null, makeDeps({ adminFetch: async () => json(200, {}) })).runner.run('get_price_trend', { crop: 'onion' }, signal);
    expect(empty).toMatchObject({ found: true, latest: null, daysOfData: 0 });
  });

  it('fails (tool failed) when the history cannot be read', async () => {
    const deps = makeDeps({ adminFetch: async () => json(500, {}) });
    await expect(make(FACTS, null, deps).runner.run('get_price_trend', { crop: 'onion' }, signal)).rejects.toThrow();
  });

  it('gives a short fixed answer from the hint when the model cannot finish', async () => {
    const out: any = await make(FACTS, null, historyDeps().deps).runner.run('get_price_trend', { crop: 'onion' }, signal);
    expect(quickAnswerFromTools([{ name: 'get_price_trend', result: out }], 'bn')).toContain(out.hint);
    const paddy: any = await make(FACTS, null, historyDeps().deps).runner.run('get_price_trend', { crop: 'paddy' }, signal);
    expect(quickAnswerFromTools([{ name: 'get_price_trend', result: paddy }], 'bn')).toBe(paddy.text);
  });
});
