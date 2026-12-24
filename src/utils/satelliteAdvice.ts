/**
 * What a satellite reading may, and may not, tell a farmer.
 *
 * One reading covers a square about 200 m wide, which is many plots in
 * Bangladesh. It can say how green the place looks from above. It cannot say
 * why, so nothing here names a disease, asks for fertiliser or decides on
 * irrigation: the strongest message is "go and look at your field".
 */
import type { Language } from './translations';

export type CropStage = 'empty' | 'young' | 'growing' | 'flowering' | 'ripe';
export type GreenBand = 'dense' | 'medium' | 'thin' | 'bare';
export type WetBand = 'high' | 'medium' | 'low';
/** `look` asks the farmer to visit the field; it is not an alarm. */
export type AdviceTone = 'fine' | 'neutral' | 'look';

type Words = Record<Language, string>;

export const CROP_STAGES: { id: CropStage; label: Words }[] = [
  { id: 'empty', label: { bn: 'জমি খালি বা বীজতলা', en: 'Empty field or seedbed' } },
  { id: 'young', label: { bn: 'নতুন লাগানো চারা', en: 'Newly planted' } },
  { id: 'growing', label: { bn: 'ফসল বাড়ছে', en: 'Growing' } },
  { id: 'flowering', label: { bn: 'ফুল বা শিষ এসেছে', en: 'Flowering or heading' } },
  { id: 'ripe', label: { bn: 'পাকছে বা কাটার সময়', en: 'Ripening or harvest' } },
];

export const greenBand = (ndvi: number): GreenBand =>
  ndvi > 0.6 ? 'dense' : ndvi > 0.3 ? 'medium' : ndvi > 0.1 ? 'thin' : 'bare';

export const wetBand = (ndmi: number): WetBand => (ndmi > 0.4 ? 'high' : ndmi > 0 ? 'medium' : 'low');

export const GREEN_LABEL: Record<GreenBand, Words> = {
  dense: { bn: 'ঘন সবুজ', en: 'Dense green' },
  medium: { bn: 'মাঝারি সবুজ', en: 'Medium green' },
  thin: { bn: 'পাতলা সবুজ', en: 'Thin green' },
  bare: { bn: 'সবুজ প্রায় নেই', en: 'Almost no green' },
};

export const WET_LABEL: Record<WetBand, Words> = {
  high: { bn: 'বেশি ভেজা ভাব', en: 'Looks quite wet' },
  medium: { bn: 'মাঝারি ভেজা ভাব', en: 'Medium wetness' },
  low: { bn: 'কম ভেজা ভাব', en: 'Looks fairly dry' },
};

interface StageAdvice {
  tone: AdviceTone;
  text: Words;
}

const CHOOSE_STAGE: StageAdvice = {
  tone: 'neutral',
  text: {
    bn: 'একটি বেছে নিন। তাহলে এই ছবির মানে বোঝা সহজ হবে।',
    en: 'Choose one. It makes this picture easier to understand.',
  },
};

const TOO_THIN: StageAdvice = {
  tone: 'look',
  text: {
    bn: 'এই সময়ের ফসলের জন্য সবুজ কম দেখাচ্ছে। ছবিতে রাস্তা, পানি বা পাশের জমিও থাকতে পারে, তাই জমিতে গিয়ে দেখে নিন।',
    en: 'This looks less green than a crop at this stage often does. The picture may include a road, water or other plots, so go and look at your field.',
  },
};

const CANNOT_TELL: StageAdvice = {
  tone: 'neutral',
  text: {
    bn: 'এই সময়ে মাঝারি সবুজ স্বাভাবিক হতে পারে। শুধু এই ছবি দেখে ফসল ভালো না খারাপ, তা বলা যায় না।',
    en: 'Medium green can be normal at this stage. This picture alone cannot say whether the crop is doing well or badly.',
  },
};

const LOOKS_GOOD: StageAdvice = {
  tone: 'fine',
  text: {
    bn: 'এই সময়ে এমন ঘন সবুজ ভালো লক্ষণ। তবু ছবিতে সব সমস্যা ধরা পড়ে না, তাই নিয়মিত জমি দেখুন।',
    en: 'Dense green like this is a good sign at this stage. A picture does not show every problem, so keep checking your field.',
  },
};

