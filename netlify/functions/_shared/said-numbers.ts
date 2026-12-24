/**
 * The numbers in what a farmer typed or said: digits ("১,২০০", "৫ হাজার"),
 * words ("সোয়া দুই লাখ", "বায়ান্ন") and sums of both ("১ লাখ ২০ হাজার").
 *
 * It guards what the assistant may put on a money card, so it is strict: when a
 * word before "হাজার" is not understood, the number is left out (the assistant
 * then asks again) and never read as one thousand. Pure.
 */

/** Bangla digits as 0-9. */
export const asciiDigits = (s: string): string => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));

const nfc = (s: string) => s.normalize('NFC');

/** 1 to 99 in Bangla, in order, with the other common spellings. */
const BN_1_TO_99 = (
  'এক,দুই|দু,তিন,চার,পাঁচ|পাচ,ছয়|ছ,সাত,আট,নয়|ন,দশ,এগারো|এগার,বারো|বার,তেরো|তের,চৌদ্দ|চোদ্দ,পনেরো|পনের,ষোলো|ষোল,সতেরো|সতের,আঠারো|আঠার,উনিশ|ঊনিশ,বিশ|কুড়ি,' +
  'একুশ,বাইশ,তেইশ,চব্বিশ,পঁচিশ|পচিশ,ছাব্বিশ,সাতাশ,আটাশ|আঠাশ,ঊনত্রিশ|উনত্রিশ,ত্রিশ|তিরিশ,একত্রিশ,বত্রিশ,তেত্রিশ,চৌত্রিশ,পঁয়ত্রিশ|পয়ত্রিশ,ছত্রিশ,সাঁইত্রিশ|সাইত্রিশ,আটত্রিশ,ঊনচল্লিশ|উনচল্লিশ,' +
  'চল্লিশ,একচল্লিশ,বিয়াল্লিশ|বেয়াল্লিশ,তেতাল্লিশ,চুয়াল্লিশ,পঁয়তাল্লিশ|পয়তাল্লিশ,ছেচল্লিশ,সাতচল্লিশ,আটচল্লিশ,ঊনপঞ্চাশ|উনপঞ্চাশ,পঞ্চাশ,' +
  'একান্ন,বায়ান্ন|বাহান্ন,তিপ্পান্ন,চুয়ান্ন,পঞ্চান্ন,ছাপ্পান্ন,সাতান্ন,আটান্ন,ঊনষাট|উনষাট,ষাট,একষট্টি,বাষট্টি,তেষট্টি,চৌষট্টি,পঁয়ষট্টি|পয়ষট্টি,ছেষট্টি,সাতষট্টি,আটষট্টি,ঊনসত্তর|উনসত্তর,' +
  'সত্তর,একাত্তর,বাহাত্তর,তিয়াত্তর,চুয়াত্তর,পঁচাত্তর|পচাত্তর,ছিয়াত্তর,সাতাত্তর,আটাত্তর,ঊনআশি|উনআশি,আশি,একাশি,বিরাশি,তিরাশি,চুরাশি,পঁচাশি|পচাশি,ছিয়াশি,সাতাশি,আটাশি|অষ্টাশি,ঊননব্বই|উননব্বই,' +
  'নব্বই,একানব্বই,বিরানব্বই,তিরানব্বই,চুরানব্বই,পঁচানব্বই|পচানব্বই,ছিয়ানব্বই,সাতানব্বই,আটানব্বই,নিরানব্বই'
).split(',');

const BASES = new Map<string, number>();
BN_1_TO_99.forEach((spellings, i) => spellings.split('|').forEach((w) => BASES.set(nfc(w), i + 1)));
// "বার" (time, day), "ন" and "ছ" mean a number only before a hundred or thousand.
const NEEDS_SCALE = new Set(['বার', 'তের', 'ন', 'ছ', 'দু'].map(nfc));
for (const [w, v] of [['দেড়', 1.5], ['আড়াই', 2.5], ['আধা', 0.5]] as const) BASES.set(nfc(w), v);
('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen').split(' ')
  .forEach((w, i) => BASES.set(w, i + 1));
