import { describe, expect, it } from 'vitest';
import type { OfficialBulletin } from '../../services/marketPrices';
import { plantingAdvice } from '../../utils/plantingAdvice';
import {
  adviceHints,
  adviceSpeech,
  adviceSubtitle,
  bulletinPricesForAdvice,
  canStartSeasonFor,
  monthOfDay,
  resilientVarietiesForAdvice,
  varietyToggleLabel,
  pastSeasonsForAdvice,
  seasonsNeedingTotals,
  soilClassFromSoilGrids,
  type SeasonForAdvice,
} from './plantingAdviceView';

const season = (over: Partial<SeasonForAdvice> & { id: string }): SeasonForAdvice => ({
  crop: 'potato',
  updatedAt: '2026-11-01T00:00:00Z',
  ...over,
});

describe('monthOfDay', () => {
  it('reads the month of a day', () => {
    expect(monthOfDay('2026-12-02')).toBe(12);
    expect(monthOfDay('2026-01-31')).toBe(1);
  });
  it('gives 0 for anything else', () => {
    expect(monthOfDay('')).toBe(0);
    expect(monthOfDay('12/02/2026')).toBe(0);
    expect(monthOfDay('2026-13-02')).toBe(0);
  });
});

describe('seasonsNeedingTotals', () => {
  it('takes the newest harvested seasons only', () => {
    const list = [
      season({ id: 'a', stage: 'growing' }),
      season({ id: 'b', stage: 'harvested' }),
      season({ id: 'c', harvestDate: '2026-03-01' }),
      season({ id: 'd', stage: 'harvested' }),
    ];
    expect(seasonsNeedingTotals(list, 2).map((s) => s.id)).toEqual(['b', 'c']);
    expect(seasonsNeedingTotals(list).map((s) => s.id)).toEqual(['b', 'c', 'd']);
    expect(seasonsNeedingTotals([], 3)).toEqual([]);
  });
});

describe('pastSeasonsForAdvice', () => {
  it('carries the net and the dates, and leaves out what is not there', () => {
    const out = pastSeasonsForAdvice(
      [
        season({ id: 'a', crop: 'potato', harvestDate: '2026-03-01', sowingDate: '2025-11-20' }),
        season({ id: 'b', crop: 'onion', stage: 'growing', sowingDate: '2026-11-25' }),
        season({ id: 'c', crop: 'maize' }),
      ],
      { a: 12000, b: undefined, c: null }
    );
    expect(out[0]).toEqual({ crop: 'potato', net: 12000, harvestDate: '2026-03-01', sowingDate: '2025-11-20' });
    expect(out[1]).toEqual({ crop: 'onion', sowingDate: '2026-11-25' });
    expect(out[2]).toEqual({ crop: 'maize' });
  });

  it('dates a harvested season with no harvest day by when it was last changed', () => {
    const out = pastSeasonsForAdvice([season({ id: 'a', stage: 'harvested', updatedAt: '2026-04-09T10:00:00Z' })], {});
    expect(out[0].harvestDate).toBe('2026-04-09');
  });

  it('keeps a loss and drops junk seasons', () => {
    const out = pastSeasonsForAdvice([season({ id: 'a' }), null as any, { id: 'x', crop: '', updatedAt: '' }], { a: -500 });
    expect(out).toEqual([{ crop: 'potato', net: -500 }]);
  });
});

const bulletin = (over: Partial<OfficialBulletin> = {}): OfficialBulletin => ({
  source: 'DAM',
  sourceUrl: 'https://example.invalid',
  fetchedAt: '2026-12-01T05:00:00Z',
  stale: false,
  itemCount: 3,
  prices: [
    { id: 'faridpur_onion', label: 'Onion', name: 'পেঁয়াজ', low: 55, high: 70, retail: null, changePct: null, direction: 'flat' },
    { id: 'pabna_chili', label: 'Green chilli', name: 'কাঁচা মরিচ', low: 90, high: 120, retail: null, changePct: null, direction: 'flat' },
    { id: 'dinajpur_rice', label: 'Rice', name: 'চাল', low: 50, high: 60, retail: null, changePct: null, direction: 'flat' },
  ],
  ...over,
});

describe('bulletinPricesForAdvice', () => {
  it('takes only crops with a source, and never rice for paddy', () => {
    const prices = bulletinPricesForAdvice(bulletin());
    expect(prices.map((p) => p.crop).sort()).toEqual(['onion']);
    expect(prices.find((p) => p.crop === 'onion')).toEqual({ crop: 'onion', low: 55, high: 70 });
  });
  it('gives nothing without a bulletin', () => {
    expect(bulletinPricesForAdvice(null)).toEqual([]);
    expect(bulletinPricesForAdvice(bulletin({ prices: [] }))).toEqual([]);
  });
});

