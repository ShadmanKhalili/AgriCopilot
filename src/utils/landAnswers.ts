/**
 * Phase 14: the farmer's two quick land answers (size and tenure) from the
 * schemes screen: checks and device storage. No imports on purpose, so the
 * profile sync in the first load stays small. See landFacts.ts for the rest.
 */

/** Same as schemeMatch's LandTenure. */
export type LandTenure = 'owner' | 'tenant';

/** Largest quick answer accepted (1,000 acres); the profile rules use the same bound. */
export const MAX_LAND_ANSWER_DECIMALS = 100_000;

export const LAND_ANSWERS_KEY = 'krishi_land_answers_v1';
export const LAND_ANSWERS_EVENT = 'krishi-land-answers';

export interface LandAnswers {
  landDecimals: number | null;
  landTenure: LandTenure | null;
}

export const EMPTY_LAND_ANSWERS: LandAnswers = { landDecimals: null, landTenure: null };

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A believable quick answer in decimals (rounded to 2 places), else null. */
export const cleanLandDecimals = (value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = round2(value);
  return rounded > 0 && rounded <= MAX_LAND_ANSWER_DECIMALS ? rounded : null;
};

export const cleanLandTenure = (value: unknown): LandTenure | null =>
  value === 'owner' || value === 'tenant' ? value : null;

/** Tidy answers read from anywhere (storage, the server). */
export const parseLandAnswers = (raw: unknown): LandAnswers => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...EMPTY_LAND_ANSWERS };
  const r = raw as Record<string, unknown>;
  return { landDecimals: cleanLandDecimals(r.landDecimals), landTenure: cleanLandTenure(r.landTenure) };
};

export const hasLandAnswers = (a: LandAnswers | null | undefined): boolean =>
  !!a && (a.landDecimals !== null || a.landTenure !== null);

// ---------------------------------------------------------------------------
// Device storage (never throws)
// ---------------------------------------------------------------------------

export function loadLandAnswers(): LandAnswers {
  try {
    if (typeof localStorage === 'undefined') return { ...EMPTY_LAND_ANSWERS };
    const raw = localStorage.getItem(LAND_ANSWERS_KEY);
    return raw ? parseLandAnswers(JSON.parse(raw)) : { ...EMPTY_LAND_ANSWERS };
  } catch {
    return { ...EMPTY_LAND_ANSWERS };
  }
}

export function saveLandAnswers(answers: LandAnswers): void {
  const clean = parseLandAnswers(answers);
  try {
    if (typeof localStorage !== 'undefined') {
      if (!hasLandAnswers(clean)) localStorage.removeItem(LAND_ANSWERS_KEY);
      else localStorage.setItem(LAND_ANSWERS_KEY, JSON.stringify(clean));
    }
  } catch {
    // storage blocked or full: the screen still has the answers in memory
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event !== 'undefined') {
      window.dispatchEvent(new Event(LAND_ANSWERS_EVENT));
    }
  } catch {
    // ignore
  }
}
