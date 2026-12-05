/**
 * Phase 14: how much land the farmer has and whether it is theirs, for
 * scheme matching.
 *
 * Two places the facts can come from:
 *  1. The farmer's plots in the farm record (Phase 7). These always win.
 *  2. Two quick answers on the schemes screen, asked only when there are no
 *     plots. Kept on this device (`krishi_land_answers_v1`) and, for a
 *     signed-in farmer who is not a guest, mirrored into the account's
 *     profile (`users/{uid}/farm_profile/main`, fields `landDecimals` and
 *     `landTenure`) by useFarmProfileSync.
 *
 * The pure parts run under Vitest; the storage helpers never throw.
 */

import {
  DECIMALS_PER_UNIT,
  plotDecimals,
  type LandUnit,
  type Plot,
} from '../../netlify/functions/_shared/farm-record-model';
import {
  cleanLandDecimals,
  cleanLandTenure,
  type LandAnswers,
  type LandTenure,
} from './landAnswers';

// The answers' checks and device storage live in landAnswers.ts (no imports),
// so the profile sync in the first load does not pull in the farm-record model.
export * from './landAnswers';

export interface LandFacts {
  /** Total land in decimals (shotangsho); null when unknown. */
  landDecimals: number | null;
  tenure: LandTenure | null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A size typed in any land unit, in decimals; null when it is not believable. */
export const toLandDecimals = (size: unknown, unit: LandUnit): number | null => {
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) return null;
  const per = DECIMALS_PER_UNIT[unit];
  return per ? cleanLandDecimals(size * per) : null;
};

/**
 * Land and tenure from the farmer's plots: the total size of the plots, and
 * 'owner' when every plot is their own, 'tenant' when every plot is leased
 * or sharecropped, null when mixed or there are no plots.
 */
export function landFactsFromPlots(plots: ReadonlyArray<Pick<Plot, 'landSize' | 'landUnit' | 'tenure'>>): LandFacts {
  const valid = (plots ?? []).filter(
    (p) => p && Number.isFinite(p.landSize) && p.landSize > 0 && p.landUnit in DECIMALS_PER_UNIT
  );
  if (valid.length === 0) return { landDecimals: null, tenure: null };
  const landDecimals = round2(valid.reduce((sum, p) => sum + plotDecimals(p), 0));
  const allOwn = valid.every((p) => p.tenure === 'own');
  const allRented = valid.every((p) => p.tenure === 'lease' || p.tenure === 'sharecrop');
  return {
    landDecimals: landDecimals > 0 ? landDecimals : null,
    tenure: allOwn ? 'owner' : allRented ? 'tenant' : null,
  };
}

export type LandFactsSource = 'plots' | 'answers' | null;

/**
 * The facts to match schemes with. Plots win: when the farmer has any plot,
 * the quick answers are not used at all (not even to fill a gap such as mixed
 * tenure), so the two never disagree on one screen.
 */
export function resolveLandFacts(
  plots: ReadonlyArray<Pick<Plot, 'landSize' | 'landUnit' | 'tenure'>>,
  answers: LandAnswers | null
): LandFacts & { source: LandFactsSource } {
  const fromPlots = landFactsFromPlots(plots);
  if (fromPlots.landDecimals !== null) return { ...fromPlots, source: 'plots' };
  const landDecimals = cleanLandDecimals(answers?.landDecimals);
  const tenure = cleanLandTenure(answers?.landTenure);
  if (landDecimals === null && tenure === null) return { landDecimals: null, tenure: null, source: null };
  return { landDecimals, tenure, source: 'answers' };
}

/**
 * The unit and size to show a total in decimals: bigha when it is at least a
 * bigha (33 decimals), else decimals. One decimal place at most.
 */
export const landDisplay = (decimals: number): { size: number; unit: LandUnit } =>
  decimals >= DECIMALS_PER_UNIT.bigha
    ? { size: Math.round((decimals / DECIMALS_PER_UNIT.bigha) * 10) / 10, unit: 'bigha' }
    : { size: Math.round(decimals * 10) / 10, unit: 'decimal' };

/**
 * The decimals to save from the edit form. When the farmer left the size as
 * it was shown (`landDisplay` of the saved answer, rounded), the saved value
 * is kept, so opening "change" and saving does not shift 50 decimals to 49.5.
 */
export const editedLandDecimals = (size: unknown, unit: LandUnit, previous: number | null): number | null => {
  if (previous !== null) {
    const shown = landDisplay(previous);
    if (shown.unit === unit && shown.size === size) return cleanLandDecimals(previous);
  }
  return toLandDecimals(size, unit);
};
