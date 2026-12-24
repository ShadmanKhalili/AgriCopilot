import type { Spot } from './areaPoint';
import type { District, findNearestLocation as FindNearest } from './geoData';

interface GeoList {
  geoData: District[];
  findNearestLocation: typeof FindNearest;
}

interface SavedArea {
  location: Spot | null;
  place: { district: string; upazila?: string } | null;
}

/**
 * The district and upazila to show as chosen when an area window opens. With
 * only a position saved, the nearest district is filled in; an upazila is
 * filled in only when the farmer picked it, never guessed from a position.
 */
export const savedAreaIds = (
  { geoData, findNearestLocation }: GeoList,
  saved: SavedArea | undefined
): { districtId: string; upazilaId: string } => {
  const none = { districtId: '', upazilaId: '' };
  if (!saved) return none;
  const { place, location } = saved;
  if (place) {
    const district = geoData.find((d) => d.name === place.district);
    if (!district) return none;
    return { districtId: district.id, upazilaId: district.upazilas.find((u) => u.name === place.upazila)?.id ?? '' };
  }
  if (!location) return none;
  const near = findNearestLocation(location.latitude, location.longitude);
  return near.isWithinBangladesh ? { districtId: near.district.id, upazilaId: near.upazila?.id ?? '' } : none;
};
