import { describe, expect, it } from 'vitest';
import { localText, sortAlerts, validUntilText, type WeatherAlertItem } from './weatherAlertText';

const alert = (extra: Partial<WeatherAlertItem>): WeatherAlertItem => ({
  id: 'a', event: 'Event', severity: 'moderate', headline: 'Headline', description: 'd',
  effective: '2026-12-24T03:00:00Z', expires: '2026-12-25T03:00:00Z', agroImpact: 'x', ...extra,
});

describe('weather warnings in plain words', () => {
  it('drops the old damp-air disease warning a phone may still hold', () => {
    const old = { ...alert({ id: 'old' }), kind: 'blight' } as unknown as WeatherAlertItem;
    expect(sortAlerts([old, alert({ id: 'rain', kind: 'heavy_rain' })]).map((a) => a.id)).toEqual(['rain']);
  });

  it('gives an official warning a Bangla heading', () => {
    expect(localText(alert({ kind: 'official' }), 'bn')!.title).toContain('আবহাওয়া'.normalize());
  });

  it('puts the most severe first and copes with a missing list', () => {
    expect(sortAlerts([alert({ id: '1' }), alert({ id: '2', severity: 'severe' })]).map((a) => a.id)).toEqual(['2', '1']);
    expect(sortAlerts(undefined)).toEqual([]);
  });

  it('says until when, by the Dhaka day', () => {
    const now = Date.parse('2026-12-24T03:20:00Z'); // 09:20 in Dhaka
    expect(validUntilText('2026-12-25T08:05:00Z', true, now)).toBe('আগামীকাল দুপুর ২টা পর্যন্ত');
    expect(validUntilText('2026-12-24T12:00:00Z', false, now)).toBe('Until today 6 PM');
    expect(validUntilText('2026-12-23T12:00:00Z', false, now)).toBeNull();
    expect(validUntilText('soon', true, now)).toBeNull();
  });
});
