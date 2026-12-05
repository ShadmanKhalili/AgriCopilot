/**
 * What the "কী লাগাবেন?" card needs besides the advice itself: turning what the
 * app already stores (seasons, the price bulletin, the soil map, the date) into
 * the inputs of `plantingAdvice`, the hints for what is missing, and the words
 * to read aloud. Pure: no React, no storage, no network.
 */

import { PLANTING_GUIDE_KEYS, type SoilClass } from '../../data/plantingGuide';
import type { OfficialBulletin } from '../../services/marketPrices';
import {
  monthName,
  soilClassFromTexture,
  type Bilingual,
  type Lang,
  type PastSeasonInput,
  type PlantingAdviceItem,
  type PriceInput,
} from '../../utils/plantingAdvice';
import { cropPriceFromBulletin } from '../../utils/marketPriceView';
import { isBenchmarkKey } from '../../utils/profitPlan';
import { isDay } from '../../../netlify/functions/_shared/farm-record-model';
import toBn from '../../utils/banglaNum';
import type { AreaRiskProfile } from '../../utils/climateZones';
import {
  haorBoroNote,
  varietiesFor,
  varietyCropFor,
  varietySeasonFor,
  type VarietySuggestion,
} from '../../utils/varietyAdvice';

/** The month (1-12) of a 'YYYY-MM-DD' day, or 0 for anything else. */
export const monthOfDay = (day: string): number => {
  if (!isDay(day)) return 0;
  const m = Number(day.slice(5, 7));
  return m >= 1 && m <= 12 ? m : 0;
};

/** The season fields this card reads. */
export interface SeasonForAdvice {
  id: string;
  crop: string;
  stage?: string;
  sowingDate?: string;
  harvestDate?: string;
  updatedAt: string;
}

/** Harvested the way the server decides it: stage 'harvested', or a real harvest day. */
const isHarvested = (s: SeasonForAdvice): boolean => s.stage === 'harvested' || isDay(s.harvestDate);

/**
 * The seasons whose costs and sales are worth loading to know the net: the
 * newest `max` harvested ones. `seasons` is newest first, as the service
 * returns them.
 */
export const seasonsNeedingTotals = <T extends SeasonForAdvice>(seasons: T[], max = 6): T[] =>
  seasons.filter(isHarvested).slice(0, Math.max(0, max));

/**
 * The farmer's seasons as the advice reads them. `netById` holds the net
 * (revenue minus costs) for the seasons that have one; a season with no entry
 * has no net figure. A harvested season with no harvest day is dated by when
 * it was last changed, which is enough to tell which season came last.
 */
export const pastSeasonsForAdvice = (
  seasons: SeasonForAdvice[],
  netById: Record<string, number | null | undefined>
): PastSeasonInput[] =>
  seasons
    .filter((s) => s && typeof s.crop === 'string' && s.crop)
    .map((s) => {
      const net = netById[s.id];
      const harvestDate = isDay(s.harvestDate)
        ? s.harvestDate
        : s.stage === 'harvested' && /^\d{4}-\d{2}-\d{2}/.test(s.updatedAt ?? '')
          ? s.updatedAt.slice(0, 10)
          : undefined;
      return {
        crop: s.crop,
        ...(typeof net === 'number' && Number.isFinite(net) ? { net } : {}),
        ...(harvestDate ? { harvestDate } : {}),
        ...(isDay(s.sowingDate) ? { sowingDate: s.sowingDate } : {}),
      };
    });

/**
 * Bulletin prices for the crops the guide knows. Only a line for the crop
 * itself counts: rice is not the price of paddy, so paddy gets none.
 */
export const bulletinPricesForAdvice = (
  bulletin: OfficialBulletin | null,
  crops: string[] = PLANTING_GUIDE_KEYS
): PriceInput[] => {
  const out: PriceInput[] = [];
  for (const crop of crops) {
    const state = cropPriceFromBulletin(bulletin, crop);
    if (state.kind === 'official') out.push({ crop, low: state.price.low, high: state.price.high });
  }
  return out;
};

/**
 * The soil class from a SoilGrids point answer (the `/api/soil-properties`
 * body asked for clay, sand and silt). SoilGrids gives g/kg and says by what to
 * divide (`d_factor`, 10) to get percent. Null when anything is missing.
 */
