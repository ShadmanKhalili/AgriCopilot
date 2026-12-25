import { afterEach, describe, expect, it } from 'vitest';
import { bulletinPromptContext, fetchOfficialBulletin, isBulletinFromToday, type OfficialBulletin } from './marketPrices';
import { priceSource } from '../../netlify/functions/_shared/price-source';

describe('isBulletinFromToday', () => {
  const now = new Date('2026-11-28T06:00:00Z');

  it("is true only when the bulletin's own date is today in Dhaka", () => {
    expect(isBulletinFromToday({ stale: false, bulletinDate: '2026-11-28' }, now)).toBe(true);
    expect(isBulletinFromToday({ stale: false, bulletinDate: '2026-11-27' }, now)).toBe(false);
  });

  it('is false when the bulletin prints no date, however fresh the fetch', () => {
    expect(isBulletinFromToday({ stale: false, bulletinDate: null }, now)).toBe(false);
    expect(isBulletinFromToday({ stale: false }, now)).toBe(false);
  });

  it('is false for a stale copy', () => {
    expect(isBulletinFromToday({ stale: true, bulletinDate: '2026-11-28' }, now)).toBe(false);
  });

  it('uses the Dhaka day, not the UTC day', () => {
    expect(isBulletinFromToday({ stale: false, bulletinDate: '2026-11-28' }, new Date('2026-11-27T19:00:00Z'))).toBe(true);
  });
});

describe('without a current government list', () => {
  afterEach(() => {
    priceSource.paused = false;
  });

  it('fetches nothing while the source is switched off', async () => {
    priceSource.paused = true;
    await expect(fetchOfficialBulletin()).resolves.toBeNull();
  });

  it('tells the AI to give no price at all', () => {
    const text = bulletinPromptContext(null, 'Onion');
    expect(text).toContain('Do not state, estimate or remember any price');
    expect(text).not.toMatch(/labelled estimate/i);
  });
});

describe('with a government list, the AI is told', () => {
  const bulletin: OfficialBulletin = {
    source: 'DAM',
    sourceUrl: 'https://example.invalid/sheet.pdf',
    fetchedAt: '2026-12-24T12:00:00Z',
    bulletinDate: '2026-12-24',
    stale: false,
    itemCount: 1,
    prices: [
      { id: 'munshiganj_potato', label: 'New potato', name: 'নতুন আলু', low: 20, high: 30, retail: { low: 30, high: 50 }, changePct: 18, direction: 'down' },
    ],
  };

  it('the wholesale price, its day, and that it knows no other price', () => {
    const text = bulletinPromptContext(bulletin, 'আলু');
    expect(text).toContain('sheet dated 2026-12-24');
    expect(text).toContain('wholesale 20 - 30 BDT/kg; in shops 30 - 50; down 18% on a week earlier');
    expect(text).toContain('It is listed above.');
    expect(text).toContain('Do not state, estimate or remember any other price');
  });

  it('to give no price for a crop that is not on the list', () => {
    expect(bulletinPromptContext(bulletin, 'Chilli')).toContain('It is NOT listed above, so give no price for it.');
  });
});
