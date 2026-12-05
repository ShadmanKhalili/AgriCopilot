/**
 * What to plant and when: sowing months, how a crop copes with the stresses
 * of a district, how it likes the soil, and which crops are relatives.
 *
 * GENERAL GUIDANCE PENDING AGRONOMIST REVIEW. These are widely known Bangladesh
 * cropping seasons (Rabi, Boro, Aus/jute, Aman, Kharif vegetables) written from
 * general BARI / BRRI / DAE practice, like the stage calendars in
 * `cropCalendars.ts`. Real timing varies by variety, district and weather.
 *
 * Rules for editing this file:
 * - Only crops the app already has typical figures (`cropBenchmarks.ts`) or a
 *   stage calendar (`cropCalendars.ts`) for are listed. Wheat and lentil are
 *   left out until they have both.
 * - A tolerance or soil fit that is not clearly known is LEFT OUT. The advice
 *   then simply has no reason for it; nothing is guessed.
 * - Crop keys are the profit calculator's keys (`paddy_boro`, `potato`, ...).
 * - "Sowing" means the first planting step: sowing, the seedbed or
 *   transplanting, whichever the farmer calls "starting the crop".
 */

import type { StressType } from '../utils/climateZones';

/** The soil words the advice understands (the farmer's own words map to these). */
export type SoilClass = 'loam' | 'clay' | 'sandy' | 'silt';
export const SOIL_CLASSES: SoilClass[] = ['loam', 'clay', 'sandy', 'silt'];

export const SOIL_LABELS: Record<SoilClass, { bn: string; en: string }> = {
  loam: { bn: 'দোআঁশ', en: 'loam' },
  clay: { bn: 'এঁটেল', en: 'clay' },
  sandy: { bn: 'বেলে', en: 'sandy' },
  silt: { bn: 'পলি', en: 'silty' },
};

export type Tolerance = 'good' | 'poor';
export type SoilFit = 'good' | 'ok' | 'poor';

/** Crops of one family share diseases and pests, so they should not follow each other. */
export type RotationFamily = 'rice' | 'nightshade' | 'onion' | 'maize' | 'mustard' | 'jute';

export const ROTATION_FAMILIES: Record<
  RotationFamily,
  { bn: string; en: string; tipBn: string; tipEn: string }
> = {
  rice: {
    bn: 'ধান',
    en: 'rice',
    tipBn: 'ধানের পর ডাল বা সরিষা দিলে মাটি ভালো থাকে।',
    tipEn: 'A pulse or mustard between rice crops keeps the soil healthy.',
  },
  nightshade: {
    bn: 'আলু-টমেটো-বেগুন-মরিচ',
    en: 'potato, tomato, brinjal and chilli',
    tipBn: 'আলু, টমেটো, বেগুন ও মরিচ একই পরিবারের। পরপর লাগালে রোগ-পোকা বাড়ে।',
    tipEn: 'Potato, tomato, brinjal and chilli are relatives. Planting them one after another builds up disease and pests.',
  },
  onion: {
    bn: 'পেঁয়াজ',
    en: 'onion',
    tipBn: 'পেঁয়াজের পর পেঁয়াজ লাগালে রোগ-পোকা বাড়ে।',
    tipEn: 'Onion after onion builds up disease and pests.',
  },
  maize: {
    bn: 'ভুট্টা',
    en: 'maize',
    tipBn: 'ভুট্টার পর ভুট্টা লাগালে মাটির সার কমে ও পোকা বাড়ে।',
    tipEn: 'Maize after maize drains the soil and builds up pests.',
  },
  mustard: {
    bn: 'সরিষা',
    en: 'mustard',
    tipBn: 'সরিষার পর সরিষা লাগালে রোগ-পোকা বাড়ে।',
    tipEn: 'Mustard after mustard builds up disease and pests.',
  },
  jute: {
    bn: 'পাট',
    en: 'jute',
    tipBn: 'পাটের পর পাট লাগালে রোগ-পোকা বাড়ে।',
    tipEn: 'Jute after jute builds up disease and pests.',
  },
};

export interface PlantingGuideEntry {
  /** Names as the screens show them (the same short names as the profit calculator). */
  nameBn: string;
  nameEn: string;
  emoji: string;
  /** Months (1 = January) in which the crop can be started. */
  sowMonths: number[];
  /** The best of those months. A sowing month that is not in here is early or late. */
  bestMonths: number[];
  /** How the crop copes with a district's stress. Missing = not clearly known. */
  tolerance: Partial<Record<StressType, Tolerance>>;
  /** How well the crop does on each soil. Missing = not clearly known. */
  soil: Partial<Record<SoilClass, SoilFit>>;
  family: RotationFamily;
}

