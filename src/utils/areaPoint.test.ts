import { describe, expect, it } from 'vitest';
import { areaLocation, distanceKm, hasOwnPoint, toSpot } from './areaPoint';
import { findNearestLocation, geoData, isAreaPoint, savedFarmSpot, upazilaPointFor } from './geoData';

const area = (districtName: string, upazilaName: string) => {
  const district = geoData.find((d) => d.name === districtName)!;
  return { district, upazila: district.upazilas.find((u) => u.name === upazilaName)! };
};
const all = geoData.flatMap((district) => district.upazilas.map((upazila) => ({ district, upazila })));

describe('upazila points', () => {
  it('gives every upazila its own point, except the six with no trusted one', () => {
    const without = all.filter(({ district, upazila }) => !hasOwnPoint(upazila, district)).map((a) => a.upazila.name);
    // A Sadar upazila may sit on its district's point: that is its town.
    expect(without.filter((n) => !n.endsWith('Sadar')).sort()).toEqual(
      ['Bijoynagar', 'Charrajibpur', 'Dasar', 'Kamarkhand', 'Karnafuli', 'Khetlal'].sort()
    );
  });

  it('keeps every point in Bangladesh and near its district', () => {
    for (const { district, upazila } of all) {
      expect(upazila.lat).toBeGreaterThan(20.5);
      expect(upazila.lat).toBeLessThan(26.7);
      expect(upazila.lng).toBeGreaterThan(88);
      expect(upazila.lng).toBeLessThan(92.7);
      expect(distanceKm(toSpot(upazila), toSpot(district))).toBeLessThan(90);
    }
  });

  it('never gives two upazilas the same point', () => {
    const own = all.filter(({ district, upazila }) => hasOwnPoint(upazila, district));
    expect(new Set(own.map(({ upazila: u }) => `${u.lat},${u.lng}`)).size).toBe(own.length);
  });

  it('puts well-known towns where they are', () => {
    const near = (d: string, u: string, latitude: number, longitude: number) =>
      expect(distanceKm(toSpot(area(d, u).upazila), { latitude, longitude })).toBeLessThan(6);
    near('Coxsbazar', 'Teknaf', 20.86, 92.3);
    near('Bagerhat', 'Chitalmari', 22.78, 89.87);
    near('Chattogram', 'Fatikchhari', 22.684, 91.789);
    near('Pabna', 'Bera', 24.067, 89.625);
    near('Rajshahi', 'Durgapur', 24.46, 88.77);
  });
});

describe('findNearestLocation', () => {
  it('names the right district in every upazila town', () => {
    for (const { district, upazila } of all) {
      if (!hasOwnPoint(upazila, district)) continue;
      const found = findNearestLocation(upazila.lat, upazila.lng, 'en');
      expect(found.district.name).toBe(district.name);
      expect(found.upazila?.name).toBe(upazila.name);
    }
  });

  it('names only the district for a GPS position, because the nearest town may be across the border', () => {
    const { upazila } = area('Bagerhat', 'Chitalmari');
    const found = findNearestLocation(upazila.lat + 0.02, upazila.lng, 'en');
    expect(found.shortName).toBe('Bagerhat');
    expect(found.upazila).toBeUndefined();
  });

  it('has an entry for the cities that no upazila covers', () => {
    const cities = all.filter(({ upazila }) => upazila.name.endsWith(' City')).map((a) => `${a.district.name}: ${a.upazila.name}`);
    expect(cities.sort()).toEqual([
      'Chattogram: Chattogram City',
      'Dhaka: Dhaka North City',
      'Dhaka: Dhaka South City',
      'Khulna: Khulna City',
      'Rajshahi: Rajshahi City',
    ]);
  });

  it('keeps the GPS spot of someone in the city who only adds the city', () => {
    const { district, upazila } = area('Dhaka', 'Dhaka North City');
    const roof = { latitude: 23.8, longitude: 90.37 };
    const kept = savedFarmSpot({ location: roof, place: { district: 'Dhaka' } }, district, upazila);
    expect(areaLocation(district, upazila, kept)).toBe(roof);
  });

  it('names Dhaka in the north of the city', () => {
    expect(findNearestLocation(23.8759, 90.3795, 'en').district.name).toBe('Dhaka');
    expect(findNearestLocation(23.8103, 90.4125, 'en').district.name).toBe('Dhaka');
  });
});

