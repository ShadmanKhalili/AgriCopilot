import { describe, expect, it } from 'vitest';
import { adsEnabled } from './ads';

describe('adsEnabled', () => {
  it('is on for the live site unless switched off, and never in dev', () => {
    expect(adsEnabled({ PROD: true })).toBe(true);
    expect(adsEnabled({ PROD: true, VITE_ENABLE_ADS: 'true' })).toBe(true);
    expect(adsEnabled({ PROD: true, VITE_ENABLE_ADS: 'False' })).toBe(false);
    expect(adsEnabled({ PROD: false, VITE_ENABLE_ADS: 'true' })).toBe(false);
  });
});
