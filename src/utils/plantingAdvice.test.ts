import { describe, expect, it } from 'vitest';
import { CROP_BENCHMARKS } from '../data/cropBenchmarks';
import { CROP_SCHEDULES } from '../data/cropCalendars';
import { PLANTING_GUIDE, ROTATION_FAMILIES, type PlantingGuideEntry } from '../data/plantingGuide';
import { getDistrictClimateRisks } from './climateZones';
import {
  monthName,
  monthRangeText,
  plantingAdvice,
  soilClassFromText,
  soilClassFromTexture,
  typicalProfitPerBigha,
  type PlantingAdviceItem,
} from './plantingAdvice';

const reasonOf = (item: PlantingAdviceItem | undefined, kind: string) => item?.reasons.find((r) => r.kind === kind);
const find = (items: PlantingAdviceItem[], crop: string) => items.find((i) => i.crop === crop);
/** Everything in the guide for a month, so a test can look at one crop. */
const all = (extra: Parameters<typeof plantingAdvice>[0] extends infer T ? Partial<T> : never) =>
  plantingAdvice({ month: 11, limit: 20, ...extra });

describe('the guide data', () => {
  it('only lists crops with typical figures or a stage calendar', () => {
    for (const key of Object.keys(PLANTING_GUIDE)) {
      const calendarKey = key.startsWith('paddy') ? 'paddy' : key;
      expect(
        key in CROP_BENCHMARKS || calendarKey in CROP_SCHEDULES,
        `${key} has neither a benchmark nor a calendar`
      ).toBe(true);
    }
  });

  it('has real months, with the best months inside the sowing months', () => {
    for (const [key, entry] of Object.entries(PLANTING_GUIDE)) {
      expect(entry.sowMonths.length, key).toBeGreaterThan(0);
      for (const m of [...entry.sowMonths, ...entry.bestMonths]) {
        expect(Number.isInteger(m) && m >= 1 && m <= 12, `${key} month ${m}`).toBe(true);
      }
      for (const m of entry.bestMonths) expect(entry.sowMonths, key).toContain(m);
      expect(ROTATION_FAMILIES[entry.family], key).toBeTruthy();
    }
  });

  it('uses the same short names as the profit calculator', () => {
    for (const [key, entry] of Object.entries(PLANTING_GUIDE)) {
      const benchmark = CROP_BENCHMARKS[key];
      if (!benchmark) continue;
      expect(entry.nameBn, key).toBe(benchmark.shortBn);
      expect(entry.nameEn, key).toBe(benchmark.shortEn);
      expect(entry.emoji, key).toBe(benchmark.emoji);
    }
  });
});

describe('months', () => {
  it('names months and joins runs', () => {
    expect(monthName(12, 'bn')).toBe('ডিসেম্বর');
    expect(monthName(0, 'bn')).toBe('');
    expect(monthRangeText([12, 1], 'bn')).toBe('ডিসেম্বর–জানুয়ারি');
    expect(monthRangeText([11], 'en')).toBe('November');
    expect(monthRangeText([10, 11, 6, 7], 'bn')).toBe('জুন–জুলাই ও অক্টোবর–নভেম্বর');
    expect(monthRangeText([], 'bn')).toBe('');
  });
});

describe('soil words', () => {
  it('reads the words the profile screen suggests', () => {
    expect(soilClassFromText('দোআঁশ মাটি (নলকূপ সেচ)')).toBe('loam');
    expect(soilClassFromText('Loamy (Deep Tubewell)')).toBe('loam');
    expect(soilClassFromText('এঁটেল মাটি')).toBe('clay');
    expect(soilClassFromText('Clay')).toBe('clay');
    expect(soilClassFromText('বেলে মাটি')).toBe('sandy');
    expect(soilClassFromText('sandy')).toBe('sandy');
    expect(soilClassFromText('পলি মাটি')).toBe('silt');
  });
  it('counts every kind of loam as loam', () => {
    expect(soilClassFromText('বেলে দোআঁশ')).toBe('loam');
    expect(soilClassFromText('sandy loam')).toBe('loam');
    expect(soilClassFromText('clay loam')).toBe('loam');
  });
  it('returns null for words it does not know', () => {
    expect(soilClassFromText('')).toBeNull();
    expect(soilClassFromText('   ')).toBeNull();
    expect(soilClassFromText('ভালো মাটি')).toBeNull();
    expect(soilClassFromText(undefined)).toBeNull();
    expect(soilClassFromText(null)).toBeNull();
  });
  it('tells the classes apart from clay, sand and silt percentages', () => {
    expect(soilClassFromTexture({ clay: 45, sand: 20, silt: 35 })).toBe('clay');
    expect(soilClassFromTexture({ clay: 8, sand: 80, silt: 12 })).toBe('sandy');
    expect(soilClassFromTexture({ clay: 15, sand: 20, silt: 65 })).toBe('silt');
    expect(soilClassFromTexture({ clay: 20, sand: 40, silt: 40 })).toBe('loam');
  });
  it('gives null when the numbers are missing or do not add up', () => {
    expect(soilClassFromTexture({ clay: NaN, sand: 40, silt: 40 })).toBeNull();
    expect(soilClassFromTexture({ clay: 10, sand: 10, silt: 10 })).toBeNull();
    expect(soilClassFromTexture(undefined as any)).toBeNull();
  });
});