export const soilClassFromSoilGrids = (data: unknown): SoilClass | null => {
  const layers = (data as any)?.properties?.layers;
  if (!Array.isArray(layers)) return null;
  const percent = (name: string): number => {
    const layer = layers.find((l: any) => l?.name === name);
    const mean = layer?.depths?.[0]?.values?.mean;
    const factor = Number(layer?.unit_measure?.d_factor) || 10;
    return typeof mean === 'number' ? mean / factor : NaN;
  };
  return soilClassFromTexture({ clay: percent('clay'), sand: percent('sand'), silt: percent('silt') });
};

export interface AdviceHint {
  id: 'area' | 'soil';
  text: Bilingual;
  /** The button words; the button appears only when the screen can act on it. */
  action: Bilingual;
}

/** What the farmer can tell us to make the advice better. */
export const adviceHints = (known: { district: boolean; soil: boolean }): AdviceHint[] => {
  const hints: AdviceHint[] = [];
  if (!known.district) {
    hints.push({
      id: 'area',
      text: {
        bn: 'এলাকা ঠিক করলে বন্যা, খরা, লবণ আর শীতের ঝুঁকিও দেখানো যাবে।',
        en: 'Set your area and the risks of flood, drought, salt and cold will be shown too.',
      },
      action: { bn: 'এলাকা ঠিক করুন', en: 'Set my area' },
    });
  }
  if (!known.soil) {
    hints.push({
      id: 'soil',
      text: {
        bn: 'মাটির ধরন জানালে কোন ফসল আপনার মাটিতে ভালো হবে তা বলা যাবে।',
        en: 'Tell us your soil type and we can say which crop suits it.',
      },
      action: { bn: 'মাটির ধরন জানান', en: 'Add soil type' },
    });
  }
  return hints;
};

/** "ডিসেম্বর মাস · ঢাকা জেলা" / "December · Dhaka district"; the district part only when known. */
export const adviceSubtitle = (month: number, district: string | null, lang: Lang): string => {
  const m = monthName(month, lang);
  if (!m) return district ? (lang === 'bn' ? `${district} জেলা` : `${district} district`) : '';
  if (lang === 'bn') return district ? `${m} মাস · ${district} জেলা` : `${m} মাস`;
  return district ? `${m} · ${district} district` : m;
};

/** What the Listen button reads: each crop with its reasons. */
export const adviceSpeech = (items: PlantingAdviceItem[], month: number, lang: Lang): string => {
  const bn = lang === 'bn';
  if (!items.length) {
    return bn
      ? 'এই মাসে তালিকার কোনো ফসল লাগানোর ভালো সময় নয়।'
      : 'No crop on our list is in a good planting time this month.';
  }
  const head = bn ? `${monthName(month, 'bn')} মাসে এই ফসলগুলো লাগাতে পারেন।` : `Crops you can plant in ${monthName(month, 'en')}.`;
  const parts = items.map((item, i) => {
    const number = bn ? toBn(i + 1) : String(i + 1);
    const reasons = item.reasons.map((r) => r.text[lang].replace(/[.।]+$/, '')).join('. ');
    return `${number}. ${item.name[lang]}. ${reasons}.`;
  });
  return [head, ...parts].join(' ');
};

/** True when the profit calculator has typical figures for the crop, so "start a season" makes sense. */
export const canStartSeasonFor = (crop: string): boolean => isBenchmarkKey(crop);

/**
 * The climate-resilient varieties for one suggested crop in the farmer's
 * area, and the haor caution when it applies. Empty when the crop has no
 * tolerant varieties in the table or the area has no mapped risk.
 */
export const resilientVarietiesForAdvice = (
  crop: string,
  area: AreaRiskProfile,
  month: number
): { list: VarietySuggestion[]; note: Bilingual | null } => ({
  list: varietiesFor({ crop, risks: area.risks, month }),
  note: varietyCropFor(crop) ? haorBoroNote(area.kind, varietySeasonFor(crop, month)) : null,
});

/** The expand button: "সহনশীল জাত (৩টি)" / "Resilient varieties (3)". */
export const varietyToggleLabel = (count: number, lang: Lang): string =>
  lang === 'bn' ? `সহনশীল জাত (${toBn(count)}টি)` : `Resilient varieties (${count})`;