('twenty thirty forty fifty sixty seventy eighty ninety').split(' ').forEach((w, i) => BASES.set(w, (i + 2) * 10));

const SCALES = new Map<string, number>(
  ([
    ['হাজার', 1000], ['লাখ', 100_000], ['লক্ষ', 100_000], ['কোটি', 10_000_000], ['শত', 100], ['শো', 100], ['শ', 100],
    ['hundred', 100], ['thousand', 1000], ['lakh', 100_000], ['lakhs', 100_000], ['lac', 100_000], ['crore', 10_000_000],
  ] as Array<[string, number]>).map(([w, v]) => [nfc(w), v])
);
const SCALE_WORDS = [...SCALES.keys()].sort((a, b) => b.length - a.length);
/** "সাড়ে তিন" 3.5, "সোয়া তিন" 3.25, "পৌনে তিন" 2.75. */
const QUARTERS = new Map<string, number>(
  ([['সাড়ে', 0.5], ['সোয়া', 0.25], ['সওয়া', 0.25], ['পৌনে', -0.25]] as Array<[string, number]>).map(([w, v]) => [nfc(w), v])
);

const ENDINGS = ['টাকার', 'টাকা', 'টার', 'টির', 'টা', 'টি', 'ের', 'ে', 'র'].map(nfc);
const UNIT = /^(?:মণ|মন|কেজি|বিঘা|শতক|শতাংশ|একর|লিটার|বস্তা|হালি|ডজন|টি|টা(?!কা)|জন|দিন|kg|kilos?|mons?|maunds?|bighas?|decimals?|acres?|lit(?:re|er)s?|bags?|days?|people|pieces?)/;
/** Words after which a bare "হাজার" really is one thousand. */
const BEFORE_BARE = new Set(
  (
    'প্রায় মোট খরচ দাম দামে বিক্রি টাকা লাগছে লেগেছে গেছে গেল দিলাম দিয়েছি দিছি পেলাম পেয়েছি আরও আরো আর ও এবং মাত্র আজ কাল গতকাল সার বীজ চারা সেচ মজুরি শ্রমিক কামলা ওষুধ বিষ ভাড়া ' +
    'a an about around almost nearly paid spent cost for and only is was total'
  ).split(' ').map(nfc)
);

type Token =
  | { kind: 'num'; value: number; digits: boolean; english: boolean; needsScale: boolean }
  | { kind: 'scale'; value: number }
  | { kind: 'quarter'; value: number }
  | { kind: 'other'; text: string };

const known = (w: string): Token | null => {
  const base = BASES.get(w);
  if (base !== undefined) return { kind: 'num', value: base, digits: false, english: /^[a-z]/.test(w), needsScale: NEEDS_SCALE.has(w) };
  const scale = SCALES.get(w);
  if (scale !== undefined) return { kind: 'scale', value: scale };
  const quarter = QUARTERS.get(w);
  return quarter !== undefined ? { kind: 'quarter', value: quarter } : null;
};

/** One written word as tokens: "নয়শো" is nine + hundred, "হাজারের" is thousand. */
const wordTokens = (w: string): Token[] => {
  const whole = known(w);
  if (whole) return [whole];
  for (const scale of SCALE_WORDS) {
    if (w.length > scale.length && w.endsWith(scale) && BASES.has(w.slice(0, -scale.length))) {
      return [known(w.slice(0, -scale.length))!, known(scale)!];
    }
  }
  for (const ending of ENDINGS) {
    if (w.length <= ending.length || !w.endsWith(ending)) continue;
    const stem = w.slice(0, -ending.length);
    // "একটা", "একে" are "a", "him": not an amount.
    if (stem === 'এক' || NEEDS_SCALE.has(stem)) continue;
    const tokens = known(stem) ? [known(stem)!] : SCALE_WORDS.some((s) => stem.endsWith(s)) ? wordTokens(stem) : [];
    if (tokens.length > 0 && tokens.every((t) => t.kind === 'num' || t.kind === 'scale')) return tokens;
  }
  return [{ kind: 'other', text: w }];
};

