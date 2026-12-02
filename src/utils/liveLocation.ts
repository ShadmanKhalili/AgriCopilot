// Phase 12: the live voice call is given a place as text, not as numbers (the callers build "GPS: lat, lon" when they have a position).
/** The farmer's position from the place text the callers build ("GPS: 23.81, 90.41"), or null. */
export const locationFromContext = (context: string | undefined): { latitude: number; longitude: number } | null => {
  const match = /GPS:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i.exec(context ?? '');
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
};
