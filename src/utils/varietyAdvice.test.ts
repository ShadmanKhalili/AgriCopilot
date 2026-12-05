import { describe, expect, it } from 'vitest';
import { RESILIENT_VARIETIES } from '../data/resilientVarieties';
import { UPAZILA_RISKS } from '../data/upazilaRisks';
import { geoData } from './geoData';
import { areaRiskProfile, areaRisks, getDistrictClimateRisks } from './climateZones';
import {
  haorBoroNote,
  sowingPromptVarietyLine,
  riceSeasonForMonth,
  varietiesFor,
  varietyNamesLine,
  varietySeasonFor,
} from './varietyAdvice';

describe('the variety table', () => {
  it('has unique ids, a source and at least one stress on every row', () => {
    const ids = new Set<string>();
    for (const v of RESILIENT_VARIETIES) {
      expect(ids.has(v.id), v.id).toBe(false);
      ids.add(v.id);
      expect(['BRRI', 'BINA', 'BARI', 'BJRI']).toContain(v.source);
      expect(v.stresses.length).toBeGreaterThan(0);
      expect(v.name.bn && v.name.en).toBeTruthy();
    }
  });

  it('does not list the popular but non-tolerant BRRI dhan28 / dhan29', () => {
    const names = RESILIENT_VARIETIES.map((v) => v.name.en);
    expect(names).not.toContain('BRRI dhan28');
    expect(names).not.toContain('BRRI dhan29');
  });

  it('writes Bangla names with Bangla digits', () => {
    for (const v of RESILIENT_VARIETIES) expect(v.name.bn).not.toMatch(/[0-9]/);
  });
});

describe('upazila overrides', () => {
  it('only name upazilas that exist in the place picker', () => {
    for (const row of UPAZILA_RISKS) {
      const district = geoData.find((d) => d.name === row.district);
      expect(district, row.district).toBeTruthy();
      expect(district!.upazilas.some((u) => u.name === row.upazila), `${row.district}/${row.upazila}`).toBe(true);
    }
  });

  it('uses the override for a known upazila, spelling variants included', () => {
    expect(areaRiskProfile('Satkhira', 'Shyamnagar')).toEqual({ risks: ['salinity', 'flood'], level: 'upazila', kind: 'coastal-saline' });
    expect(areaRiskProfile('Khulna', 'Dacope').level).toBe('upazila');
    expect(areaRiskProfile('Khulna', 'Paikgachha').level).toBe('upazila');
    expect(areaRiskProfile('Sunamganj', 'Tahirpur')).toEqual({ risks: ['flood'], level: 'upazila', kind: 'haor' });
  });

  it('falls back to the district, and to nothing', () => {
    expect(areaRisks('Rajshahi', 'Godagari')).toEqual(getDistrictClimateRisks('Rajshahi'));
    expect(areaRiskProfile('Rajshahi', null).level).toBe('district');
    expect(areaRiskProfile('Dhaka', 'Savar')).toEqual({ risks: [], level: 'none' });
    expect(areaRiskProfile(null, null).level).toBe('none');
  });

  it('does not match an upazila name under the wrong district', () => {
    expect(areaRiskProfile('Dhaka', 'Shyamnagar').level).toBe('none');
  });
});

describe('seasons', () => {
  it('maps months to rice seasons', () => {
    expect(riceSeasonForMonth(7)).toBe('aman');
    expect(riceSeasonForMonth(12)).toBe('boro');
    expect(riceSeasonForMonth(1)).toBe('boro');
    expect(riceSeasonForMonth(4)).toBe('aus');
    expect(riceSeasonForMonth(0)).toBeNull();
    expect(riceSeasonForMonth(undefined)).toBeNull();
  });

  it('lets a season crop key win over the month', () => {
    expect(varietySeasonFor('paddy_aman', 12)).toBe('aman');
    expect(varietySeasonFor('paddy', 12)).toBe('boro');
    expect(varietySeasonFor('paddy', null)).toBeNull();
  });
});

describe('varietiesFor', () => {
  it('gives Boro salt-tolerant rice for a coastal farmer in December', () => {
    const list = varietiesFor({ crop: 'paddy', risks: ['salinity', 'flood'], month: 12 });
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(3);
    for (const s of list) {
      expect(s.stress).toBe('salinity');
      expect(s.variety.season).toBe('boro');
      expect(s.reason.bn).toContain('বোরো');
    }
  });

  it('gives each risk a turn in Aman on the coast', () => {
    const list = varietiesFor({ crop: 'paddy_aman', risks: ['salinity', 'flood'] });
    expect(list).toHaveLength(3);
    expect(list[0].stress).toBe('salinity');
    expect(list[1].stress).toBe('flood');
    expect(list.every((s) => s.variety.season === 'aman')).toBe(true);
  });

  it('suggests drought-tolerant Aman for the Barind', () => {
    const list = varietiesFor({ crop: 'paddy_aman', risks: getDistrictClimateRisks('Rajshahi') });
    expect(list[0].stress).toBe('drought');
    expect(list[0].variety.name.en).toMatch(/^BRRI dhan(56|57|66|71)$/);
  });

  it('suggests nothing for a Boro flood risk (no tolerant Boro variety in the table)', () => {
    expect(varietiesFor({ crop: 'paddy_boro', risks: ['flood'] })).toEqual([]);
  });

  it('suggests nothing for crops with no rows, no risks or an Aus month', () => {
    expect(varietiesFor({ crop: 'potato', risks: ['salinity'] })).toEqual([]);
    expect(varietiesFor({ crop: 'paddy', risks: [] })).toEqual([]);
    expect(varietiesFor({ crop: 'paddy', risks: ['salinity'], month: 4 })).toEqual([]);
  });

  it('respects max and lists a variety once', () => {
    const list = varietiesFor({ crop: 'paddy', risks: ['salinity', 'salinity'], max: 10 });
    expect(new Set(list.map((s) => s.variety.id)).size).toBe(list.length);
    expect(varietiesFor({ crop: 'paddy', risks: ['salinity'], max: 1 })).toHaveLength(1);
  });

  it('writes a names line with the source', () => {
    const list = varietiesFor({ crop: 'paddy_aman', risks: ['drought'], max: 1 });
    expect(varietyNamesLine(list, 'bn')).toBe('ব্রি ধান৫৬ (ব্রি)');
    expect(varietyNamesLine(list, 'en')).toBe('BRRI dhan56 (BRRI)');
  });
});

describe('haorBoroNote', () => {
  it('only speaks for haor in Boro', () => {
    expect(haorBoroNote('haor', 'boro')).not.toBeNull();
    expect(haorBoroNote('haor', 'aman')).toBeNull();
    expect(haorBoroNote('coastal-saline', 'boro')).toBeNull();
    expect(haorBoroNote(undefined, 'boro')).toBeNull();
  });
});

describe('sowingPromptVarietyLine', () => {
  it('names the varieties with their source', () => {
    expect(sowingPromptVarietyLine({ crop: 'paddy', risks: ['salinity'], month: 12 }, 'bn')).toContain(
      'আপনার এলাকার জন্য সহনশীল জাত: ব্রি ধান৪৭ (ব্রি)'
    );
  });
  it('is null when nothing fits', () => {
    expect(sowingPromptVarietyLine({ crop: 'potato', risks: ['cold'], month: 12 }, 'bn')).toBeNull();
  });
});
