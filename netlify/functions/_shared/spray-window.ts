/**
 * The "safe spraying window".
 *
 * An hour counts only when it is daytime in Bangladesh (it starts between 6 AM
 * and 5 PM), the shared spray rule says go, and rain stays unlikely for the 12
 * hours after it too: rain that comes in the evening washes off what was
 * sprayed at noon. What is not known is never safe.
 *
 * Shared by the Netlify weather function, the local dev server and the browser,
 * so keep it free of Node and browser APIs (Intl is fine).
 */

import { isDaylightSprayHour, isSafeSprayHour, localHourOf } from './farm-actions.ts';

export { isDaylightSprayHour, localHourOf, SPRAY_FIRST_HOUR, SPRAY_LAST_HOUR } from './farm-actions.ts';

/** Rain must stay unlikely for this many hours after the spray. */
export const RAIN_FREE_HOURS = 12;

/**
 * The highest chance of rain in the hour at `index` and the 12 after it, from
 * hourly chances. Null when any of them is not known, or the forecast ends first.
 */
export function rainAhead(hourlyChances: readonly unknown[] | null | undefined, index: number): number | null {
  if (!Array.isArray(hourlyChances) || index < 0) return null;
  const ahead = hourlyChances.slice(index, index + RAIN_FREE_HOURS + 1);
  if (ahead.length <= RAIN_FREE_HOURS) return null;
  return ahead.every((p) => typeof p === 'number' && Number.isFinite(p)) ? Math.max(...(ahead as number[])) : null;
}

/** True when this forecast hour can be part of the safe spraying window. */
export function isSafeSprayWindowHour(input: {
  time: unknown;
  temp: number;
  windSpeed?: number | null;
  /** From `rainAhead`: this hour and the 12 after it. */
  rainAhead: number | null | undefined;
  /** The feed's own day/night flag, when it has one. */
  isDaytime?: boolean | null;
}): boolean {
  if (input.isDaytime === false) return false;
  if (!isDaylightSprayHour(localHourOf(input.time))) return false;
  return isSafeSprayHour({ temp: input.temp, windSpeed: input.windSpeed, rainChance: input.rainAhead });
}
