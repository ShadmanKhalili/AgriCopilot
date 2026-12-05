/**
 * Upazila-level climate risk overrides, only for well-known cases.
 *
 * GENERAL GUIDANCE PENDING AGRONOMIST REVIEW.
 *
 * The district table in `utils/climateZones.ts` is coarse. This list names the
 * upazilas whose risk is widely documented, so the app can say the risk is
 * known for the upazila itself (not just guessed from the district), and add
 * the haor flash-flood caution:
 * - coastal saline upazilas of Satkhira, Khulna, Bagerhat and Patuakhali
 *   (salt water in the dry season, tidal and storm-surge flooding);
 * - haor upazilas of Sunamganj, Kishoreganj, Netrokona and Habiganj (early
 *   flash floods before the Boro harvest, deep water in the monsoon).
 *
 * Names match the place picker (`utils/geoData.ts`); common other spellings
 * are listed as aliases. Do not add an upazila here unless its risk is clearly
 * established; an upazila not listed simply uses its district's risks.
 */

import type { StressType } from '../utils/climateZones';

export type UpazilaRiskKind = 'coastal-saline' | 'haor';

export interface UpazilaRisk {
  district: string;
  upazila: string;
  aliases?: string[];
  kind: UpazilaRiskKind;
  /** Strongest first. */
  risks: StressType[];
}

const COASTAL: StressType[] = ['salinity', 'flood'];
const HAOR: StressType[] = ['flood'];

export const UPAZILA_RISKS: UpazilaRisk[] = [
  // Coastal saline belt.
  { district: 'Satkhira', upazila: 'Shyamnagar', kind: 'coastal-saline', risks: COASTAL },
  { district: 'Satkhira', upazila: 'Assasuni', aliases: ['Ashashuni'], kind: 'coastal-saline', risks: COASTAL },
  { district: 'Khulna', upazila: 'Koyra', kind: 'coastal-saline', risks: COASTAL },
  { district: 'Khulna', upazila: 'Dakop', aliases: ['Dacope'], kind: 'coastal-saline', risks: COASTAL },
  { district: 'Khulna', upazila: 'Paikgasa', aliases: ['Paikgachha', 'Paikgacha'], kind: 'coastal-saline', risks: COASTAL },
  { district: 'Bagerhat', upazila: 'Mongla', kind: 'coastal-saline', risks: COASTAL },
  { district: 'Patuakhali', upazila: 'Kalapara', kind: 'coastal-saline', risks: COASTAL },

  // Haor basin.
  { district: 'Sunamganj', upazila: 'Tahirpur', kind: 'haor', risks: HAOR },
  { district: 'Sunamganj', upazila: 'Dharmapasha', kind: 'haor', risks: HAOR },
  { district: 'Sunamganj', upazila: 'Jamalganj', kind: 'haor', risks: HAOR },
  { district: 'Sunamganj', upazila: 'Shalla', aliases: ['Sulla'], kind: 'haor', risks: HAOR },
  { district: 'Sunamganj', upazila: 'Derai', kind: 'haor', risks: HAOR },
  { district: 'Kishoreganj', upazila: 'Itna', kind: 'haor', risks: HAOR },
  { district: 'Kishoreganj', upazila: 'Mithamoin', aliases: ['Mithamain'], kind: 'haor', risks: HAOR },
  { district: 'Kishoreganj', upazila: 'Austagram', aliases: ['Ashtagram'], kind: 'haor', risks: HAOR },
  { district: 'Kishoreganj', upazila: 'Nikli', kind: 'haor', risks: HAOR },
  { district: 'Netrokona', upazila: 'Khaliajuri', kind: 'haor', risks: HAOR },
  { district: 'Netrokona', upazila: 'Mohongonj', aliases: ['Mohanganj'], kind: 'haor', risks: HAOR },
  { district: 'Netrokona', upazila: 'Madan', kind: 'haor', risks: HAOR },
  { district: 'Habiganj', upazila: 'Ajmiriganj', kind: 'haor', risks: HAOR },
  { district: 'Habiganj', upazila: 'Baniachong', aliases: ['Baniachang'], kind: 'haor', risks: HAOR },
];
