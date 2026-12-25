/**
 * Turns written marks into words before a phone reads them aloud.
 *
 * Screens write `৳৮০–৯০/কেজি`, `২৪ ডিসে` and `৩২°`. Phone voices skip such marks
 * or say them in different ways, and a farmer who only listens has nothing else
 * to go by. Only the wording changes here: never a number.
 */

type SpokenLang = 'bn' | 'en';

/** A number in either script, with thousands commas and a decimal part. */
const NUM = '[0-9০-৯](?:[0-9০-৯,]*[0-9০-৯])?(?:\\.[0-9০-৯]+)?';
const DIGIT = '[0-9০-৯]';
const BN_SCALE = '(?:\\s?(?:হাজার|লাখ|লক্ষ|কোটি))?';
const BN_UNITS = 'কেজি|মণ|মন|বিঘা|একর|শতক|শতাংশ|হেক্টর|কুইন্টাল|লিটার|বস্তা|টন|দিন|ঘণ্টা|ঘন্টা';
const EN_UNITS = 'kg|mon|maund|bigha|acre|decimal|hectare|litre|liter|bag|tonne|ton|day|hour';

const BN_MONTHS: Array<[RegExp, string]> = [
  ['জানু', 'জানুয়ারি'],
  ['ফেব্রু', 'ফেব্রুয়ারি'],
  ['সেপ্টে', 'সেপ্টেম্বর'],
  ['অক্টো', 'অক্টোবর'],
  ['নভে', 'নভেম্বর'],
  ['ডিসে', 'ডিসেম্বর'],
].map(([short, full]) => [new RegExp(`(${DIGIT}\\s)${short}(?![\\p{L}\\p{M}])`, 'gu'), `$1${full}`]);

/** The call centre's number is said digit by digit, as people say a phone number. */
const HELPLINE = new RegExp(`(?<!${DIGIT})(?:16123|১৬১২৩)(?!${DIGIT})`, 'g');

/**
 * `৳80`, `৳80–90`, `৳৫ হাজার/বিঘা`, `-৳500`, `৳-500`.
 * Groups: sign before, sign after, from, to, unit.
 */
const money = (scale: string, units: string, flags: string) =>
  new RegExp(
    `(?:(?<=^|[\\s:(=])([-−–])\\s?)?৳\\s?([-−])?(${NUM}${scale})(?:\\s?[-–—]\\s?৳?\\s?(${NUM}${scale}))?(?:\\s?/\\s?(${units})(?![\\p{L}\\p{M}]))?`,
    flags,
  );
const BN_MONEY = money(BN_SCALE, BN_UNITS, 'gu');
const EN_MONEY = money('', EN_UNITS, 'giu');

const DASH_RANGE = new RegExp(`(${DIGIT})\\s?–\\s?(?=${DIGIT})`, 'g');
/** `10-12`, but not a date, a phone number or a fertiliser grade such as 10-26-26. */
const HYPHEN_RANGE = new RegExp(`(?<![0-9০-৯\\-–.,])([1-9১-৯]${DIGIT}{0,2})-([1-9১-৯]${DIGIT}{0,2})(?![0-9০-৯]|[-–.,]${DIGIT})`, 'g');

const toBangla = (text: string): string => {
  let out = text.replace(BN_MONEY, (_all, before, after, from, to, unit) => {
    const amount = `${before || after ? 'মাইনাস ' : ''}${from}${to ? ` থেকে ${to}` : ''} টাকা`;
    return unit ? `প্রতি ${unit} ${amount}` : amount;
  });
  out = out.replace(/৳/g, 'টাকা');
  out = out.replace(DASH_RANGE, '$1 থেকে ').replace(HYPHEN_RANGE, '$1 থেকে $2');
  out = out.replace(/কি\.?মি\.?\s?\/\s?(?:ঘণ্টা|ঘন্টা|ঘ\.?)(?![\p{L}\p{M}])/gu, 'কিলোমিটার প্রতি ঘণ্টা');
  out = out.replace(/km\s?\/\s?h\b/gi, 'কিলোমিটার প্রতি ঘণ্টা');
  out = out.replace(/(?<![\p{L}\p{M}])মি\.?মি\.?(?![\p{L}\p{M}])/gu, 'মিলিমিটার');
  out = out.replace(/\s?°\s?(?:সেলসিয়াস|সেলসিয়াস|সে\.?|সি|C)?(?![\p{L}\p{M}])/gu, ' ডিগ্রি');
  out = out.replace(new RegExp(`(${DIGIT})\\s?%`, 'g'), '$1 শতাংশ');
  out = out.replace(new RegExp(`\\s?/\\s?(${BN_UNITS})(?![\\p{L}\\p{M}])`, 'gu'), ' প্রতি $1');
  for (const [short, full] of BN_MONTHS) out = out.replace(short, full);
  return out.replace(HELPLINE, 'এক ছয় এক দুই তিন');
};

const toEnglish = (text: string): string => {
  let out = text.replace(EN_MONEY, (_all, before, after, from, to, unit) =>
    `${before || after ? 'minus ' : ''}${from}${to ? ` to ${to}` : ''} taka${unit ? ` per ${unit}` : ''}`);
  out = out.replace(/৳/g, 'taka');
  out = out.replace(DASH_RANGE, '$1 to ').replace(HYPHEN_RANGE, '$1 to $2');
  out = out.replace(/\s?°\s?C?\b/g, ' degrees').replace(/\bkm\s?\/\s?h\b/gi, 'kilometres per hour');
  return out.replace(HELPLINE, '1 6 1 2 3');
};

/** The words to say for a piece of screen text (markdown marks already removed). */
export const spokenWords = (text: string, lang: SpokenLang): string => {
  const plain = text.replace(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}(?=\p{Extended_Pictographic})/gu, ' ').replace(/\s?·\s?/g, ', ');
  return (lang === 'bn' ? toBangla(plain) : toEnglish(plain)).replace(/\s+/g, ' ').trim();
};