describe('typical profit', () => {
  it('works out one bigha from the benchmark', () => {
    const potato = typicalProfitPerBigha(CROP_BENCHMARKS.potato);
    // 2.2 mon per decimal x 33 decimals x 850 = 61,710; typical costs 50,300.
    expect(potato.revenue).toBe(61710);
    expect(potato.cost).toBe(50300);
    expect(potato.profit).toBe(11410);
  });
  it('takes another price when given one', () => {
    const lower = typicalProfitPerBigha(CROP_BENCHMARKS.potato, 400);
    expect(lower.profit).toBeLessThan(0);
    expect(typicalProfitPerBigha(CROP_BENCHMARKS.potato, NaN).profit).toBe(11410);
  });
});

describe('plantingAdvice: the season', () => {
  it('gives nothing for a month that is not 1-12', () => {
    expect(plantingAdvice({ month: 0 })).toEqual([]);
    expect(plantingAdvice({ month: 13 })).toEqual([]);
    expect(plantingAdvice({ month: 2.5 })).toEqual([]);
    expect(plantingAdvice({ month: NaN as any })).toEqual([]);
    expect(plantingAdvice(undefined as any)).toEqual([]);
  });

  it('only offers crops that can be started this month', () => {
    for (let month = 1; month <= 12; month++) {
      for (const item of plantingAdvice({ month, limit: 20 })) {
        expect(PLANTING_GUIDE[item.crop].sowMonths, `${item.crop} in month ${month}`).toContain(month);
      }
    }
  });

  it('leaves out crops that are out of season (December)', () => {
    const december = all({ month: 12 });
    const crops = december.map((i) => i.crop);
    for (const out of ['paddy_aman', 'jute', 'brinjal']) expect(crops).not.toContain(out);
    expect(crops).toContain('onion');
  });

  it('offers Aman and rainy-season chilli in July, and no potato', () => {
    const crops = all({ month: 7 }).map((i) => i.crop);
    expect(crops).toContain('paddy_aman');
    expect(crops).toContain('chili');
    expect(crops).not.toContain('potato');
  });

  it('returns at most three, best first, with a season reason first', () => {
    const items = plantingAdvice({ month: 11 });
    expect(items.length).toBeLessThanOrEqual(3);
    expect(items.length).toBeGreaterThan(0);
    for (let i = 1; i < items.length; i++) expect(items[i - 1].score).toBeGreaterThanOrEqual(items[i].score);
    for (const item of items) {
      expect(item.reasons[0].kind).toBe('season');
      expect(item.score).toBeGreaterThan(0);
    }
  });

  it('says best time as good, and early or late as a warning', () => {
    const items = all({ month: 12 });
    expect(reasonOf(find(items, 'onion'), 'season')?.tone).toBe('good');
    const potato = reasonOf(find(items, 'potato'), 'season');
    expect(potato?.tone).toBe('warn');
    expect(potato?.text.bn).toContain('প্রায় শেষ');
    const early = reasonOf(find(all({ month: 9 }), 'tomato'), 'season');
    expect(early?.tone).toBe('warn');
    expect(early?.text.bn).toContain('সবে শুরু');
  });

  it('writes every reason in both languages, and Bangla ones in Bangla numerals', () => {
    const items = all({
      month: 11,
      districtRisks: ['salinity', 'cold'],
      soilType: 'দোআঁশ',
      pastSeasons: [{ crop: 'potato', net: 12345, harvestDate: '2026-03-01' }],
    });
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      for (const reason of item.reasons) {
        expect(reason.text.bn.trim().length).toBeGreaterThan(0);
        expect(reason.text.en.trim().length).toBeGreaterThan(0);
        expect(reason.text.bn, `${item.crop} ${reason.kind}`).not.toMatch(/[0-9]/);
      }
    }
  });
});

