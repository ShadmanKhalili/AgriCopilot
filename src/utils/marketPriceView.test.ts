import { describe, expect, it } from 'vitest';
import type { BulletinPrice, OfficialBulletin } from '../services/marketPrices';
import {
  bulletinDateLabel,
  cropPriceFromBulletin,
  perKgToPerMon, bulletinWhenLabel } from './marketPriceView';

const price = (id: string, low: number, high: number): BulletinPrice => ({
  id,
  label: id,
  name: id,
  low,
  high,
  retail: null,
  changePct: null,
  direction: 'flat',
});

const bulletin = (overrides: Partial<OfficialBulletin> = {}): OfficialBulletin => ({
  source: 'DAM',
  sourceUrl: 'https://example.invalid/dam',
  fetchedAt: '2026-11-13T04:00:00Z',
  stale: false,
  itemCount: 2,
  prices: [price('faridpur_onion', 40, 50), price('onion_old', 30, 45)],
  ...overrides,
});

describe('cropPriceFromBulletin', () => {
  it('is unavailable when there is no bulletin', () => {
    expect(cropPriceFromBulletin(null, 'onion')).toEqual({ kind: 'unavailable' });
  });

  it('is not_listed for tomato', () => {
    expect(cropPriceFromBulletin(bulletin(), 'tomato')).toEqual({ kind: 'not_listed' });
  });

  it('is official for onion when the bulletin has the onion price', () => {
    const state = cropPriceFromBulletin(bulletin(), 'onion');
    expect(state).toEqual({
      kind: 'official',
      price: price('faridpur_onion', 40, 50),
      oldStock: price('onion_old', 30, 45),
      fetchedAt: '2026-11-13T04:00:00Z',
      stale: false,
      bulletinDate: null,
    });
  });

  it('has no price of its own for a crop without a source, not even rice for paddy', () => {
    for (const crop of ['paddy', 'chili', null, undefined]) expect(cropPriceFromBulletin(bulletin(), crop)).toEqual({ kind: 'not_listed' });
    // True whether or not a list could be loaded.
    expect(cropPriceFromBulletin(null, 'tomato')).toEqual({ kind: 'not_listed' });
  });

  it('is not_read for onion when that day has no proven onion price', () => {
    expect(cropPriceFromBulletin(bulletin({ prices: [price('munshiganj_potato', 20, 30)] }), 'onion')).toEqual({ kind: 'not_read' });
  });

  it('does not repeat the old stock when it is the only line', () => {
    const only = { ...price('faridpur_onion', 30, 45), name: 'পুরোনো পেঁয়াজ' };
    const state = cropPriceFromBulletin(bulletin({ prices: [only, { ...only, id: 'onion_old' }] }), 'onion');
    expect(state).toMatchObject({ kind: 'official', oldStock: null });
  });

  it('passes the stale flag and fetchedAt through', () => {
    const stale = bulletin({ stale: true, fetchedAt: '2026-11-10T04:00:00Z' });
    const state = cropPriceFromBulletin(stale, 'onion');
    expect(state.kind).toBe('official');
    if (state.kind === 'official') {
      expect(state.stale).toBe(true);
      expect(state.fetchedAt).toBe('2026-11-10T04:00:00Z');
    }
  });
});

describe('perKgToPerMon', () => {
  it('converts 50 taka per kg to 2000 per mon (40 kg)', () => {
    expect(perKgToPerMon(50)).toBe(2000);
  });
});

describe('bulletinDateLabel', () => {
  it('returns an empty string for an invalid date', () => {
    expect(bulletinDateLabel('not a date', 'en')).toBe('');
    expect(bulletinDateLabel('', 'bn')).toBe('');
  });

  it('gives the Dhaka calendar day in English', () => {
    // 20:30 UTC on 12 Nov is already 02:30 on 13 Nov in Dhaka (UTC+6).
    expect(bulletinDateLabel('2026-11-12T20:30:00Z', 'en')).toBe('13 Nov');
  });

  it('gives a non-empty Bangla label', () => {
    expect(bulletinDateLabel('2026-11-12T20:30:00Z', 'bn')).not.toBe('');
  });
});

describe('bulletinWhenLabel', () => {
  it('never passes the fetch day off as the list date', () => {
    expect(bulletinWhenLabel({ fetchedAt: '2026-12-22T04:00:00Z', bulletinDate: null }, 'en')).toBe('list date not known · fetched 22 Dec');
    expect(bulletinWhenLabel({ fetchedAt: '2026-12-22T04:00:00Z', bulletinDate: '2026-12-20' }, 'en')).toBe('list dated 20 Dec');
  });
});
