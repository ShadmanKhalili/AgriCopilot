/**
 * What "day 1" of a crop is called, for the farmer and for the AI.
 *
 * The crop calendars count rice, tomato, onion, brinjal and chilli from the day
 * the seedlings go into the field. Asked for a "sowing date", a rice farmer gives
 * the seedbed day, 30 to 45 days earlier, and every fertiliser, drain and harvest
 * reminder then comes that much too early. So those crops are asked for the
 * transplanting day by name. Pure; used by the app and the server.
 */

const TRANSPLANTED = /^(?:paddy|rice|boro|aman|aus|tomato|onion|brinjal|eggplant|chil)/;

/** True when the crop's calendar starts on the day the seedlings are planted out. */
export const isTransplanted = (crop: string | null | undefined): boolean =>
  TRANSPLANTED.test(String(crop ?? '').trim().toLowerCase());

export interface PlantingWords {
  /** "চারা রোপণের তারিখ" */
  label: { bn: string; en: string };
  /** After the crop's name: "ধানের চারা কবে রোপণ করেছেন?" is built by the caller. */
  question: { bn: string; en: string };
  /** One line under the date box; empty when nothing can be mixed up. */
  hint: { bn: string; en: string };
}

const SEEDLING: PlantingWords = {
  label: { bn: 'চারা রোপণের তারিখ', en: 'Transplanting date' },
  question: { bn: 'চারা কবে জমিতে লাগিয়েছেন?', en: 'When did you transplant the seedlings?' },
  hint: { bn: 'বীজতলার দিন নয়, জমিতে চারা লাগানোর দিন দিন।', en: 'Give the day the seedlings went into the field, not the seedbed day.' },
};
const SEED: PlantingWords = {
  label: { bn: 'লাগানোর তারিখ', en: 'Planting date' },
  question: { bn: 'কবে লাগিয়েছেন?', en: 'When did you plant it?' },
  hint: { bn: '', en: '' },
};

export const plantingWords = (crop: string | null | undefined): PlantingWords => (isTransplanted(crop) ? SEEDLING : SEED);
