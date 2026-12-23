import type { District, Upazila } from './geoData';

export interface Spot {
  latitude: number;
  longitude: number;
}

type Point = { lat: number; lng: number };

/** About 60 m: saved positions are rounded to three decimals. */
const POINT_MARGIN = 0.0006;

/**
 * A farm further than this from the upazila's town is taken as not in that
 * upazila. Few upazilas reach 30 km from their town, and a farmer beyond it
 * only gets the town's point, as if there were no GPS.
 */
export const FARM_MAX_KM_FROM_TOWN = 30;

const KM_PER_DEGREE = 111.2;

/** Straight-line distance, good enough at the size of Bangladesh. */
export const distanceKm = (a: Spot, b: Spot): number => {
  const meanLat = ((a.latitude + b.latitude) / 2) * (Math.PI / 180);
  return Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos(meanLat)) * KM_PER_DEGREE;
};

export const toSpot = (p: Point): Spot => ({ latitude: p.lat, longitude: p.lng });

/** True when a position is this listed point itself, also after rounding. */
export const isSamePoint = (spot: Spot, p: Point): boolean =>
  Math.abs(p.lat - spot.latitude) < POINT_MARGIN && Math.abs(p.lng - spot.longitude) < POINT_MARGIN;

/** False for the few upazilas whose own position is not known; they carry the district's point. */
export const hasOwnPoint = (upazila: Upazila, district: District): boolean =>
  Math.abs(upazila.lat - district.lat) > 0.001 || Math.abs(upazila.lng - district.lng) > 0.001;

/**
 * The position to save for a picked area. The farmer's own GPS spot always
 * wins, unless it is clearly outside the picked upazila.
 */
export const areaLocation = (district: District, upazila: Upazila | null, gps: Spot | null): Spot => {
  const point = toSpot(upazila ?? district);
  if (!gps) return point;
  if (upazila && hasOwnPoint(upazila, district) && distanceKm(gps, point) > FARM_MAX_KM_FROM_TOWN) return point;
  return gps;
};
