import { describe, expect, it } from 'vitest';
import {
  cleanLandDecimals,
  editedLandDecimals,
  hasLandAnswers,
  landDisplay,
  landFactsFromPlots,
  parseLandAnswers,
  resolveLandFacts,
  toLandDecimals,
} from './landFacts';
import { matchSchemes } from './schemeMatch';

const plot = (landSize: number, landUnit: 'decimal' | 'bigha' | 'acre' | 'katha', tenure: 'own' | 'lease' | 'sharecrop') => ({
  landSize,
  landUnit,
  tenure,
});

describe('landFactsFromPlots', () => {
  it('is unknown with no plots', () => {
    expect(landFactsFromPlots([])).toEqual({ landDecimals: null, tenure: null });
  });

  it('adds up the plots in decimals', () => {
    expect(landFactsFromPlots([plot(1, 'bigha', 'own'), plot(10, 'decimal', 'own')]).landDecimals).toBe(43);
    expect(landFactsFromPlots([plot(2, 'katha', 'own')]).landDecimals).toBe(3.3);
    expect(landFactsFromPlots([plot(1, 'acre', 'lease')]).landDecimals).toBe(100);
  });

  it('owner when every plot is their own', () => {
    expect(landFactsFromPlots([plot(1, 'bigha', 'own'), plot(5, 'decimal', 'own')]).tenure).toBe('owner');
  });

  it('tenant when every plot is leased or sharecropped', () => {
    expect(landFactsFromPlots([plot(1, 'bigha', 'lease'), plot(5, 'decimal', 'sharecrop')]).tenure).toBe('tenant');
  });

  it('null tenure when mixed', () => {
    expect(landFactsFromPlots([plot(1, 'bigha', 'own'), plot(1, 'bigha', 'sharecrop')])).toEqual({
      landDecimals: 66,
      tenure: null,
    });
  });

  it('ignores plots that are not believable', () => {
    expect(landFactsFromPlots([plot(0, 'bigha', 'own'), plot(Number.NaN, 'bigha', 'lease')])).toEqual({
      landDecimals: null,
      tenure: null,
    });
  });
});

describe('resolveLandFacts', () => {
  const answers = { landDecimals: 20, landTenure: 'tenant' as const };

  it('plots win over the quick answers, even when the plots leave tenure unknown', () => {
    expect(resolveLandFacts([plot(1, 'bigha', 'own')], answers)).toEqual({ landDecimals: 33, tenure: 'owner', source: 'plots' });
    expect(resolveLandFacts([plot(1, 'bigha', 'own'), plot(1, 'bigha', 'lease')], answers)).toEqual({
      landDecimals: 66,
      tenure: null,
      source: 'plots',
    });
  });

  it('uses the quick answers when there are no plots', () => {
    expect(resolveLandFacts([], answers)).toEqual({ landDecimals: 20, tenure: 'tenant', source: 'answers' });
    expect(resolveLandFacts([], { landDecimals: null, landTenure: 'owner' })).toEqual({
      landDecimals: null,
      tenure: 'owner',
      source: 'answers',
    });
  });

  it('is unknown with neither', () => {
    expect(resolveLandFacts([], null)).toEqual({ landDecimals: null, tenure: null, source: null });
    expect(resolveLandFacts([], { landDecimals: -1, landTenure: null })).toEqual({ landDecimals: null, tenure: null, source: null });
  });

  it('feeds matchSchemes: a tenant-only scheme is strong for a tenant and left out for an owner', () => {
    const schemes = [{ id: 'barga', eligibilityTags: { tenure: ['tenant'] as const, maxLandDecimals: 250 } }];
    const tenant = resolveLandFacts([], answers);
    expect(matchSchemes(schemes as never[], { landDecimals: tenant.landDecimals, tenure: tenant.tenure })[0]?.level).toBe('strong');
    const owner = resolveLandFacts([plot(1, 'bigha', 'own')], answers);
    expect(matchSchemes(schemes as never[], { landDecimals: owner.landDecimals, tenure: owner.tenure })).toEqual([]);
  });
});

describe('answer checks', () => {
  it('cleanLandDecimals keeps 0 < x <= 100000, rounded to 2 places', () => {
    expect(cleanLandDecimals(33.333)).toBe(33.33);
    expect(cleanLandDecimals(0)).toBeNull();
    expect(cleanLandDecimals(0.001)).toBeNull();
    expect(cleanLandDecimals(100_000)).toBe(100_000);
    expect(cleanLandDecimals(100_001)).toBeNull();
    expect(cleanLandDecimals('5')).toBeNull();
    expect(cleanLandDecimals(Infinity)).toBeNull();
  });

  it('toLandDecimals converts each unit', () => {
    expect(toLandDecimals(2, 'bigha')).toBe(66);
    expect(toLandDecimals(1.5, 'acre')).toBe(150);
    expect(toLandDecimals(10, 'katha')).toBe(16.5);
    expect(toLandDecimals(0, 'bigha')).toBeNull();
    expect(toLandDecimals(5000, 'acre')).toBeNull();
  });

  it('parseLandAnswers survives anything', () => {
    expect(parseLandAnswers(null)).toEqual({ landDecimals: null, landTenure: null });
    expect(parseLandAnswers([1])).toEqual({ landDecimals: null, landTenure: null });
    expect(parseLandAnswers({ landDecimals: 40, landTenure: 'owner', x: 1 })).toEqual({ landDecimals: 40, landTenure: 'owner' });
    expect(parseLandAnswers({ landDecimals: '40', landTenure: 'own' })).toEqual({ landDecimals: null, landTenure: null });
  });

  it('hasLandAnswers', () => {
    expect(hasLandAnswers(null)).toBe(false);
    expect(hasLandAnswers({ landDecimals: null, landTenure: null })).toBe(false);
    expect(hasLandAnswers({ landDecimals: null, landTenure: 'tenant' })).toBe(true);
  });

  it('landDisplay shows bigha from one bigha up, else decimals', () => {
    expect(landDisplay(66)).toEqual({ size: 2, unit: 'bigha' });
    expect(landDisplay(50)).toEqual({ size: 1.5, unit: 'bigha' });
    expect(landDisplay(20)).toEqual({ size: 20, unit: 'decimal' });
  });
});

describe('editedLandDecimals', () => {
  it('keeps the saved size when the farmer saves it unchanged (no 50 -> 49.5 drift)', () => {
    expect(editedLandDecimals(1.5, 'bigha', 50)).toBe(50);
    expect(editedLandDecimals(20, 'decimal', 20.04)).toBe(20.04);
  });
  it('converts a changed size or unit', () => {
    expect(editedLandDecimals(2, 'bigha', 50)).toBe(66);
    expect(editedLandDecimals(1.5, 'acre', 50)).toBe(150);
    expect(editedLandDecimals(3, 'bigha', null)).toBe(99);
    expect(editedLandDecimals(0, 'bigha', 50)).toBeNull();
  });
});
