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
  'এক|দুই|আ(?:ড়|ড\u09bc)াই|দে(?:ড়|ড\u09bc)|তিন|চার|পাঁচ|ছ(?:য়|য\u09bc)|সাত|আট|ন(?:য়|য\u09bc)|দশ|এগারো|বারো|পনেরো|ষোলো|বিশ|পঁচিশ|ত্রিশ|তিরিশ|চল্লিশ|পঞ্চাশ|ষাট|সত্তর|আশি|নব্বই|আধা|হাফ|' +
  'one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty|half(?:\\s+an?)?|an?';
const NUM = `(?:${DIGITS}|(?:${WORDS})(?:\\s*(?:শো|শত|শ|hundred))?)`;
const START = '(?<![\\p{L}\\p{M}\\p{N}.,])';
const END = '(?![\\p{L}\\p{M}\\p{N}])';
const RANGE = `${START}${NUM}(?:\\s*(?:-|–|—|~|থেকে|বা|to|or)\\s*${NUM})?`;
const SMALL_UNIT =
  '(?:মিলি\\s*লিটার|মি[.ঃ:]?\\s*লি[.ঃ:]?|মিলি|এম\\.?\\s*এল\\.?|মি[.ঃ:]?\\s*গ্রা[.ঃ:]?|মিলি\\s*গ্রাম|গ্রাম|গ্রা\\.?|সি\\.?\\s*সি\\.?|পিপিএম|(?:চা|টেবিল)?\\s*-?\\s*চামচ|ছিপি|' +
  'millilit(?:re|er)s?|ml|milligrams?|mg|grams?|gms?|g|cc|ppm|(?:tea|table)?\\s*-?\\s*spoon(?:ful)?s?|tsp|tbsp|cap(?:ful)?s?)';
const SUFFIX = '(?:ের|ে|র)?(?:\\s*(?:করে|হারে|পরিমাণে|পরিমাণ))?';

// The weight of a seed or a fruit ("৫ গ্রাম ওজনের") is not a dose.
const SMALL_DOSE = new RegExp(`${RANGE}\\s*-?\\s*${SMALL_UNIT}${SUFFIX}${END}(?!\\s*(?:ওজন|weight))`, 'giu');
const KILOS = new RegExp(`${RANGE}\\s*-?\\s*(?:কেজি|কিলোগ্রাম|কিলো|kilograms?|kilos?|kgs?)${SUFFIX}${END}`, 'giu');
const LITRES = new RegExp(`${RANGE}\\s*(?:লিটার|lit(?:re|er)s?|l)(?:ের|ে|র)?${END}(?!\\s*(?:পানি|জল|of\\s+(?:clean\\s+)?water|water|tank|ট্যাংক|sprayer))`, 'giu');
const STRENGTH = new RegExp(`${RANGE}\\s*(?:%|শতাংশ|percent)\\s*(দ্রবণ|হারে|ঘনত্ব|solution|concentration|spray)`, 'giu');
// "2% urea": a share of a leaf ("৩০% দাগ") is not a dose, so only things that are mixed into water count.
const MIXED = new RegExp(
  `${RANGE}\\s*(?:%|শতাংশ|percent)\\s*(?=(?:ইউরিয়া|ইউরিয\u09bcা|পটাশ|এমওপি|বোরন|বোরিক|জিংক|দস্তা|লবণ|নিম|সাবান|কপার|সালফার|গন্ধক|বোর্দো|ম্যানকোজেব|` +
    `urea|potash|mop|boron|boric|zinc|salt|neem|soap|copper|sul(?:f|ph)ur|bordeaux|mancozeb)${SUFFIX})`,
  'giu'
);
// "1:500", "1:1:100". A clock time never has three digits after the colon.
const RATIO = /(?<![\p{N}:.,T])[0-9০-৯]{1,3}\s*:\s*(?:[0-9০-৯]{1,3}\s*:\s*[0-9০-৯]{2,4}|[0-9০-৯]{3,5})(?![\p{N}:])/gu;
const PACKS = new RegExp(
  `${RANGE}\\s*(?:টি|টা)?\\s*-?\\s*(?:মুখ|মুখা|কর্ক|ক্যাপ|মুটকি|ঢাকনা|ট্যাবলেট|বড়ি|বড\u09bcি|প্যাকেট|পুরিয়া|পুরিয\u09bcা|tablets?|sachets?|packets?)${SUFFIX}${END}`,
  'giu'
);
const DAYS = new RegExp(`${RANGE}\\s*-?\\s*(?:দিন|সপ্তাহ|days?|weeks?)(?:ের|ে)?${END}`, 'giu');
/** "PHI is 14": the number alone. */
const PHI_NUMBER = new RegExp(`((?<![a-z])(?:phi|pre-?\\s*harvest\\s+interval)(?![a-z])\\s*(?:is|of|:|=|হলো|হল)?\\s*)${NUM}${END}(?!\\s*-?\\s*(?:দিন|সপ্তাহ|days?|weeks?))`, 'giu');