/** What the greenness means at the stage the farmer chose. */
export const stageAdvice = (band: GreenBand, stage: CropStage | null): StageAdvice => {
  const low = band === 'thin' || band === 'bare';
  switch (stage) {
    case 'empty':
      return low
        ? {
            tone: 'fine',
            text: {
              bn: 'খালি জমি বা বীজতলা ওপর থেকে এমনই দেখায়।',
              en: 'An empty field or seedbed looks like this from above.',
            },
          }
        : {
            tone: 'neutral',
            text: {
              bn: 'জমি খালি হলে এই সবুজ আগাছা, গাছপালা বা পাশের জমির হতে পারে।',
              en: 'If your field is empty, this green may be weeds, trees or the plots next to it.',
            },
          };
    case 'young':
      return band === 'dense'
        ? {
            tone: 'neutral',
            text: {
              bn: 'নতুন চারার তুলনায় সবুজ বেশি দেখাচ্ছে। এটি আগাছা, গাছপালা বা পাশের জমির হতে পারে।',
              en: 'This is greener than new seedlings usually look. It may be weeds, trees or the plots next to it.',
            },
          }
        : {
            tone: 'fine',
            text: {
              bn: 'নতুন লাগানো চারা ওপর থেকে পাতলা দেখায়। এটি স্বাভাবিক।',
              en: 'Newly planted seedlings look thin from above. This is normal.',
            },
          };
    case 'growing':
    case 'flowering':
      return low ? TOO_THIN : band === 'medium' ? CANNOT_TELL : LOOKS_GOOD;
    case 'ripe':
      return band === 'dense'
        ? {
            tone: 'neutral',
            text: {
              bn: 'ছবিতে এখনও বেশ সবুজ। ফসল পেকেছে কি না, জমিতে দেখে বুঝুন।',
              en: 'It still looks quite green. Check in the field whether the crop is ripe.',
            },
          }
        : {
            tone: 'fine',
            text: {
              bn: 'ফসল পাকার সময় সবুজ কমে যায়। এটি স্বাভাবিক।',
              en: 'Green fades as a crop ripens. This is normal.',
            },
          };
    default:
      return CHOOSE_STAGE;
  }
};

/** The same for every reading: wetness seen from space never decides irrigation. */
export const WET_NOTE: Words = {
  bn: 'সেচ লাগবে কি না, এই ছবি থেকে বলা যায় না। মাটি আর জমির পানি নিজে দেখে ঠিক করুন।',
  en: 'This picture cannot tell you whether to irrigate. Check the soil and the water in your field yourself.',
};

/** What to look at in the field. An empty field has no leaves to check. */
export const fieldChecks = (stage: CropStage | null): Words[] => {
  const soil: Words = {
    bn: 'মাটি কতটা ভেজা, জমিতে পানি আছে কি না',
    en: 'How wet the soil is, and whether water is standing in the field',
  };
  if (stage === 'empty') return [soil];
  return [
    soil,
    { bn: 'পাতা হলুদ বা বাদামি হচ্ছে কি না, দাগ আছে কি না', en: 'Whether leaves are turning yellow or brown, or have spots' },
    { bn: 'পাতার উল্টো পিঠে আর গাছের গোড়ায় পোকা আছে কি না', en: 'Insects under the leaves and at the base of the plants' },
    { bn: 'জমির কোনো এক দিকের ফসল অন্য দিকের চেয়ে দুর্বল কি না', en: 'Whether one side of the field is weaker than the rest' },
  ];
};

/** Why the server had no real reading, in words a farmer can act on. */
export const noReadingText = (reason: unknown): Words => {
  if (reason === 'no_clear_image') {
    return {
      bn: 'মেঘের কারণে গত ৩০ দিনে এই জায়গার পরিষ্কার ছবি পাওয়া যায়নি। কয়েক দিন পরে আবার চেষ্টা করুন।',
      en: 'Cloud has hidden this place for the last 30 days. Try again in a few days.',
    };
  }
  if (reason === 'busy') {
    return {
      bn: 'এখন অনেকে চেষ্টা করছেন। এক মিনিট পরে আবার চাপুন।',
      en: 'Many people are asking right now. Try again in a minute.',
    };
  }
  return {
    bn: 'স্যাটেলাইট সেবা এখন পাওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।',
    en: 'The satellite service is not available right now. Try again later.',
  };
};

/** A crop changes a lot in two weeks: an older picture must not be read as "now". */
export const OLD_IMAGE_DAYS = 14;

const dhakaToday = (now: Date): string => new Date(now.getTime() + 6 * 3_600_000).toISOString().slice(0, 10);

/** Whole days since the picture was taken, or null when its date is not known. */
export const imageAgeDays = (imageDate: string | null | undefined, now: Date = new Date()): number | null => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(String(imageDate ?? '')) ? Date.parse(`${imageDate}T00:00:00Z`) : NaN;
  return Number.isFinite(at) ? Math.max(0, Math.round((Date.parse(`${dhakaToday(now)}T00:00:00Z`) - at) / 86_400_000)) : null;
};

/** "ছবির তারিখ: ১০ ডিসেম্বর (১৪ দিন আগের)" */
export const imageDateText = (imageDate: string, lang: 'bn' | 'en', now: Date = new Date()): string => {
  const age = imageAgeDays(imageDate, now);
  if (age === null) return '';
  const day = new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${imageDate}T00:00:00Z`));
  if (lang === 'bn') return `ছবির তারিখ: ${day} (${age === 0 ? 'আজকের' : `${age.toLocaleString('bn-BD')} দিন আগের`})`;
  return `Picture taken: ${day} (${age === 0 ? 'today' : age === 1 ? '1 day ago' : `${age} days ago`})`;
};

/** Shown instead of the stage advice when the picture is old or has no date. */
export const OLD_IMAGE_ADVICE: StageAdvice = {
  tone: 'look',
  text: {
    bn: 'ছবিটি দুই সপ্তাহের বেশি আগের। এর মধ্যে ফসল বদলে গেছে, তাই এই ছবি দেখে কিছু ঠিক করবেন না। জমিতে গিয়ে দেখুন।',
    en: 'This picture is more than two weeks old. The crop has changed since then, so do not decide anything from it. Go and look at the field.',
  },
};
