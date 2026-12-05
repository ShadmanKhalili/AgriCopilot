/**
 * District-level climate risk profiles for the crop resilience guide, with
 * well-known upazila overrides (`areaRisks`).
 *
 * These are coarse agro-ecological groupings, not a soil test. A district can
 * legitimately face more than one stress (for example, coastal districts face
 * salinity and tidal/storm-surge flooding), so the order below is a priority
 * order: the first entry is the dominant risk shown first in the guide.
 *
 * Deliberately conservative: a district only appears for a risk where that
 * risk is a recognised concern for its farming areas. Unknown districts return
 * an empty list and the UI falls back to showing all varieties with an honest
 * "no district mapping" note.
 */

import { UPAZILA_RISKS, type UpazilaRiskKind } from '../data/upazilaRisks';

export type StressType = 'flood' | 'salinity' | 'drought' | 'cold';

const normalize = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, '');

// Coastal salinity belt (south-west, south-central and south-east coast).
const SALINE_DISTRICTS = new Set([
  'satkhira',
  'khulna',
  'bagerhat',
  'barguna',
  'patuakhali',
  'bhola',
  'pirojpur',
  'jhalokati',
  'barishal',
  'noakhali',
  'lakshmipur',
  'feni',
  'chattogram',
  'coxsbazar',
  'chandpur',
]);

// Riverine / haor / char / coastal flood-prone districts.
const FLOOD_DISTRICTS = new Set([
  // Haor and north-east
  'sylhet',
  'sunamganj',
  'habiganj',
  'moulvibazar',
  'netrokona',
  'kishoreganj',
  // Jamuna / Brahmaputra chars and floodplain
  'kurigram',
  'gaibandha',
  'sirajganj',
  'jamalpur',
  'tangail',
  'manikganj',
  'munshiganj',
  'faridpur',
  'madaripur',
  'shariatpur',
  'gopalganj',
  'rajbari',
  'bogura',
  'pabna',
  'kushtia',
  // Northern flash-flood pockets
  'lalmonirhat',
  'nilphamari',
  'dinajpur',
  // Coastal tidal / storm-surge flooding
  'satkhira',
  'khulna',
  'bagerhat',
  'barguna',
  'patuakhali',
  'bhola',
  'pirojpur',
  'jhalokati',
  'barishal',
  'noakhali',
  'lakshmipur',
  'feni',
  'chattogram',
  'coxsbazar',
]);

// Barind and western drought-prone districts.
const DROUGHT_DISTRICTS = new Set([
  'rajshahi',
  'chapainawabganj',
  'naogaon',
  'natore',
  'pabna',
  'bogura',
  'joypurhat',
  'dinajpur',
  'rangpur',
  'thakurgaon',
  'panchagarh',
  'kushtia',
  'meherpur',
  'chuadanga',
  'jhenaidah',
  'magura',
  'jashore',
]);

// North-western winter cold-wave belt.
const COLD_DISTRICTS = new Set([
  'panchagarh',
  'thakurgaon',
  'dinajpur',
  'nilphamari',
  'lalmonirhat',
  'rangpur',
  'kurigram',
  'gaibandha',
  'joypurhat',
  'naogaon',
  'chapainawabganj',
  'rajshahi',
  'bogura',
  'sirajganj',
]);

/**
 * Returns the relevant stresses for a district, strongest first.
 * Empty array means "no district-specific mapping".
 */
export function getDistrictClimateRisks(districtName: string): StressType[] {
  const key = normalize(districtName || '');
  if (!key) return [];

  const risks: StressType[] = [];

  if (SALINE_DISTRICTS.has(key)) {
    // The coast is defined by salinity first; tidal/storm-surge flooding is
    // a real secondary risk in the same fields.
    risks.push('salinity');
    if (FLOOD_DISTRICTS.has(key)) risks.push('flood');
  } else if (DROUGHT_DISTRICTS.has(key)) {
    // Barind/western districts lead with drought; river flood pockets are
    // secondary where present.
    risks.push('drought');
    if (FLOOD_DISTRICTS.has(key)) risks.push('flood');
  } else if (FLOOD_DISTRICTS.has(key)) {
    risks.push('flood');
  }

  if (COLD_DISTRICTS.has(key)) risks.push('cold');

  return risks;
}

export interface AreaRiskProfile {
  /** Strongest first; empty when the area has no mapping. */
  risks: StressType[];
  /** Where the risks come from: a named upazila override, the district, or nothing. */
  level: 'upazila' | 'district' | 'none';
  /** Set for an upazila override: coastal saline belt or haor basin. */
  kind?: UpazilaRiskKind;
}

/** The well-known upazila override for this district and upazila, if any. */
export function upazilaOverride(districtName: string | null | undefined, upazilaName: string | null | undefined) {
  const upazila = normalize(upazilaName || '');
  if (!upazila) return null;
  const district = normalize(districtName || '');
  // A district was given but is not in English (e.g. Bangla): we cannot check
  // it, so do not risk matching a same-named upazila in another district.
  if (!district && (districtName || '').trim()) return null;
  return (
    UPAZILA_RISKS.find(
      (row) =>
        (!district || normalize(row.district) === district) &&
        [row.upazila, ...(row.aliases ?? [])].some((name) => normalize(name) === upazila)
    ) ?? null
  );
}

/**
 * The climate risks for a farmer's area: the upazila override where one is
 * well known (`data/upazilaRisks.ts`), else the district's risks.
 */
export function areaRiskProfile(
  districtName: string | null | undefined,
  upazilaName?: string | null
): AreaRiskProfile {
  const override = upazilaOverride(districtName, upazilaName);
  if (override) return { risks: [...override.risks], level: 'upazila', kind: override.kind };
  const risks = getDistrictClimateRisks(districtName || '');
  return { risks, level: risks.length ? 'district' : 'none' };
}

/** `areaRiskProfile(...).risks`: the area's stresses, strongest first. */
export function areaRisks(districtName: string | null | undefined, upazilaName?: string | null): StressType[] {
  return areaRiskProfile(districtName, upazilaName).risks;
}
