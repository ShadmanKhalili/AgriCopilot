import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectFieldSpot, fieldSpotFailureMessage } from './geolocation';
import { geoData, isDistrictPoint } from './geoData';

const phoneAt = (latitude: number, longitude: number, accuracy: number) => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', {
    geolocation: { getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude, longitude, accuracy } }) },
  });
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('detectFieldSpot', () => {
  it('gives the spot when GPS is close enough', async () => {
    phoneAt(24.8466, 89.3773, 12);
    await expect(detectFieldSpot()).resolves.toEqual({ latitude: 24.8466, longitude: 89.3773 });
  });

  it('refuses a fix that could be another field', async () => {
    phoneAt(24.8466, 89.3773, 1500);
    const error = await detectFieldSpot().catch((e) => e);
    expect(error.tooRough).toBe(true);
    expect(fieldSpotFailureMessage(error, 'bn')).toContain('খোলা আকাশ');
  });

  it('refuses a fix with no known accuracy, or outside Bangladesh', async () => {
    phoneAt(24.8466, 89.3773, NaN);
    expect((await detectFieldSpot().catch((e) => e)).tooRough).toBe(true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    phoneAt(51.5, -0.12, 10);
    expect((await detectFieldSpot().catch((e) => e)).outsideBangladesh).toBe(true);
  });

  it('never tells the farmer to choose a district instead', () => {
    for (const error of [{ code: 1 }, { code: 2 }, { code: 3 }, { tooRough: true }, { outsideBangladesh: true }]) {
      expect(fieldSpotFailureMessage(error, 'bn')).not.toContain('জেলা');
      expect(fieldSpotFailureMessage(error, 'en')).not.toMatch(/district/i);
    }
  });
});

describe('isDistrictPoint', () => {
  it('knows every district and upazila point, also after rounding', () => {
    for (const d of geoData) {
      for (const p of [d, ...d.upazilas]) {
        expect(isDistrictPoint({ latitude: p.lat, longitude: p.lng })).toBe(true);
        expect(isDistrictPoint({ latitude: Number(p.lat.toFixed(3)), longitude: Number(p.lng.toFixed(3)) })).toBe(true);
      }
    }
  });

  it('lets a real farm position through', () => {
    const d = geoData[0];
    expect(isDistrictPoint({ latitude: d.lat + 0.003, longitude: d.lng })).toBe(false);
  });
});