const tokensOf = (text: string): Token[] => {
  const parts = text.match(/\d+(?:\.\d+)?|[\u0980-\u09ff]+|[a-z]+|\n|[^\s]/g) ?? [];
  return parts.flatMap((part, i): Token[] => {
    if (/^\d/.test(part)) return [{ kind: 'num', value: Number(part), digits: true, english: false, needsScale: false }];
    if (part === 'k' && /^\d/.test(parts[i - 1] ?? '')) return [{ kind: 'scale', value: 1000 }];
    return /^[\u0980-\u09ffa-z]/.test(part) ? wordTokens(part) : [{ kind: 'other', text: part }];
  });
};

const readTokens = (tokens: Token[]): number[] => {
  const out: number[] = [];
  let total = 0; // the thousands and lakhs so far
  let group: number | null = null; // what stands before the next thousand
  let lastScale = 0; // the last big scale used in `total`
  let hundreds = false; // the group ended in "শো"
  let doubtful = false; // a word before "হাজার" was not understood
  const flush = () => {
    if ((total > 0 || group !== null) && !doubtful) out.push(total + (group ?? 0));
    total = 0;
    group = null;
    lastScale = 0;
    hundreds = false;
    doubtful = false;
  };
  const isUnit = (t: Token | undefined) => t?.kind === 'other' && UNIT.test(t.text);

  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i];
    if (token.kind === 'other') {
      if (token.text !== 'and' || (total === 0 && group === null)) flush();
      continue;
    }
    if (token.kind === 'quarter') {
      const next = tokens[i + 1];
      if (next?.kind === 'num') {
        token = { ...next, value: next.value + token.value };
        i += 1;
      } else if (next?.kind === 'scale' && token.value !== 0.5) {
        // "সোয়া লাখ" 125,000, "পৌনে লাখ" 75,000.
        token = { kind: 'num', value: 1 + token.value, digits: false, english: false, needsScale: false };
      } else {
        flush();
        continue;
      }
    }
    if (token.kind === 'num') {
      if (token.needsScale && tokens[i + 1]?.kind !== 'scale') {
        flush();
        continue;
      }
      const v = token.value;
      if (group === null) {
        // "৫ হাজার ৫০০" is one number; "৫ হাজার ৬০০০" is two.
        if (total > 0 && v >= lastScale) flush();
        group = v;
      } else if (hundreds && group % 100 === 0 && v < 100) {
        if (isUnit(tokens[i + 1]) && !doubtful) out.push(total + group, v);
        group += v;
        hundreds = false;
      } else if (token.english && !token.digits && v < 10 && group % 100 >= 20 && group % 10 === 0) {
        group += v;
      } else {
        flush();
        group = v;
      }
      // "দুই হাজার তিন মণ" can also be two thousand taka and three mon.
      if (total > 0 && group === v && isUnit(tokens[i + 1]) && !doubtful) out.push(total, v);
      continue;
    }
    // A scale: hundred, thousand, lakh, crore.
    if (group === null) {
      const before = tokens[i - 1];
      const understood = i === 0 || (before?.kind === 'other' && (!/^[\u0980-\u09ffa-z]/.test(before.text) || BEFORE_BARE.has(before.text)));
      flush();
      group = 1;
      doubtful = !understood;
    }
    if (token.value === 100) {
      if (group >= 100) {
        flush();
        continue;
      }
      group *= 100;
      hundreds = true;
      continue;
    }
    if (total > 0 && token.value >= lastScale) {
      // "দশ হাজার বিশ হাজার": two numbers.
      const g: number = group;
      group = null;
      flush();
      group = g;
    }
    total += group * token.value;
    lastScale = token.value;
    group = null;
    hundreds = false;
  }
  flush();
  return out.map((n) => Math.round(n * 1000) / 1000);
};

/** Every number in `text`, in order, each once. */
export const saidNumbers = (text: string): number[] => {
  const base = asciiDigits(nfc(String(text ?? ''))).toLowerCase().replace(/[\u200c\u200d]/g, '');
  // "1,200" and "1,00,000" are one number; a list like "900,1200" is read both ways.
  const variants = /\d,\d/.test(base) ? [base.replace(/(\d),(?=\d)/g, '$1'), base] : [base];
  return [...new Set(variants.flatMap((v) => readTokens(tokensOf(v))))];
};