const AREA =
  /(?:প্রতি|per|for\s+(?:each|every|a|one)|each|every|\/|@)\s*(?:এক\s*|a\s+)?(?:বিঘা|শতক|শতাংশ|একর|হেক্টর|কাঠা|গাছ|গর্ত|bigha|decimal|acre|hectare|ha\b|katha|plant|tree|pit)|(?:বিঘা|শতক|শতাংশ|একর|হেক্টর|কাঠা|গাছ)\s*(?:প্রতি|তে)|একরে|শতকে|হেক্টরে|কাঠায়|কাঠায|বিঘায়|বিঘায/iu;
/**
 * The sentence tells the farmer to use something. "দিন" is also "day" ("৭ দিন পর", "তিন দিন") and "pay" ("২০ টাকা দিন").
 */
const ORDER = new RegExp(
  `(?<!(?:${NUM}|টাকা|দিন|কয়েক|কয\u09bcেক|কত|প্রতি|সারা|লিখে|বাদ|জানিয়ে|জানিয\u09bcে)\\s*)(?<![\\p{L}\\p{M}])দিন(?![\\p{L}\\p{M}])(?!\\s*(?:পর|আগে|ধরে|পর্যন্ত|বাকি|দিন))|` +
    `(?<![\\p{L}\\p{M}])(?:দেবেন|দিবেন|দিতে\\s+হবে|মেশা|মিশা|মিশি|ছিটা|ছিটি|ঢাল|গুল|প্রয়োগ|প্রয\u09bcোগ|ব্যবহার\\s+কর)|` +
    `\\b(?:apply|use|mix|add|(?<!(?:can|may|will|would|could|might|does|did)\\s)give|put|spray|spread|broadcast|dissolve|pour|top[- ]?dress)\\b`,
  'iu'
);
/** Said of fertiliser these are orders too; of a harvest they are not ("রোদে ছড়ান", "সেচ দিলে ৯০০ কেজি হয়"). */
const SPREAD = /(?<![\p{L}\p{M}])(?:দিলে|ছ(?:ড়|ড\u09bc)(?:ান|াবেন|ি))/iu;
const FERTILISER =
  /(?<![\p{L}\p{M}])(?:সার(?![\p{L}\p{M}])|সারের|ইউরিয়া|ইউরিয\u09bcা|টিএসপি|ডিএপি|এমওপি|পটাশ|জিপসাম|জিংক(?!\s*(?:সমৃদ্ধ\s*)?(?:ধান|চাল)(?![\p{L}\p{M}])(?!\s*(?:গাছ|ক্ষেত|খেত|জমি)))|দস্তা|বোরন|চুন)|\b(?:fertili[sz]ers?|urea|tsp|dap|mop|potash|gypsum|zinc(?!\s*(?:rice|paddy))|boron|lime)\b/iu;
