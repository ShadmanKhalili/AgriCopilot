import { describe, expect, it } from 'vitest';
import * as geo from './geoData';
import { savedAreaIds } from './savedArea';

const names = (saved: Parameters<typeof savedAreaIds>[1]) => {
  const { districtId, upazilaId } = savedAreaIds(geo, saved);
  const district = geo.geoData.find((d) => d.id === districtId);
  return [district?.name ?? '', district?.upazilas.find((u) => u.id === upazilaId)?.name ?? ''];
};

describe('savedAreaIds', () => {
  it('fills in the area the farmer picked', () => {
    expect(names({ location: null, place: { district: 'Dhaka', upazila: 'Savar' } })).toEqual(['Dhaka', 'Savar']);
    expect(names({ location: null, place: { district: 'Dhaka' } })).toEqual(['Dhaka', '']);
  });

  it('fills in only the district for a GPS position', () => {
    expect(names({ location: { latitude: 23.8, longitude: 90.37 }, place: null })).toEqual(['Dhaka', '']);
  });

  it('leaves the picker empty when nothing usable is saved', () => {
    expect(names(undefined)).toEqual(['', '']);
    expect(names({ location: null, place: null })).toEqual(['', '']);
    expect(names({ location: null, place: { district: 'Nowhere' } })).toEqual(['', '']);
    expect(names({ location: { latitude: 28.6, longitude: 77.2 }, place: null })).toEqual(['', '']);
  });
});
