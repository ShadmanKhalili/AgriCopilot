/**
 * Climate-resilient crop varieties: the one table the app reads.
 *
 * GENERAL GUIDANCE PENDING AGRONOMIST REVIEW.
 *
 * Rules for editing this file:
 * - Only officially released varieties whose stress tolerance is stated by the
 *   releasing institute (BRRI, BINA, BARI, BJRI) are listed. A variety that is
 *   merely popular in a stressed area (BRRI dhan28, BRRI dhan29, ...) is NOT a
 *   tolerant variety and does not belong here.
 * - Never invent a name, a release year, a yield or a tolerance figure. When a
 *   field is not clearly known (season, note) it is left out.
 * - Fewer rows are better than one doubtful row.
 * - `season` is the main growing season the institute releases the variety
 *   for. Rows without a season are shown in every season.
 *
 * Sources: BRRI and BINA variety release descriptions, as summarised in BRRI's
 * own variety lists and the Bangladesh Rice Journal review of rice for
 * unfavourable ecosystems. Each row names its institute.
 *
 * Deliberately left out until a reviewer confirms them: BRRI dhan36 (cold) and dhan61 (tolerance not certain),
 * BRRI dhan73/97/99 (season and tolerance not certain), BRRI dhan78 (listed by
 * some sources as salt and submergence tolerant), BRRI dhan40/41 (older saline
 * Aman), BRRI dhan42/43/83 (Aus drought), BRRI dhan55/69 (partial cold), BINA
 * dhan-17 and every non-rice crop (wheat heat tolerance is not one of the four
 * stresses the app maps).
 */

import type { StressType } from '../utils/climateZones';

export type VarietySeason = 'aman' | 'boro' | 'aus';
export type VarietySource = 'BRRI' | 'BINA' | 'BARI' | 'BJRI';

export interface ResilientVariety {
  id: string;
  /** The crop key family; only rice ('paddy') has rows today. */
  crop: 'paddy';
  name: { bn: string; en: string };
  stresses: StressType[];
  season?: VarietySeason;
  source: VarietySource;
  /** A short caution or detail, only when it is clearly known. */
  note?: { bn: string; en: string };
}

export const RESILIENT_VARIETIES: ResilientVariety[] = [
  // Salinity: Boro (the dry season, when salt rises most on the coast).
  { id: 'brri-dhan47', crop: 'paddy', name: { bn: 'ব্রি ধান৪৭', en: 'BRRI dhan47' }, stresses: ['salinity'], season: 'boro', source: 'BRRI' },
  { id: 'brri-dhan67', crop: 'paddy', name: { bn: 'ব্রি ধান৬৭', en: 'BRRI dhan67' }, stresses: ['salinity'], season: 'boro', source: 'BRRI' },
  { id: 'bina-dhan8', crop: 'paddy', name: { bn: 'বিনা ধান-৮', en: 'BINA dhan-8' }, stresses: ['salinity'], season: 'boro', source: 'BINA' },
  { id: 'bina-dhan10', crop: 'paddy', name: { bn: 'বিনা ধান-১০', en: 'BINA dhan-10' }, stresses: ['salinity'], season: 'boro', source: 'BINA' },

  // Salinity: Aman.
  { id: 'brri-dhan53', crop: 'paddy', name: { bn: 'ব্রি ধান৫৩', en: 'BRRI dhan53' }, stresses: ['salinity'], season: 'aman', source: 'BRRI' },
  { id: 'brri-dhan54', crop: 'paddy', name: { bn: 'ব্রি ধান৫৪', en: 'BRRI dhan54' }, stresses: ['salinity'], season: 'aman', source: 'BRRI' },

  // Submergence (flood water over the plant for some days): Aman.
  {
    id: 'brri-dhan51',
    crop: 'paddy',
    name: { bn: 'ব্রি ধান৫১', en: 'BRRI dhan51' },
    stresses: ['flood'],
    season: 'aman',
    source: 'BRRI',
    note: { bn: 'জলমগ্নতা সহনশীল (Sub1)', en: 'Submergence tolerant (Sub1)' },
  },
  {
    id: 'brri-dhan52',
    crop: 'paddy',
    name: { bn: 'ব্রি ধান৫২', en: 'BRRI dhan52' },
    stresses: ['flood'],
    season: 'aman',
    source: 'BRRI',
    note: { bn: 'জলমগ্নতা সহনশীল (Sub1)', en: 'Submergence tolerant (Sub1)' },
  },
  { id: 'brri-dhan79', crop: 'paddy', name: { bn: 'ব্রি ধান৭৯', en: 'BRRI dhan79' }, stresses: ['flood'], season: 'aman', source: 'BRRI' },
  { id: 'bina-dhan11', crop: 'paddy', name: { bn: 'বিনা ধান-১১', en: 'BINA dhan-11' }, stresses: ['flood'], season: 'aman', source: 'BINA' },
  { id: 'bina-dhan12', crop: 'paddy', name: { bn: 'বিনা ধান-১২', en: 'BINA dhan-12' }, stresses: ['flood'], season: 'aman', source: 'BINA' },

  // Drought (dry spells in the rain-fed Aman season).
  { id: 'brri-dhan56', crop: 'paddy', name: { bn: 'ব্রি ধান৫৬', en: 'BRRI dhan56' }, stresses: ['drought'], season: 'aman', source: 'BRRI' },
  { id: 'brri-dhan57', crop: 'paddy', name: { bn: 'ব্রি ধান৫৭', en: 'BRRI dhan57' }, stresses: ['drought'], season: 'aman', source: 'BRRI' },
  { id: 'brri-dhan66', crop: 'paddy', name: { bn: 'ব্রি ধান৬৬', en: 'BRRI dhan66' }, stresses: ['drought'], season: 'aman', source: 'BRRI' },
  { id: 'brri-dhan71', crop: 'paddy', name: { bn: 'ব্রি ধান৭১', en: 'BRRI dhan71' }, stresses: ['drought'], season: 'aman', source: 'BRRI' },
];

export const SEASON_LABELS: Record<VarietySeason, { bn: string; en: string }> = {
  aman: { bn: 'আমন', en: 'Aman' },
  boro: { bn: 'বোরো', en: 'Boro' },
  aus: { bn: 'আউশ', en: 'Aus' },
};

export const SOURCE_LABELS: Record<VarietySource, { bn: string; en: string }> = {
  BRRI: { bn: 'ব্রি (বাংলাদেশ ধান গবেষণা ইনস্টিটিউট)', en: 'BRRI (Bangladesh Rice Research Institute)' },
  BINA: { bn: 'বিনা (বাংলাদেশ পরমাণু কৃষি গবেষণা ইনস্টিটিউট)', en: 'BINA (Bangladesh Institute of Nuclear Agriculture)' },
  BARI: { bn: 'বারি (বাংলাদেশ কৃষি গবেষণা ইনস্টিটিউট)', en: 'BARI (Bangladesh Agricultural Research Institute)' },
  BJRI: { bn: 'বিজেআরআই (বাংলাদেশ পাট গবেষণা ইনস্টিটিউট)', en: 'BJRI (Bangladesh Jute Research Institute)' },
};

/** The short source label: "উৎস: ব্রি" / "Source: BRRI". */
export const SHORT_SOURCE: Record<VarietySource, { bn: string; en: string }> = {
  BRRI: { bn: 'ব্রি', en: 'BRRI' },
  BINA: { bn: 'বিনা', en: 'BINA' },
  BARI: { bn: 'বারি', en: 'BARI' },
  BJRI: { bn: 'বিজেআরআই', en: 'BJRI' },
};