export const PLANTING_GUIDE: Record<string, PlantingGuideEntry> = {
  // Boro: seedbed Nov-Dec, transplanting Dec-Feb. Irrigated, so drought is
  // handled by irrigation and left out; the dry season raises salinity and a
  // cold wave hurts young seedlings in the north.
  paddy_boro: {
    nameBn: 'বোরো ধান',
    nameEn: 'Boro rice',
    emoji: '🌾',
    sowMonths: [11, 12, 1, 2],
    bestMonths: [12, 1],
    tolerance: { salinity: 'poor', cold: 'poor' },
    soil: { loam: 'good', clay: 'good', silt: 'good', sandy: 'poor' },
    family: 'rice',
  },
  // Transplanted Aman: seedbed June, transplanting July-August. Grown in the
  // rains, so standing water and the washed-out salt suit it; dry spells hurt.
  paddy_aman: {
    nameBn: 'আমন ধান',
    nameEn: 'Aman rice',
    emoji: '🌱',
    sowMonths: [6, 7, 8],
    bestMonths: [7, 8],
    tolerance: { flood: 'good', salinity: 'good', drought: 'poor' },
    soil: { loam: 'good', clay: 'good', silt: 'good', sandy: 'poor' },
    family: 'rice',
  },
  // Rabi potato: planting from October, best in November, late in December.
  potato: {
    nameBn: 'আলু',
    nameEn: 'Potato',
    emoji: '🥔',
    sowMonths: [10, 11, 12],
    bestMonths: [11],
    tolerance: { salinity: 'poor', drought: 'poor', cold: 'good' },
    soil: { loam: 'good', silt: 'good', sandy: 'ok', clay: 'poor' },
    family: 'nightshade',
  },
  // Winter tomato: seedlings from September, transplanting October-November.
  tomato: {
    nameBn: 'টমেটো',
    nameEn: 'Tomato',
    emoji: '🍅',
    sowMonths: [9, 10, 11, 12],
    bestMonths: [10, 11],
    tolerance: { salinity: 'poor', cold: 'poor' },
    soil: { loam: 'good', silt: 'good', sandy: 'ok', clay: 'ok' },
    family: 'nightshade',
  },
  // Rabi onion: seedbed October-November, transplanting November-December.
  onion: {
    nameBn: 'পেঁয়াজ',
    nameEn: 'Onion',
    emoji: '🧅',
    sowMonths: [10, 11, 12],
    bestMonths: [11, 12],
    tolerance: { salinity: 'poor', cold: 'good' },
    soil: { loam: 'good', silt: 'good', sandy: 'ok', clay: 'poor' },
    family: 'onion',
  },
  // Winter brinjal (seedbed Aug-Oct, transplant Sep-Nov) and the spring crop
  // (Jan-Feb). Growth stops in a cold wave.
  brinjal: {
    nameBn: 'বেগুন',
    nameEn: 'Brinjal',
    emoji: '🍆',
    sowMonths: [9, 10, 11, 1, 2],
    bestMonths: [10, 11, 2],
    tolerance: { salinity: 'poor', cold: 'poor' },
    soil: { loam: 'good', silt: 'good', clay: 'ok', sandy: 'ok' },
    family: 'nightshade',
  },
  // Chilli: Rabi (seedbed Oct-Nov) and the rainy-season crop (June-July).
  chili: {
    nameBn: 'মরিচ',
    nameEn: 'Chilli',
    emoji: '🌶️',
    sowMonths: [10, 11, 12, 6, 7],
    bestMonths: [10, 11, 6, 7],
    tolerance: { salinity: 'poor', cold: 'poor' },
    soil: { loam: 'good', silt: 'good', sandy: 'ok', clay: 'poor' },
    family: 'nightshade',
  },
  // Hybrid maize: Rabi sowing mid-November to December, the spring crop in
  // February-March.
  maize: {
    nameBn: 'ভুট্টা',
    nameEn: 'Maize',
    emoji: '🌽',
    sowMonths: [10, 11, 12, 1, 2, 3],
    bestMonths: [11, 12],
    tolerance: { salinity: 'poor', drought: 'poor' },
    soil: { loam: 'good', silt: 'good', clay: 'ok', sandy: 'ok' },
    family: 'maize',
  },
  // Mustard: sown October-November, the last sowings in December. Has a
  // calendar but no typical cost figures yet, so it gets no price reason.
  mustard: {
    nameBn: 'সরিষা',
    nameEn: 'Mustard',
    emoji: '🌼',
    sowMonths: [10, 11, 12],
    bestMonths: [10, 11],
    tolerance: { salinity: 'good', drought: 'good', cold: 'good' },
    soil: { loam: 'good', silt: 'good', sandy: 'ok', clay: 'ok' },
    family: 'mustard',
  },
  // Jute: sown March-May, best from mid-March to mid-April. Has a calendar but
  // no typical cost figures yet, so it gets no price reason.
  jute: {
    nameBn: 'পাট',
    nameEn: 'Jute',
    emoji: '🌿',
    sowMonths: [3, 4, 5],
    bestMonths: [3, 4],
    tolerance: { flood: 'good', salinity: 'poor', drought: 'poor' },
    soil: { loam: 'good', silt: 'good', clay: 'ok', sandy: 'poor' },
    family: 'jute',
  },
};

/** The crop keys in the order the guide lists them (used to break ties). */
export const PLANTING_GUIDE_KEYS = Object.keys(PLANTING_GUIDE);
