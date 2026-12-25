import { describe, it, expect } from 'vitest';
import { cropKeyForProduce, offerPriceLine } from './gradePrice';
import type { OfficialBulletin } from '../services/marketPrices';

describe('cropKeyForProduce', () => {
  it('maps the crops with a government price', () => {
    expect(cropKeyForProduce('onion')).toBe('onion');
    expect(cropKeyForProduce('potato')).toBe('potato');
  });
  it('returns null for products the bulletin does not carry', () => {
    for (const k of ['chili', 'greenChili', 'tomato', 'brinjal', 'dryFish', 'shrimp', 'salt', 'betelNut', 'mango', 'banana', 'coconut']) {
      expect(cropKeyForProduce(k)).toBeNull();
    }
    expect(cropKeyForProduce('')).toBeNull();
    expect(cropKeyForProduce(undefined)).toBeNull();
  });
});

describe('offerPriceLine', () => {
  const bulletin = (over: Partial<OfficialBulletin> = {}): OfficialBulletin => ({
    source: 'DAM', sourceUrl: '', fetchedAt: '2026-12-22T04:00:00Z', stale: false, bulletinDate: null, itemCount: 1,
    prices: [{ id: 'faridpur_onion', label: 'New onion', name: 'নতুন পেঁয়াজ', low: 80, high: 100, retail: null, changePct: null, direction: 'flat' }],
    ...over,
  });
  it('gives the government range and says the list date is not known', () => {
    const bn = offerPriceLine(bulletin(), 'onion', 'bn');
    expect(bn).toContain('ঢাকার পাইকারি বাজারে ৳৮০–১০০/কেজি');
    expect(bn).toContain('তালিকার তারিখ জানা নেই');
    expect(offerPriceLine(bulletin({ bulletinDate: '2026-12-21' }), 'onion', 'en')).toContain('list dated 21 Dec');
  });
  it('gives no figure without a fresh government price', () => {
    for (const [b, k] of [[bulletin(), null], [null, 'onion'], [bulletin({ stale: true }), 'onion']] as const) {
      expect(offerPriceLine(b, k, 'en')).toBe('to be agreed');
    }
  });
});
