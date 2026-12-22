import { describe, it, expect } from 'vitest';
import { cropKeyForProduce, offerPriceLine } from './gradePrice';
import type { OfficialBulletin } from '../services/marketPrices';

describe('cropKeyForProduce', () => {
  it('maps chili to the bulletin crop', () => {
    expect(cropKeyForProduce('chili')).toBe('chili');
  });
  it('returns null for products the bulletin does not carry', () => {
    for (const k of ['tomato', 'brinjal', 'dryFish', 'shrimp', 'salt', 'betelNut', 'mango', 'banana', 'coconut']) {
      expect(cropKeyForProduce(k)).toBeNull();
    }
    expect(cropKeyForProduce('')).toBeNull();
    expect(cropKeyForProduce(undefined)).toBeNull();
  });
});

describe('offerPriceLine', () => {
  const bulletin = (over: Partial<OfficialBulletin> = {}): OfficialBulletin => ({
    source: 'DAM', sourceUrl: '', fetchedAt: '2026-12-22T04:00:00Z', stale: false, bulletinDate: null, itemCount: 1, missing: [],
    prices: [{ id: 'pabna_chili', label: 'Green Chilli', name: 'কাঁচা মরিচ', low: 80, high: 100, changePct: null, direction: 'flat' }],
    ...over,
  });
  it('gives the government range and says the list date is not known', () => {
    const bn = offerPriceLine(bulletin(), 'chili', 'bn');
    expect(bn).toContain('৳৮০–১০০/কেজি');
    expect(bn).toContain('তালিকার তারিখ জানা নেই');
    expect(offerPriceLine(bulletin({ bulletinDate: '2026-12-21' }), 'chili', 'en')).toContain('list dated 21 Dec');
  });
  it('gives no figure without a fresh government price', () => {
    for (const [b, k] of [[bulletin(), null], [null, 'chili'], [bulletin({ stale: true }), 'chili']] as const) {
      expect(offerPriceLine(b, k, 'en')).toBe('to be agreed');
    }
  });
});
