import { describe, expect, it } from 'vitest';
import { bulletinPromptContext, fetchOfficialBulletin, isBulletinFromToday } from './marketPrices';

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
  it('fetches nothing while the source is switched off', async () => {
    await expect(fetchOfficialBulletin()).resolves.toBeNull();
  });

  it('tells the AI to give no price at all', () => {
    const text = bulletinPromptContext(null, 'Onion');
    expect(text).toContain('Do not state, estimate or remember any price');
    expect(text).not.toMatch(/labelled estimate/i);
  });
});