/** Seed, or something bought, sold or written down: its weight is a fact, not a dose. */
const SEED = /বীজ|চারা|seed/iu;
const NOTED = /কিন|কেনা|বিক্রি|দাম|খরচ|খাতা|লিখ|লেখা|bought|buy|sold|sell|price|cost|record|note/iu;
/** A purchase, a sale or something already done; a bare "খরচ" beside an amount for one bigha is still advice. */
const RECORDED = /কিনেছ|কিনল|কেনা|বিক্রি|খাতা|লিখ|দিয়েছ|দিয\u09bcেছ|bought|sold|record|noted|(?:you|was|were)\s+(?:used|applied|gave)/iu;
/** "৯০০ কেজি ফলন", "yield of 900 kg". */
const YIELD_AFTER = /^\s*(?:পর্যন্ত\s*)?(?:ফলন|উৎপাদন|yield|harvest)/iu;
const YIELD_BEFORE = /(?:ফলন|উৎপাদন|yields?|harvests?)(?:\s+(?:হবে|প্রায়|প্রায\u09bc|of|is|about|up\s+to))*\s*$/iu;
const WAIT = /phi|pre-?\s*harvest|before\s+harvest|harvest\s+interval|অপেক্ষ|তোলার\s+(?:আগে|বিরতি)|(?:তুল|তোল|কাট|সংগ্রহ|harvest|pick|eat|খাও|খাবেন)/iu;
/** "do not pick the crop for two weeks", unless it is about the weather or a crop that is not ripe. */
const NO_PICKING =
  /(?:তুলবেন|তুলবে|কাটবেন|কাটবে|খাবেন|খাওয়াবেন|খাওয\u09bcাবেন|বিক্রি\s*করবেন|সংগ্রহ\s*করবেন|(?:তোলা|কাটা|খাওয়া|খাওয\u09bcা|বিক্রি\s*করা)\s*যাবে)\s*না(?![\p{L}\p{M}])|(?:do\s+not|don'?t|never)\s+(?:harvest|pick|eat|sell)/iu;
/** Days that food or a harvest was kept ("বাসি খাবার ১ দিন পর খাবেন না") have nothing to do with a label. */
const KEPT = /বাসি|পুরোনো|পুরনো|পুরানো|রেখে|ভেজা|stale|leftover|stored|days?\s+old/iu;
const NOT_ABOUT_MEDICINE = /বৃষ্টি|ঝড়|ঝড\u09bc|বন্যা|পাক|rain|storm|flood|ripe/iu;
/** "you sprayed 3 days ago": a day that has passed is a fact. */
const PASSED = /করেছ|দিয়েছ|দিয\u09bcেছ|হয়েছ|হয\u09bcেছ|ছিটিয়েছ|ছিটিয\u09bcেছ/u;
/** Stop or wait some days before the harvest, and it is not about water. */
const STOP_BEFORE = /(?:আগে|আগ\s+থেকে|before).*(?:বন্ধ|অপেক্ষ|stop|wait|last)|(?:বন্ধ|অপেক্ষ|stop|wait|last).*(?:আগে|আগ\s+থেকে|before)/iu;
const WATER = /সেচ|পানি|জল|irrigat|water|drain/iu;
const MONEY = /টাকা|৳|taka|\btk\b|\bbdt\b/iu;
const POWDER = /মেশ|মিশ|গুল|গুদাম|গ্যাস|mix|dissolv|fumig|store/iu;
const NOT_MEDICINE = /বীজ|ফাঁদ|seed|trap/iu;
const SPRAY = /স্প্রে|ওষুধ|ঔষধ|কীটনাশক|ছত্রাকনাশক|প্রয়োগ|প্রয\u09bcোগ|phi|spray|pesticide|fungicide|insecticide|appl(?:y|ication)/iu;

const isBangla = (text: string) => /[\u0980-\u09ff]/.test(text);

/** The text before and after a match, from what `replace` hands its callback. */
const around = (found: string, rest: unknown[]): [string, string] => {
  const at = rest[rest.length - 2] as number;
  const whole = rest[rest.length - 1] as string;
  return [whole.slice(0, at), whole.slice(at + found.length)];
};

/** The same text with every medicine or fertiliser amount replaced by "as the label says". */
export function withoutDoses(text: string): string {
  if (!text) return text;
  const aboutSpray = SPRAY.test(text);
  // Split into sentences, never inside "2.5" or "মি.লি.".
  return text
    .split(/([।!?\n]+|(?<!মি|লি|গ্রা|এম|সি)\.(?![0-9০-৯]))/)
    .map((part) => {
      if (part.length < 3) return part;
      const bn = isBangla(part);
      const label = bn ? 'লেবেলে লেখা মাত্রায়' : 'the amount on the label';
      const order = ORDER.test(part);
      // "১০০ গ্রাম ২০ টাকা" is a price, not a dose.
      if (MONEY.test(part) && !SPRAY.test(part) && !order) return part;
      let out = part
        .replace(SMALL_DOSE, label)
        .replace(STRENGTH, (_m, what: string) => (bn ? `লেবেলে লেখা মাত্রার ${what === 'হারে' ? 'হিসাবে' : what}` : `${what} at the strength on the label`))
        .replace(MIXED, bn ? 'লেবেলে লেখা মাত্রায় ' : 'the label strength of ')
        .replace(RATIO, bn ? 'লেবেলে লেখা অনুপাত' : 'the ratio on the label')
        .replace(PHI_NUMBER, `$1${bn ? 'লেবেলে লেখা দিন' : 'the days on the label'}`);
      if ((SPRAY.test(part) || POWDER.test(part)) && !NOT_MEDICINE.test(part)) out = out.replace(PACKS, label);
      // Kilos are a dose when the farmer is told to give them; "৩ কেজি পর্যন্ত হয়" is a harvest.
      const fertiliser = FERTILISER.test(part);
      const area = AREA.test(part);
      const dose = fertiliser ? ((order || SPREAD.test(part)) && (area || !NOTED.test(part))) || (area && !RECORDED.test(part)) : area && order && !SEED.test(part);
      if (dose) {
        const officer = bn ? 'কৃষি কর্মকর্তার বলা পরিমাণে' : 'the amount your agriculture officer advises';
        out = out
          .replace(KILOS, (found: string, ...rest: unknown[]) => {
            const [before, after] = around(found, rest);
            return YIELD_AFTER.test(after) || YIELD_BEFORE.test(before) ? found : officer;
          })
          .replace(LITRES, label);
      }
      const waiting =
        (WAIT.test(part) && (SPRAY.test(part) || (STOP_BEFORE.test(part) && !WATER.test(part)))) ||
        (NO_PICKING.test(part) && !NOT_ABOUT_MEDICINE.test(part) && (aboutSpray || !KEPT.test(part)));
      if (waiting) {
        out = out.replace(DAYS, (found: string, ...rest: unknown[]) => {
          const clause = around(found, rest)[1].split(/[,;]/)[0];
          const passed = /^\s*ago/iu.test(clause) || (/^\s*আগে/u.test(clause) && PASSED.test(clause));
          return passed ? found : bn ? 'লেবেলে লেখা দিন' : 'the days on the label';
        });
      }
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