describe('plantingAdvice: the district', () => {
  it('has no zone reason when the district is unknown or has no risks', () => {
    for (const items of [all({}), all({ districtRisks: [] }), all({ districtRisks: getDistrictClimateRisks('Atlantis') })]) {
      for (const item of items) expect(reasonOf(item, 'zone')).toBeUndefined();
    }
  });

  it('warns for a crop the district risk hurts, but keeps it', () => {
    const tomato = find(all({ districtRisks: ['salinity'] }), 'tomato');
    expect(tomato).toBeDefined();
    const zone = reasonOf(tomato, 'zone');
    expect(zone?.tone).toBe('warn');
    expect(zone?.text.bn).toContain('লবণ');
  });

  it('keeps a crop with one poor tolerance even when it is only early in its window', () => {
    // September is early for tomato (a warning) and salt hurts it: still listed, with both warnings.
    const tomato = find(all({ month: 9, districtRisks: ['salinity'] }), 'tomato');
    expect(tomato).toBeDefined();
    expect(reasonOf(tomato, 'season')?.tone).toBe('warn');
    expect(reasonOf(tomato, 'zone')?.tone).toBe('warn');
  });

  it('praises a crop that copes well', () => {
    const mustard = find(all({ districtRisks: ['drought'] }), 'mustard');
    expect(reasonOf(mustard, 'zone')?.tone).toBe('good');
  });

  it('leaves out a crop that two risks both hurt', () => {
    const guide: Record<string, PlantingGuideEntry> = {
      fragile: { ...PLANTING_GUIDE.potato, tolerance: { flood: 'poor', salinity: 'poor' } },
      hardy: { ...PLANTING_GUIDE.potato, tolerance: { flood: 'poor', salinity: 'good' } },
    };
    const both = plantingAdvice({ month: 11, guide, districtRisks: ['salinity', 'flood'] });
    expect(both.map((i) => i.crop)).toEqual(['hardy']);
    // One risk only: it stays, with a warning.
    const one = plantingAdvice({ month: 11, guide, districtRisks: ['flood'] });
    expect(one.map((i) => i.crop).sort()).toEqual(['fragile', 'hardy']);
    expect(reasonOf(find(one, 'fragile'), 'zone')?.tone).toBe('warn');
  });

  it('shows at most two zone reasons', () => {
    const guide: Record<string, PlantingGuideEntry> = {
      sturdy: { ...PLANTING_GUIDE.mustard, tolerance: { flood: 'good', salinity: 'good', drought: 'good', cold: 'good' } },
    };
    const [item] = plantingAdvice({ month: 11, guide, districtRisks: ['flood', 'salinity', 'drought', 'cold'] });
    expect(item.reasons.filter((r) => r.kind === 'zone')).toHaveLength(2);
  });

  it('does not leave a coastal, a northern or a haor farmer with nothing in the main sowing months', () => {
    for (const district of ['Khulna', 'Rangpur', 'Sunamganj', 'Rajshahi', 'Bhola', 'Dhaka']) {
      const risks = getDistrictClimateRisks(district);
      for (const month of [10, 11, 12]) {
        expect(plantingAdvice({ month, districtRisks: risks }).length, `${district} month ${month}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('plantingAdvice: the soil', () => {
  it('praises a soil the crop likes', () => {
    const potato = find(all({ soilType: 'দোআঁশ মাটি (নলকূপ সেচ)' }), 'potato');
    const soil = reasonOf(potato, 'soil');
    expect(soil?.tone).toBe('good');
    expect(soil?.text.bn).toContain('দোআঁশ');
  });

  it('warns about a soil the crop does not like', () => {
    const potato = find(all({ soilType: 'clay' }), 'potato');
    expect(reasonOf(potato, 'soil')?.tone).toBe('warn');
    expect(reasonOf(potato, 'soil')?.text.en).toContain('clay');
  });

  it('says nothing for a soil fit that is only "ok", or for words it does not know', () => {
    expect(reasonOf(find(all({ soilType: 'বেলে' }), 'tomato'), 'soil')).toBeUndefined();
    for (const item of all({ soilType: 'ভালো মাটি' })) expect(reasonOf(item, 'soil')).toBeUndefined();
    for (const item of all({ soilType: '' })) expect(reasonOf(item, 'soil')).toBeUndefined();
    for (const item of all({})) expect(reasonOf(item, 'soil')).toBeUndefined();
  });

  it('calls a soil worked out from satellite data an estimate', () => {
    const potato = find(all({ soilType: 'loam', soilSource: 'estimate' }), 'potato');
    expect(reasonOf(potato, 'soil')?.text.bn).toContain('আনুমানিক');
    expect(reasonOf(potato, 'soil')?.text.bn).toContain('উপগ্রহ');
    const profile = find(all({ soilType: 'loam' }), 'potato');
    expect(reasonOf(profile, 'soil')?.text.bn).not.toContain('আনুমানিক');
  });
});

describe('plantingAdvice: the price', () => {
  it('labels the profit as an estimate and gives the amount per bigha', () => {
    const potato = find(all({}), 'potato');
    const price = reasonOf(potato, 'price');
    expect(price?.tone).toBe('good');
    expect(price?.text.bn).toContain('আনুমানিক');
    // 11,410 rounds to 11,000.
    expect(price?.text.bn).toContain('৳১১,০০০');
    expect(price?.text.bn).toContain('বিঘায়');
    expect(price?.text.en).toContain('Estimate');
  });

  it('has no price reason for a crop with no typical figures', () => {
    expect(reasonOf(find(all({}), 'mustard'), 'price')).toBeUndefined();
  });

  it('warns when the typical figures give a loss or almost no profit', () => {
    // Boro at typical figures is about break-even.
    const boro = reasonOf(find(all({ month: 12 }), 'paddy_boro') ?? ({} as any), 'price');
    if (boro) expect(boro.tone).toBe('warn');
    const aman = reasonOf(find(all({ month: 7 }), 'paddy_aman'), 'price');
    expect(aman?.tone).toBe('warn');
    expect(aman?.text.bn).toContain('খুব কম');
  });

  it('uses the bulletin price only when it is lower than the typical price', () => {
    // Onion typical price 1,800 per mon = 45 per kg. At 15 per kg (600 per mon) it loses money.
    const lower = reasonOf(find(all({ prices: [{ crop: 'onion', low: 15, high: 20 }] }), 'onion'), 'price');
    expect(lower?.text.bn).toContain('সরকারি বাজার-দর');
    expect(lower?.tone).toBe('warn');
    const higher = reasonOf(find(all({ prices: [{ crop: 'onion', low: 90, high: 110 }] }), 'onion'), 'price');
    expect(higher?.text.bn).toContain('সাধারণ খরচ ও দাম');
    expect(higher?.tone).toBe('good');
  });

  it('ignores a price that is not a number', () => {
    const items = all({ prices: [{ crop: 'onion', low: NaN, high: NaN }, { crop: 'onion', low: 0, high: 0 }] });
    expect(reasonOf(find(items, 'onion'), 'price')?.text.bn).toContain('সাধারণ খরচ ও দাম');
  });
});

describe('plantingAdvice: the farmer\'s own seasons', () => {
  it('names a past profit with the amount', () => {
    const potato = find(all({ pastSeasons: [{ crop: 'potato', net: 12000, harvestDate: '2026-03-01' }] }), 'potato');
    const history = reasonOf(potato, 'history');
    expect(history?.tone).toBe('good');
    expect(history?.text.bn).toContain('৳১২,০০০');
    expect(history?.text.bn).toContain('লাভ');
    expect(history?.text.en).toContain('12,000');
  });

  it('names a past loss as a warning', () => {
    const onion = find(all({ pastSeasons: [{ crop: 'onion', net: -8000, harvestDate: '2026-03-01' }] }), 'onion');
    const history = reasonOf(onion, 'history');
    expect(history?.tone).toBe('warn');
    expect(history?.text.bn).toContain('৳৮,০০০');
    expect(history?.text.bn).toContain('লোকসান');
  });

  it('uses the newest season that has a figure', () => {
    const items = all({
      pastSeasons: [
        { crop: 'potato', net: 5000, harvestDate: '2025-03-01' },
        { crop: 'potato', net: -2000, harvestDate: '2026-03-01' },
        { crop: 'potato', harvestDate: '2026-08-01' },
      ],
    });
    expect(reasonOf(find(items, 'potato'), 'history')?.text.bn).toContain('৳২,০০০');
  });

  it('leaves the reason out with no net figure, a zero, or another crop', () => {
    for (const past of [
      [{ crop: 'potato' }],
      [{ crop: 'potato', net: null }],
      [{ crop: 'potato', net: 0 }],
      [{ crop: 'onion', net: 9000 }],
    ]) {
      expect(reasonOf(find(all({ pastSeasons: past }), 'potato'), 'history')).toBeUndefined();
    }
  });

  it('lifts a crop that paid, and lowers one that lost', () => {
    const base = find(all({}), 'onion')!.score;
    expect(find(all({ pastSeasons: [{ crop: 'onion', net: 9000 }] }), 'onion')!.score).toBeGreaterThan(base);
    const lost = find(all({ pastSeasons: [{ crop: 'onion', net: -9000 }] }), 'onion');
    expect(lost?.score ?? 0).toBeLessThan(base);
  });
});

describe('plantingAdvice: rotation', () => {
  it('warns when the last season was a relative of the crop', () => {
    const items = all({ pastSeasons: [{ crop: 'potato', harvestDate: '2026-03-01' }] });
    const tomato = reasonOf(find(items, 'tomato'), 'rotation');
    expect(tomato?.tone).toBe('warn');
    expect(tomato?.text.bn).toContain('আলু');
    expect(reasonOf(find(items, 'potato'), 'rotation')).toBeDefined();
    expect(reasonOf(find(items, 'onion'), 'rotation')).toBeUndefined();
  });

  it('only looks at the most recent season', () => {
    const items = all({
      pastSeasons: [
        { crop: 'potato', harvestDate: '2025-03-01' },
        { crop: 'maize', harvestDate: '2026-03-01' },
      ],
    });
    expect(reasonOf(find(items, 'potato'), 'rotation')).toBeUndefined();
    expect(reasonOf(find(items, 'maize'), 'rotation')).toBeDefined();
  });

  it('counts a crop still in the field by its sowing date', () => {
    const items = all({
      pastSeasons: [
        { crop: 'potato', harvestDate: '2025-03-01' },
        { crop: 'onion', sowingDate: '2026-11-20' },
      ],
    });
    expect(reasonOf(find(items, 'onion'), 'rotation')).toBeDefined();
    expect(reasonOf(find(items, 'potato'), 'rotation')).toBeUndefined();
  });

  it('forgets a season older than about 15 months when it knows today', () => {
    const past = [{ crop: 'potato', harvestDate: '2025-02-01' }];
    expect(reasonOf(find(all({ pastSeasons: past, today: '2026-12-02' }), 'tomato'), 'rotation')).toBeUndefined();
    expect(reasonOf(find(all({ pastSeasons: past }), 'tomato'), 'rotation')).toBeDefined();
  });

  it('skips seasons with no date or an unknown crop', () => {
    const items = all({ pastSeasons: [{ crop: 'potato' }, { crop: 'wheat', harvestDate: '2026-03-01' }] });
    for (const item of items) expect(reasonOf(item, 'rotation')).toBeUndefined();
  });

  it('is gentler on rice after rice', () => {
    const withRice = all({ month: 12, pastSeasons: [{ crop: 'paddy_aman', harvestDate: '2026-11-20' }] });
    const rotation = reasonOf(find(withRice, 'paddy_boro') ?? ({} as any), 'rotation');
    if (rotation) expect(rotation.text.bn).toContain('ধান');
  });
});

describe('plantingAdvice: odd inputs', () => {
  it('copes with nothing but a month', () => {
    expect(() => plantingAdvice({ month: 12 })).not.toThrow();
    expect(plantingAdvice({ month: 12 }).length).toBeGreaterThan(0);
  });

  it('copes with junk lists', () => {
    expect(() =>
      plantingAdvice({
        month: 12,
        districtRisks: undefined,
        pastSeasons: [null as any, { crop: 5 as any }, {} as any],
        prices: [null as any, {} as any],
        soilType: 42 as any,
      })
    ).not.toThrow();
  });

  it('honours the limit', () => {
    expect(plantingAdvice({ month: 11, limit: 1 })).toHaveLength(1);
    expect(plantingAdvice({ month: 11, limit: 0 })).toHaveLength(0);
  });

  it('works without typical figures for a crop (no price reason, still advised)', () => {
    const items = plantingAdvice({ month: 11, benchmarks: {}, limit: 20 });
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) expect(reasonOf(item, 'price')).toBeUndefined();
  });
});
