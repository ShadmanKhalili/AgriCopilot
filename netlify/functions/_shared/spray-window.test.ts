import { describe, expect, it } from 'vitest';
import { isDaylightSprayHour, isSafeSprayWindowHour, localHourOf, rainAhead } from './spray-window';

const calm = { temp: 26, windSpeed: 5, rainAhead: 0 };

describe('localHourOf', () => {
  it('reads a zone-less local time as written', () => {
    expect(localHourOf('2026-11-12T00:00')).toBe(0);
    expect(localHourOf('2026-11-12T14:00')).toBe(14);
  });
  it('converts a UTC time to Dhaka (UTC+6)', () => {
    expect(localHourOf('2026-11-12T18:00:00Z')).toBe(0);
    expect(localHourOf('2026-11-12T00:30:00Z')).toBe(6);
    expect(localHourOf(new Date('2026-11-12T12:00:00Z'))).toBe(18);
  });
  it('returns null for nonsense', () => {
    expect(localHourOf('not a time')).toBeNull();
    expect(localHourOf(undefined)).toBeNull();
  });
});

describe('isDaylightSprayHour', () => {
  it('allows 6 to 17 and nothing else (the last hour ends at 6 PM)', () => {
    expect([0, 1, 2, 5].some((h) => isDaylightSprayHour(h))).toBe(false);
    expect([6, 7, 12, 17].every((h) => isDaylightSprayHour(h))).toBe(true);
    expect([18, 19, 20, 23].some((h) => isDaylightSprayHour(h))).toBe(false);
    expect(isDaylightSprayHour(null)).toBe(false);
  });
});

describe('isSafeSprayWindowHour', () => {
  it('is safe in calm daytime weather', () => {
    expect(isSafeSprayWindowHour({ ...calm, time: '2026-11-12T09:00' })).toBe(true);
  });
  it('is never safe at night, even when calm (12 AM to 2 AM)', () => {
    for (const hh of ['00', '01', '02', '03', '05', '18', '19', '22']) {
      expect(isSafeSprayWindowHour({ ...calm, time: `2026-11-12T${hh}:00` })).toBe(false);
    }
  });
  it('treats the Google UTC timestamps as Dhaka time', () => {
    expect(isSafeSprayWindowHour({ ...calm, time: '2026-11-12T18:00:00Z' })).toBe(false); // 00:00 Dhaka
    expect(isSafeSprayWindowHour({ ...calm, time: '2026-11-12T04:00:00Z' })).toBe(true); // 10:00 Dhaka
  });
  it('respects the feed day/night flag', () => {
    expect(isSafeSprayWindowHour({ ...calm, time: '2026-11-12T09:00', isDaytime: false })).toBe(false);
    expect(isSafeSprayWindowHour({ ...calm, time: '2026-11-12T09:00', isDaytime: true })).toBe(true);
  });
  it('still follows the shared spray rule, and missing readings are not safe', () => {
    expect(isSafeSprayWindowHour({ ...calm, windSpeed: 15, time: '2026-11-12T09:00' })).toBe(false);
    expect(isSafeSprayWindowHour({ ...calm, rainAhead: 25, time: '2026-11-12T09:00' })).toBe(false);
    expect(isSafeSprayWindowHour({ temp: 26, windSpeed: undefined, rainAhead: 0, time: '2026-11-12T09:00' })).toBe(false);
    expect(isSafeSprayWindowHour({ temp: 26, windSpeed: 5, rainAhead: null, time: '2026-11-12T09:00' })).toBe(false);
  });
});

describe('rainAhead', () => {
  const dry = Array(24).fill(5);
  it('is the highest chance in the hour and the 12 after it', () => {
    const chances = [...dry];
    chances[14] = 70;
    expect(rainAhead(chances, 1)).toBe(5); // hours 1 to 13
    expect(rainAhead(chances, 2)).toBe(70); // rain in the evening spoils a spray at noon
    expect(rainAhead(chances, 14)).toBe(null); // the forecast ends too soon
  });
  it('is not known when an hour is missing or the forecast ends', () => {
    const gap: Array<number | null> = [...dry];
    gap[8] = null;
    expect(rainAhead(gap, 0)).toBeNull();
    expect(rainAhead(dry, 11)).toBe(5);
    expect(rainAhead(dry, 12)).toBeNull();
    expect(rainAhead(undefined, 0)).toBeNull();
    expect(rainAhead(dry, -1)).toBeNull();
  });
});