const layer = (name: string, mean: number | null) => ({
  name,
  unit_measure: { d_factor: 10, mapped_units: 'g/kg', target_units: '%' },
  depths: [{ label: '5-15cm', values: { mean } }],
});

describe('soilClassFromSoilGrids', () => {
  it('reads clay, sand and silt as percent', () => {
    // 45% clay, 20% sand, 35% silt.
    const clay = { properties: { layers: [layer('clay', 450), layer('sand', 200), layer('silt', 350)] } };
    expect(soilClassFromSoilGrids(clay)).toBe('clay');
    const loam = { properties: { layers: [layer('clay', 200), layer('sand', 400), layer('silt', 400)] } };
    expect(soilClassFromSoilGrids(loam)).toBe('loam');
  });
  it('gives null for a missing layer, a missing value or junk', () => {
    expect(soilClassFromSoilGrids({ properties: { layers: [layer('clay', 200), layer('sand', 400)] } })).toBeNull();
    expect(soilClassFromSoilGrids({ properties: { layers: [layer('clay', null), layer('sand', 400), layer('silt', 400)] } })).toBeNull();
    expect(soilClassFromSoilGrids({})).toBeNull();
    expect(soilClassFromSoilGrids(null)).toBeNull();
    expect(soilClassFromSoilGrids('x')).toBeNull();
  });
});

describe('adviceHints', () => {
  it('asks for the area first, then the soil', () => {
    const hints = adviceHints({ district: false, soil: false });
    expect(hints.map((h) => h.id)).toEqual(['area', 'soil']);
    expect(hints[0].action.bn).toBe('এলাকা ঠিক করুন');
  });
  it('asks for nothing that is known', () => {
    expect(adviceHints({ district: true, soil: false }).map((h) => h.id)).toEqual(['soil']);
    expect(adviceHints({ district: true, soil: true })).toEqual([]);
  });
});

describe('adviceSubtitle', () => {
  it('names the month and the district', () => {
    expect(adviceSubtitle(12, 'ঢাকা', 'bn')).toBe('ডিসেম্বর মাস · ঢাকা জেলা');
    expect(adviceSubtitle(12, 'Dhaka', 'en')).toBe('December · Dhaka district');
  });
  it('leaves the district out when it is not known', () => {
    expect(adviceSubtitle(12, null, 'bn')).toBe('ডিসেম্বর মাস');
    expect(adviceSubtitle(12, null, 'en')).toBe('December');
  });
});

describe('adviceSpeech', () => {
  it('reads each crop and its reasons, numbered in Bangla', () => {
    const items = plantingAdvice({ month: 11 });
    const text = adviceSpeech(items, 11, 'bn');
    expect(text).toContain('নভেম্বর মাসে');
    expect(text).toContain('১.');
    expect(text).toContain(items[0].name.bn);
    expect(text).not.toMatch(/[0-9]/);
  });
  it('says so plainly when there is nothing', () => {
    expect(adviceSpeech([], 5, 'bn')).toContain('কোনো ফসল');
    expect(adviceSpeech([], 5, 'en')).toContain('No crop');
  });
});

describe('canStartSeasonFor', () => {
  it('is true only for crops the profit calculator has figures for', () => {
    expect(canStartSeasonFor('potato')).toBe(true);
    expect(canStartSeasonFor('paddy_boro')).toBe(true);
    expect(canStartSeasonFor('mustard')).toBe(false);
    expect(canStartSeasonFor('jute')).toBe(false);
  });
});

describe('resilientVarietiesForAdvice', () => {
  it('lists salt-tolerant Boro rice on the coast and no note', () => {
    const { list, note } = resilientVarietiesForAdvice('paddy_boro', { risks: ['salinity', 'flood'], level: 'upazila', kind: 'coastal-saline' }, 12);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((s) => s.stress === 'salinity')).toBe(true);
    expect(note).toBeNull();
  });
  it('gives the haor caution for Boro and nothing for other crops', () => {
    const haor = { risks: ['flood' as const], level: 'upazila' as const, kind: 'haor' as const };
    expect(resilientVarietiesForAdvice('paddy_boro', haor, 12)).toEqual({ list: [], note: expect.any(Object) });
    expect(resilientVarietiesForAdvice('potato', haor, 12)).toEqual({ list: [], note: null });
  });
});

describe('varietyToggleLabel', () => {
  it('counts in Bangla digits', () => {
    expect(varietyToggleLabel(3, 'bn')).toBe('সহনশীল জাত (৩টি)');
    expect(varietyToggleLabel(2, 'en')).toBe('Resilient varieties (2)');
  });
});
