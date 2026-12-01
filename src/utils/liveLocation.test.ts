import { describe, expect, it } from 'vitest';
import { locationFromContext } from './liveLocation';

describe('locationFromContext', () => {
  it('reads the GPS text the callers build', () => {
    expect(locationFromContext('GPS: 23.81, 90.41')).toEqual({ latitude: 23.81, longitude: 90.41 });
    expect(locationFromContext('GPS: -1.5,92')).toEqual({ latitude: -1.5, longitude: 92 });
  });

  it('gives nothing for a place name or no text', () => {
    expect(locationFromContext('Bangladesh')).toBeNull();
    expect(locationFromContext('Savar, Dhaka')).toBeNull();
    expect(locationFromContext(undefined)).toBeNull();
    expect(locationFromContext('')).toBeNull();
  });
});