describe('areaLocation', () => {
  const { district, upazila } = area('Bagerhat', 'Chitalmari');
  const farm = { latitude: upazila.lat + 0.05, longitude: upazila.lng - 0.04 };

  it('uses the town of the picked upazila, or of the district', () => {
    expect(areaLocation(district, upazila, null)).toEqual(toSpot(upazila));
    expect(areaLocation(district, null, null)).toEqual(toSpot(district));
  });

  it('keeps the exact GPS spot when an upazila is picked too', () => {
    expect(areaLocation(district, upazila, farm)).toBe(farm);
    expect(areaLocation(district, null, farm)).toBe(farm);
  });

  it('uses the town when GPS is clearly outside the picked upazila', () => {
    expect(areaLocation(district, upazila, { latitude: 23.81, longitude: 90.41 })).toEqual(toSpot(upazila));
  });

  it('keeps GPS for an upazila whose own point is unknown', () => {
    const rajibpur = area('Kurigram', 'Charrajibpur');
    const spot = { latitude: 25.41, longitude: 89.75 };
    expect(areaLocation(rajibpur.district, rajibpur.upazila, spot)).toBe(spot);
  });
});

describe('savedFarmSpot', () => {
  const { district, upazila } = area('Bagerhat', 'Chitalmari');
  const other = area('Bagerhat', 'Fakirhat').upazila;
  const farm = { latitude: 22.83, longitude: 89.85 };
  const bagerhat = { district: 'Bagerhat' };

  it('keeps an earlier GPS spot when the upazila is only added', () => {
    expect(savedFarmSpot({ location: farm, place: bagerhat }, district, upazila)).toBe(farm);
    expect(savedFarmSpot({ location: farm, place: null }, district, upazila)).toBe(farm);
    expect(savedFarmSpot({ location: farm, place: { ...bagerhat, upazila: 'Chitalmari' } }, district, upazila)).toBe(farm);
  });

  it('lets the farmer move to another area', () => {
    expect(savedFarmSpot({ location: farm, place: { ...bagerhat, upazila: 'Chitalmari' } }, district, other)).toBeNull();
    expect(savedFarmSpot({ location: farm, place: { district: 'Khulna' } }, district, upazila)).toBeNull();
    const dhaka = { latitude: 23.8, longitude: 90.4 };
    expect(savedFarmSpot({ location: dhaka, place: null }, district, null)).toBeNull();
  });

  it('never treats a town from the list as a GPS spot', () => {
    expect(savedFarmSpot({ location: toSpot(district), place: bagerhat }, district, upazila)).toBeNull();
    expect(savedFarmSpot({ location: toSpot(other), place: null }, district, upazila)).toBeNull();
    expect(savedFarmSpot({ location: null, place: null }, district, upazila)).toBeNull();
  });
});

describe('upazilaPointFor', () => {
  const { district, upazila } = area('Bagerhat', 'Chitalmari');
  const place = { district: 'Bagerhat', upazila: 'Chitalmari' };
  const round = (n: number) => Number(n.toFixed(3));

  it('moves an area saved with the old district point, also after rounding', () => {
    expect(upazilaPointFor(toSpot(district), place)).toEqual(toSpot(upazila));
    expect(upazilaPointFor({ latitude: round(district.lat), longitude: round(district.lng) }, place)).toEqual(toSpot(upazila));
  });

  it('corrects every upazila once and then stops', () => {
    for (const a of all) {
      const saved = { district: a.district.name, upazila: a.upazila.name };
      const next = upazilaPointFor(toSpot(a.district), saved);
      expect(next === null).toBe(!hasOwnPoint(a.upazila, a.district));
      if (next) expect(upazilaPointFor(next, saved)).toBeNull();
    }
  });

  it('leaves a GPS spot, a district without upazila and unknown names alone', () => {
    expect(upazilaPointFor({ latitude: 22.8, longitude: 89.9 }, place)).toBeNull();
    expect(upazilaPointFor(toSpot(district), { district: 'Bagerhat' })).toBeNull();
    expect(upazilaPointFor(toSpot(district), { district: 'Nowhere', upazila: 'Chitalmari' })).toBeNull();
    expect(isAreaPoint({ latitude: 22.8, longitude: 89.9 })).toBe(false);
  });
});
