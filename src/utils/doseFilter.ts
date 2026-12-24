/**
 * Takes amounts of pesticide or fertiliser, and waiting days before harvest, out
 * of text an AI wrote.
 *
 * The prompts already forbid them, but a prompt is a request and not a lock: a
 * model that writes "2 g per litre" for the wrong product can cost a farmer the
 * crop, and a waiting time that is too short can poison whoever eats it. Only the
 * number goes; the sentence stays and points to the label. Pure.
 */

const DIGITS = '[0-9০-৯]+(?:[.,/][0-9০-৯]+)*';
// ড় and য় can be stored as one character or as two.
const WORDS =
  'এক|দুই|আ(?:ড়|ড\u09bc)াই|দে(?:ড়|ড\u09bc)|তিন|চার|পাঁচ|ছ(?:য়|য\u09bc)|সাত|আট|ন(?:য়|য\u09bc)|দশ|পনেরো|বিশ|পঁচিশ|পঞ্চাশ|একশ|আধা|হাফ|' +
  'one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|half(?:\\s+an?)?|an?';
const NUM = `(?:${DIGITS}|(?:${WORDS}))`;
const START = '(?<![\\p{L}\\p{M}\\p{N}.,])';
const END = '(?![\\p{L}\\p{M}\\p{N}])';
const RANGE = `${START}${NUM}(?:\\s*(?:-|–|—|~|থেকে|বা|to|or)\\s*${NUM})?`;
const SMALL_UNIT =
  '(?:মিলি\\s*লিটার|মি\\.?\\s*লি\\.?|মিলি|এম\\s*এল|মি\\.?\\s*গ্রা\\.?|মিলি\\s*গ্রাম|গ্রাম|গ্রা\\.?|সিসি|পিপিএম|(?:চা|টেবিল)?\\s*-?\\s*চামচ|ছিপি|' +
  'millilit(?:re|er)s?|ml|milligrams?|mg|grams?|gms?|g|cc|ppm|(?:tea|table)?\\s*-?\\s*spoon(?:ful)?s?|tsp|tbsp|cap(?:ful)?s?)';
const SUFFIX = '(?:ের|ে|র)?(?:\\s*(?:করে|হারে|পরিমাণে|পরিমাণ))?';

const SMALL_DOSE = new RegExp(`${RANGE}\\s*-?\\s*${SMALL_UNIT}${SUFFIX}${END}`, 'giu');
const KILOS = new RegExp(`${RANGE}\\s*-?\\s*(?:কেজি|কিলোগ্রাম|কিলো|kilograms?|kilos?|kgs?)${SUFFIX}${END}`, 'giu');
const LITRES = new RegExp(`${RANGE}\\s*(?:লিটার|lit(?:re|er)s?|l)(?:ের|ে|র)?${END}(?!\\s*(?:পানি|জল|of\\s+(?:clean\\s+)?water|water|tank|ট্যাংক|sprayer))`, 'giu');
const STRENGTH = new RegExp(`${RANGE}\\s*(?:%|শতাংশ|percent)\\s*(দ্রবণ|হারে|ঘনত্ব|solution|concentration|spray)`, 'giu');
const DAYS = new RegExp(`${RANGE}\\s*-?\\s*(?:দিন|days?)(?:ের|ে)?${END}`, 'giu');

const AREA =
  /(?:প্রতি|per|\/|@)\s*(?:এক\s*|a\s+)?(?:বিঘা|শতক|শতাংশ|একর|হেক্টর|কাঠা|গাছ|গর্ত|bigha|decimal|acre|hectare|ha\b|katha|plant|tree|pit)|(?:বিঘা|শতক|শতাংশ|একর|হেক্টর|কাঠা|গাছ)\s*(?:প্রতি|তে)|একরে|বিঘায়|বিঘায/iu;
const YIELD = /ফলন|উৎপাদন|বীজ|yield|harvested|seed/iu;
const WAIT = /phi|pre-?\s*harvest|before\s+harvest|harvest\s+interval|অপেক্ষ|তোলার\s+(?:আগে|বিরতি)|(?:তুল|তোল|কাট|সংগ্রহ|harvest|pick|eat|খাও|খাবেন)/iu;
const SPRAY = /স্প্রে|ওষুধ|ঔষধ|কীটনাশক|ছত্রাকনাশক|প্রয়োগ|প্রয\u09bcোগ|phi|spray|pesticide|fungicide|insecticide|appl(?:y|ication)/iu;

const isBangla = (text: string) => /[\u0980-\u09ff]/.test(text);

/** The same text with every medicine or fertiliser amount replaced by "as the label says". */
export function withoutDoses(text: string): string {
  if (!text) return text;
  // Split into sentences, never inside "2.5" or "মি.লি.".
  return text
    .split(/([।!?\n]+|(?<!মি|লি|গ্রা)\.(?![0-9০-৯]))/)
    .map((part) => {
      if (part.length < 3) return part;
      const bn = isBangla(part);
      const label = bn ? 'লেবেলে লেখা মাত্রায়' : 'the amount on the label';
      let out = part
        .replace(SMALL_DOSE, label)
        .replace(STRENGTH, (_m, what: string) => (bn ? `লেবেলে লেখা মাত্রার ${what === 'হারে' ? 'হিসাবে' : what}` : `${what} at the strength on the label`));
      if (AREA.test(part) && !YIELD.test(part)) {
        const officer = bn ? 'কৃষি কর্মকর্তার বলা পরিমাণে' : 'the amount your agriculture officer advises';
        out = out.replace(KILOS, officer).replace(LITRES, label);
      }
      if (WAIT.test(part) && SPRAY.test(part)) out = out.replace(DAYS, bn ? 'লেবেলে লেখা দিন' : 'the days on the label');
      return out;
    })
    .join('');
}

/** `withoutDoses` on every piece of text in an answer (nested lists and objects too). */
export function withoutDosesIn<T>(value: T): T {
  if (typeof value === 'string') return withoutDoses(value) as T;
  if (Array.isArray(value)) return value.map((item) => withoutDosesIn(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutDosesIn(item)])) as T;
  }
  return value;
}
