/**
 * Which climate-resilient varieties to suggest for a crop in an area.
 *
 * Pure: reads only the one variety table (`data/resilientVarieties.ts`). No
 * AI, no network. The table is general guidance pending agronomist review, so
 * every suggestion carries its institute for the screen to show.
 */

import type { StressType } from './climateZones';
import {
  RESILIENT_VARIETIES,
  SEASON_LABELS,
  SHORT_SOURCE,
  type ResilientVariety,
  type VarietySeason,
} from '../data/resilientVarieties';

type Lang = 'bn' | 'en';
type Bilingual = { bn: string; en: string };

export interface VarietySuggestion {
  variety: ResilientVariety;
  /** The area risk this variety answers. */
  stress: StressType;
  /** One plain line: "লবণাক্ততা সহনশীল · বোরো মৌসুম". */
  reason: Bilingual;
}

/** How the tolerance is said on screen, per stress. */
export const STRESS_TOLERANCE_LABELS: Record<StressType, Bilingual> = {
  salinity: { bn: 'লবণাক্ততা সহনশীল', en: 'Salt tolerant' },
  flood: { bn: 'জলমগ্নতা সহনশীল', en: 'Submergence tolerant' },
  drought: { bn: 'খরা সহনশীল', en: 'Drought tolerant' },
  cold: { bn: 'শীত সহনশীল', en: 'Cold tolerant' },
};

/** The crop family a crop key belongs to, for the table ('paddy_boro' → 'paddy'). */
export const varietyCropFor = (crop: string | null | undefined): 'paddy' | null => {
  const key = (crop || '').trim().toLowerCase();
  if (!key) return null;
  if (key === 'paddy' || key === 'rice' || key.startsWith('paddy_') || key === 'ধান') return 'paddy';
  return null;
};

/** The rice season a month (1-12) falls in: Aman Jun-Oct, Boro Nov-Feb, Aus Mar-May. */
export const riceSeasonForMonth = (month: number | null | undefined): VarietySeason | null => {
  if (!month || !Number.isInteger(month) || month < 1 || month > 12) return null;
  if (month >= 6 && month <= 10) return 'aman';
  if (month >= 3 && month <= 5) return 'aus';
  return 'boro';
};

/**
 * The season to suggest for. A crop key that names its season wins
 * ('paddy_aman'); otherwise the month decides; with neither, null (any season).
 */
export const varietySeasonFor = (crop: string | null | undefined, month?: number | null): VarietySeason | null => {
  const key = (crop || '').trim().toLowerCase();
  if (key === 'paddy_aman') return 'aman';
  if (key === 'paddy_boro') return 'boro';
  if (key === 'paddy_aus') return 'aus';
  return riceSeasonForMonth(month);
};

const reasonFor = (stress: StressType, season: VarietySeason | undefined): Bilingual => {
  const tol = STRESS_TOLERANCE_LABELS[stress];
  if (!season) return tol;
  const s = SEASON_LABELS[season];
  return { bn: `${tol.bn} · ${s.bn} মৌসুম`, en: `${tol.en} · ${s.en} season` };
};

/**
 * Up to `max` (3) varieties for the crop and the area's risks, strongest risk
 * first. When the area has more than one risk, each risk gets a turn before
 * the first risk gets a second variety, so a coastal farmer sees a salt and a
 * submergence variety. A variety is listed once. Empty when the crop has no
 * rows, the area has no mapped risk, or nothing fits the season: nothing is
 * filled in from other risks or seasons.
 */
export function varietiesFor(input: {
  crop: string | null | undefined;
  risks: StressType[];
  month?: number | null;
  max?: number;
}): VarietySuggestion[] {
  const crop = varietyCropFor(input.crop);
  const max = Math.max(0, input.max ?? 3);
  if (!crop || !input.risks?.length || max === 0) return [];
  const season = varietySeasonFor(input.crop, input.month);

  const risks = [...new Set(input.risks)];
  const perRisk = risks.map((stress) =>
    RESILIENT_VARIETIES.filter(
      (v) => v.crop === crop && v.stresses.includes(stress) && (!season || !v.season || v.season === season)
    ).map((variety) => ({ variety, stress }))
  );

  const out: VarietySuggestion[] = [];
  const seen = new Set<string>();
  for (let round = 0; out.length < max && perRisk.some((list) => list.length > round); round++) {
    for (const list of perRisk) {
      const pick = list[round];
      if (!pick || seen.has(pick.variety.id)) continue;
      seen.add(pick.variety.id);
      out.push({ ...pick, reason: reasonFor(pick.stress, pick.variety.season) });
      if (out.length >= max) break;
    }
  }
  return out;
}

/** "ব্রি ধান৬৭ (ব্রি), বিনা ধান-১০ (বিনা)": names with their source, for one line. */
export const varietyNamesLine = (list: VarietySuggestion[], lang: Lang): string =>
  list.map((s) => `${s.variety.name[lang]} (${SHORT_SOURCE[s.variety.source][lang]})`).join(', ');

/**
 * The haor caution: no released Boro variety tolerates the early flash flood;
 * the usual advice is a Boro crop that ripens before it. Only for haor
 * upazilas in the Boro season.
 */
export const haorBoroNote = (kind: string | undefined, season: VarietySeason | null): Bilingual | null =>
  kind === 'haor' && season === 'boro'
    ? {
        bn: 'হাওরে আগাম বন্যার আগে ধান কাটতে আগাম পাকে এমন বোরো জাত বেছে নিন; কোন জাত, তা উপজেলা কৃষি অফিস থেকে জেনে নিন।',
        en: 'In the haor, choose a Boro variety that ripens before the early flash flood; ask the upazila agriculture office which one.',
      }
    : null;

/**
 * The one line under the "when did you plant?" prompt:
 * "আপনার এলাকার জন্য সহনশীল জাত: ব্রি ধান৬৭ (ব্রি), ...". Null when nothing fits.
 */
export const sowingPromptVarietyLine = (
  input: { crop: string | null | undefined; risks: StressType[]; month?: number | null },
  lang: Lang
): string | null => {
  const list = varietiesFor(input);
  if (!list.length) return null;
  const names = varietyNamesLine(list, lang);
  return lang === 'bn' ? `আপনার এলাকার জন্য সহনশীল জাত: ${names}` : `Resilient varieties for your area: ${names}`;
};
