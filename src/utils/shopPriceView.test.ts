import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shopPriceWords } from './shopPriceView';
import { bulletinPromptContext } from '../services/marketPrices';
import { fetchShopPrices, readableShopPrices } from '../services/shopPrices';
import { dhakaDateString } from './farmTaskDates';
import type { PickedShopPrice, ShopDivisions } from '../../netlify/functions/_shared/shop-crops';

const picked = (over: Partial<PickedShopPrice> = {}): PickedShopPrice => ({ division: 'khulna', own: 'khulna', date: '2026-12-24', url: 'u', low: 80, high: 90, ...over });

describe('shopPriceWords', () => {
  it('always says it is a shop price and that the farmer gets less', () => {
    const bn = shopPriceWords(picked(), 'tomato', 'bn');
    expect(bn).toMatchObject({ name: 'টমেটো', range: '৳৮০–৯০', where: 'খুলনা শহরের দোকানে, খুচরা', elsewhere: '' });
    expect(bn.shops).toBe('খুলনার দোকানে');
    expect(bn.day).toMatch(/^২৪/);
    expect(bn.explain).toContain('কৃষক এর চেয়ে কম দাম পান');
    expect(shopPriceWords(picked(), 'chili', 'en').explain).toContain('Farmers get less');
    expect(shopPriceWords(picked({ division: 'sylhet', own: 'sylhet' }), 'chili', 'bn').shops).toBe('সিলেটের দোকানে');
  });

  it('says why another city is shown', () => {
    expect(shopPriceWords(picked({ division: 'dhaka', own: 'rajshahi' }), 'tomato', 'bn').elsewhere).toContain('রাজশাহী বিভাগের তালিকায়');
    expect(shopPriceWords(picked({ division: 'dhaka', own: null }), 'tomato', 'en').elsewhere).toContain('Your area is not set');
  });
});

const today = dhakaDateString();
const DIVS: ShopDivisions = { khulna: { date: today, url: 'u', prices: { tomato: { low: 80, high: 90 } } } };

describe('the AI market note', () => {
  it('gets the shop prices, marked as such, and no other', () => {
    const text = bulletinPromptContext(null, 'Tomato', DIVS);
    expect(text).toContain('SHOP (retail)');
    expect(text).toContain(`Khulna city, ${today}: 80 - 90 BDT/kg`);
    expect(text).toContain('farmers get less');
    expect(text).toContain('Do not state, estimate or remember any other price');
  });
  it('is told there is no price when the crop has none', () => {
    expect(bulletinPromptContext(null, 'chili', DIVS)).toContain('none');
  });
});

describe('fetchShopPrices', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('drops old days and broken numbers', () => {
    expect(readableShopPrices(DIVS)).toEqual(DIVS);
    expect(readableShopPrices({ khulna: { ...DIVS.khulna, date: '2026-01-01' } })).toBeNull();
    expect(readableShopPrices({ khulna: { date: today, url: 'u', prices: { tomato: { low: 90, high: 80 } } } })).toBeNull();
    expect(readableShopPrices(null)).toBeNull();
  });

  it('keeps no price when the server has none and nothing is saved', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await fetchShopPrices()).toBeNull();
  });
});
