/**
 * Phase 10: the assistant's WRITE and OPEN tools (see docs/PHASE10_ACTIONS_SPEC.md).
 *
 * The server never writes farmer data. A write tool only checks and tidies
 * what the model passed (with the same limits as the client services and
 * firestore.rules) and turns it into a *proposal*: the app shows it as a
 * yes/no card and saves it through its own services only after the farmer
 * taps "হ্যাঁ". `open_screen` adds a button that opens an app screen.
 *
 * A bad argument (missing amount, unknown category, a future date ...) throws
 * `ToolArgError` with a short reason: the turn marks the call 'failed', tells
 * the model why, and nothing is proposed.
 *
 * The only network call here is the injected `listSeasons` (a GET of the
 * caller's own seasons), to find the season a cost, sale or sowing date
 * belongs to.
 */

import type { AssistantLang, ToolDeclaration, ToolResult } from './assistant-core.ts';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  MAX_AMOUNT_BDT,
  NOTE_MAX,
  CROP_KEY_MAX,
  type ExpenseCategory,
} from '../../../src/utils/seasonMath.ts';
import { BUYER_TYPES, BUYER_LABELS, MAX_PRICE_PER_MON, MAX_QUANTITY_MON, type BuyerType } from './farm-record-model.ts';
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  cleanMemoryText,
  isMemoryCategory,
  tidyLine,
  type MemoryCategory,
} from './assistant-memory-model.ts';

// ---------------------------------------------------------------------------
// Shapes (the response contract; the client keeps its own copy in src/constants/assistant.ts)
// ---------------------------------------------------------------------------

export type AssistantProposal =
  | { id: string; kind: 'add_reminder'; title: string; dueDate: string; crop?: string }
  | {
      id: string;
      kind: 'log_cost';
      seasonId: string | null;
      crop: string | null;
      category: ExpenseCategory;
      amount: number;
      date: string;
      note?: string;
    }
  | {
      id: string;
      kind: 'log_sale';
      seasonId: string | null;
      crop: string | null;
      quantityMon: number;
      pricePerMon: number;
      buyerType?: BuyerType;
      date: string;
    }
  | { id: string; kind: 'set_sowing_date'; seasonId: string | null; crop: string | null; sowingDate: string }
  | { id: string; kind: 'remember_fact'; text: string; category: MemoryCategory };

export type ProposalKind = AssistantProposal['kind'];
type DistributiveOmit<T, K extends keyof any> = T extends unknown ? Omit<T, K> : never;
export type ProposalDraft = DistributiveOmit<AssistantProposal, 'id'>;

export type OpenScreen =
  | { screen: 'crop_doctor_camera' }
  | { screen: 'dose_calculator'; product?: string; crop?: string }
  | { screen: 'profit'; crop?: string }
  | { screen: 'expert_request'; seed: { category?: string; crop?: string; diagnosisSummary?: string } }
  | { screen: 'gov_schemes' }
  | { screen: 'weather' };

export type ScreenName = OpenScreen['screen'];
export const SCREEN_NAMES: readonly ScreenName[] = [
  'crop_doctor_camera',
  'dose_calculator',
  'profit',
  'expert_request',
  'gov_schemes',
  'weather',
];

export const MAX_PROPOSALS = 3;
export const MAX_OPEN_SCREENS = 2;
/** A reminder may be set at most this many days ahead. */
export const REMINDER_MAX_DAYS_AHEAD = 365;
/** A cost, sale or sowing date older than this is not believable (same as the client check). */
export const PAST_DATE_MAX_DAYS = 730;
export const REMINDER_TITLE_MAX = 200;
export const PRODUCT_MAX = 100;
export const EXPERT_SUMMARY_MAX = 1000;
export const PROPOSAL_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

/** Expert request categories (ids of EXPERT_CATEGORIES in src/utils/expertTypes.ts). */
export const EXPERT_CATEGORY_IDS = [
  'crop_disease',
  'soil_fertilizer',
  'weather_damage',
  'rice',
  'vegetables',
  'horticulture',
  'livestock',
  'post_harvest',
  'market_credit',
] as const;

/** A bad tool argument: the call is 'failed' and the model is told `reason`. Nothing is proposed. */
export class ToolArgError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.name = 'ToolArgError';
    this.reason = reason;
  }
}

export const isToolArgError = (error: unknown): error is ToolArgError =>
  error instanceof ToolArgError || (!!error && (error as any).name === 'ToolArgError' && typeof (error as any).reason === 'string');

const fail = (reason: string): never => {
  throw new ToolArgError(reason);
};

// ---------------------------------------------------------------------------
// Declarations
// ---------------------------------------------------------------------------

const DATE_HELP =
  'The day it happened: "today", "yesterday", or YYYY-MM-DD. Leave empty only when the farmer said today (আজ) or gave no day. Never a future day.';
const CROP_HELP =
  "Optional crop name (English or Bangla) only when the farmer named it, e.g. \"potato\" or \"আলু\". Leave empty to use the farmer's active season.";

export const ACTION_DECLARATIONS: ToolDeclaration[] = [
  {
    name: 'propose_add_reminder',
    description:
      'Propose a reminder (a task on a day) the farmer asked for. Does NOT save: the farmer sees a yes/no card and it is saved only after they tap yes. Give inDays or date, from the farmer\'s words.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: "Short reminder text in the farmer's language, e.g. \"আলুর জমিতে সেচ দিন\"." },
        inDays: { type: 'INTEGER', description: 'Days from today (0 = today, 1 = tomorrow), at most 365.' },
        date: { type: 'STRING', description: 'Or the day as YYYY-MM-DD (or "today" / "tomorrow"), today or later, at most 365 days ahead.' },
        crop: { type: 'STRING', description: 'Optional crop the reminder is about.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'propose_log_cost',
    description:
      'Propose recording a farm cost the farmer says they paid. Does NOT save: shown as a yes/no card, saved only after they tap yes. The amount must be the farmer\'s own number.',
    parameters: {
      type: 'OBJECT',
      properties: {
        amount: { type: 'NUMBER', description: 'Taka, a whole number from the farmer\'s words (1 to 10,000,000).' },
        category: {
          type: 'STRING',
          enum: [...EXPENSE_CATEGORIES],
          description: 'seeds, fertilizer (সার, urea, TSP, MoP), pesticide (কীটনাশক, ছত্রাকনাশক), irrigation (সেচ), labor (মজুরি), tillage (চাষ), transport, lease (land rent), other.',
        },
        crop: { type: 'STRING', description: CROP_HELP },
        date: { type: 'STRING', description: DATE_HELP },
        note: { type: 'STRING', description: 'Optional short note, e.g. "ইউরিয়া ২০ কেজি".' },
      },
      required: ['amount', 'category'],
    },
  },
  {
    name: 'propose_log_sale',
    description:
      'Propose recording a crop sale the farmer says they made. Does NOT save: shown as a yes/no card, saved only after they tap yes. Quantity and price must be the farmer\'s own numbers.',
    parameters: {
      type: 'OBJECT',
      properties: {
        quantityMon: { type: 'NUMBER', description: 'Quantity sold in mon (মণ, 40 kg), more than 0, at most 100,000.' },
        pricePerMon: { type: 'NUMBER', description: 'Price per mon in taka, a whole number 1 to 100,000.' },
        crop: { type: 'STRING', description: CROP_HELP },
        buyerType: { type: 'STRING', enum: [...BUYER_TYPES], description: 'Optional: trader (ফড়িয়া/পাইকার), market (sold at the haat), cooperative, company, other.' },
        date: { type: 'STRING', description: DATE_HELP },
      },
      required: ['quantityMon', 'pricePerMon'],
    },
  },
  {
    name: 'propose_set_sowing_date',
    description:
      'Propose setting the planting date (day 1 of the crop calendar) of the farmer\'s season. For rice, tomato, onion, brinjal and chilli this is the day the seedlings were TRANSPLANTED into the field (রোপণ), never the seedbed day: if the farmer only says they sowed seed (বুনেছি, বীজতলা), ask when they transplanted instead of proposing. Does NOT save: shown as a yes/no card, saved only after they tap yes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'The planting day the farmer said: "today", "yesterday" or YYYY-MM-DD. Never a future day.' },
        crop: { type: 'STRING', description: CROP_HELP },
      },
      required: ['date'],
    },
  },
  {
    name: 'propose_remember_fact',
    description:
      'Propose remembering a lasting fact the farmer stated about their own farm, e.g. "আমার জমি নদীর পাশে, বর্ষায় পানি ওঠে". Does NOT save: shown as a yes/no card, saved only after they tap yes. Never secrets, phone numbers, ID or account numbers, or other people\'s personal details.',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'The fact in one short sentence (3 to 200 characters), in the farmer\'s language.' },
        category: { type: 'STRING', enum: [...MEMORY_CATEGORIES], description: 'farm, crop, water, money, family, preference or other.' },
      },
      required: ['text', 'category'],
    },
  },
  {
    name: 'open_screen',
    description:
      'Show a button that opens an app screen for what the farmer wants to do: crop_doctor_camera (photo check of a sick plant), dose_calculator, profit (costs and sales), expert_request (ask an agriculture expert; give a short summary), gov_schemes (government help and subsidies), weather.',
    parameters: {
      type: 'OBJECT',
      properties: {
        screen: { type: 'STRING', enum: [...SCREEN_NAMES], description: 'The screen to open.' },
        product: { type: 'STRING', description: 'dose_calculator only: the product name the farmer named.' },
        crop: { type: 'STRING', description: 'Optional crop for dose_calculator, profit or expert_request.' },
        summary: { type: 'STRING', description: "expert_request only: a short summary of the farmer's problem in their own language." },
        category: { type: 'STRING', enum: [...EXPERT_CATEGORY_IDS], description: 'expert_request only, optional: the kind of problem.' },
      },
      required: ['screen'],
    },
  },
];

export const ACTION_TOOL_NAMES = ACTION_DECLARATIONS.map((d) => d.name);

// ---------------------------------------------------------------------------
// Dates (Dhaka calendar days, YYYY-MM-DD)
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Bangla digits to ASCII. */
export const asciiDigits = (s: string): string => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));

/** True for a real calendar day written YYYY-MM-DD (2026-02-30 is not one). */
export const isRealDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

export const addDays = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const WORD_DAYS: Record<string, number> = {
  today: 0,
  'আজ': 0,
  'আজকে': 0,
  yesterday: -1,
  'গতকাল': -1,
  tomorrow: 1,
  'আগামীকাল': 1,
};

/** True when `raw` is one of the day words (today / yesterday / tomorrow and their Bangla forms). */
export const isDayWord = (raw: unknown): boolean =>
  typeof raw === 'string' && Object.prototype.hasOwnProperty.call(WORD_DAYS, raw.normalize('NFC').trim().toLowerCase());

/**
 * A day word or exactly YYYY-MM-DD (Bangla digits accepted) as a real day; null for anything else
 * (an ISO timestamp, a slash date, "next week"). "কাল" and "পরশু" are ambiguous and refused.
 */
export const parseDay = (raw: unknown, today: string): string | null => {
  if (typeof raw !== 'string') return null;
  const s = asciiDigits(raw.normalize('NFC').trim().toLowerCase());
  if (Object.prototype.hasOwnProperty.call(WORD_DAYS, s)) return addDays(today, WORD_DAYS[s]);
  return isRealDay(s) ? s : null;
};

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * An explicit YYYY-MM-DD must be backed by the farmer's words: its day number was said, or it is
 * the day a day word they used (আজ, গতকাল ...) points to. A day word passed by the model needs no check.
 */
const assertDaySaid = (raw: unknown, day: string, said: FarmerSaid | undefined): void => {
  if (!said || isDayWord(raw)) return;
  if (said.days.includes(day) || said.has(Number(day.slice(8)))) return;
  fail('date_not_in_message: ask the farmer which day');
};

/** A cost / sale / sowing day: today when absent (if allowed), never in the future, at most 730 days back. */
export const pastDay = (raw: unknown, today: string, required: boolean, said?: FarmerSaid): string => {
  if (isBlank(raw)) return required ? fail('date_missing: ask the farmer which day') : today;
  const day = parseDay(raw, today) ?? fail('date_unclear: ask the farmer which day (YYYY-MM-DD)');
  if (day > today) fail('date_in_future: only a day up to today can be recorded');
  if (day < addDays(today, -PAST_DATE_MAX_DAYS)) fail('date_too_old: more than 2 years ago; check the day with the farmer');
  assertDaySaid(raw, day, said);
  return day;
};

/** A reminder day from `date` or `inDays`: today .. today + 365. */
export const reminderDay = (args: Record<string, unknown>, today: string, said?: FarmerSaid): string => {
  const hasDate = !isBlank(args.date);
  const hasIn = !isBlank(args.inDays);
  if (!hasDate && !hasIn) fail('day_missing: ask the farmer when to remind');
  let fromIn: string | null = null;
  if (hasIn) {
    const n = toNumber(args.inDays);
    if (n === null || !Number.isInteger(n)) fail('inDays_invalid: a whole number of days');
    if ((n as number) < 0) fail('reminder_in_past');
    if ((n as number) > REMINDER_MAX_DAYS_AHEAD) fail('reminder_too_far: at most 365 days ahead');
    fromIn = addDays(today, n as number);
  }
  let fromDate: string | null = null;
  if (hasDate) {
    fromDate = parseDay(args.date, today) ?? fail('date_unclear: ask the farmer which day (YYYY-MM-DD)');
    if ((fromDate as string) < today) fail('reminder_in_past');
    if ((fromDate as string) > addDays(today, REMINDER_MAX_DAYS_AHEAD)) fail('reminder_too_far: at most 365 days ahead');
    assertDaySaid(args.date, fromDate, said);
  }
  if (fromIn && fromDate && fromIn !== fromDate) fail('days_conflict: inDays and date disagree; give one');
  return (fromDate ?? fromIn) as string;
};

// ---------------------------------------------------------------------------
// What the farmer actually said (the amount / date guard)
// ---------------------------------------------------------------------------

const nfc = (s: string) => s.normalize('NFC');

/** Number words (Bangla and English). Keys are NFC so য় / ড় match in either spelling. */
const WORD_BASES: Record<string, number> = Object.fromEntries(
  Object.entries({
    'এক': 1, 'দুই': 2, 'দু': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'পাচ': 5, 'ছয়': 6, 'সাত': 7, 'আট': 8, 'নয়': 9, 'দশ': 10,
    'এগারো': 11, 'বারো': 12, 'তেরো': 13, 'চৌদ্দ': 14, 'পনেরো': 15, 'ষোলো': 16, 'সতেরো': 17, 'আঠারো': 18, 'উনিশ': 19,
    'বিশ': 20, 'পঁচিশ': 25, 'ত্রিশ': 30, 'চল্লিশ': 40, 'পঞ্চাশ': 50, 'ষাট': 60, 'সত্তর': 70, 'আশি': 80, 'নব্বই': 90,
    'দেড়': 1.5, 'আড়াই': 2.5,
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  }).map(([k, v]) => [nfc(k), v])
);
const WORD_MULTS: Record<string, number> = Object.fromEntries(
  Object.entries({
    'হাজার': 1000, 'লাখ': 100000, 'লক্ষ': 100000, 'শত': 100, 'শো': 100, 'শ': 100,
    hundred: 100, thousand: 1000, lakh: 100000, lac: 100000,
  }).map(([k, v]) => [nfc(k), v])
);
const MULT_SUFFIXES = Object.keys(WORD_MULTS).sort((a, b) => b.length - a.length);
const SADE = nfc('সাড়ে');
const hasKey = (o: Record<string, number>, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** "নয়শো" -> ["নয়", "শো"]; a word that is not a number word stays whole. */
const splitWord = (w: string): string[] => {
  if (hasKey(WORD_BASES, w) || hasKey(WORD_MULTS, w) || w === SADE) return [w];
  for (const m of MULT_SUFFIXES) {
    if (w.length > m.length && w.endsWith(m) && hasKey(WORD_BASES, w.slice(0, -m.length))) return [w.slice(0, -m.length), m];
  }
  return [w];
};

/** Numbers spoken as words in `text`: "নয়শো" 900, "দেড় হাজার" 1500, "সাড়ে তিন হাজার" 3500, "nine hundred" 900. */
export const wordNumbers = (text: string): number[] => {
  const words = (nfc(text).toLowerCase().replace(/[\u200c\u200d]/g, '').match(/[\u0980-\u09ff]+|[a-z]+/g) ?? []).flatMap(splitWord);
  const out: number[] = [];
  let total = 0;
  let last = 0;
  let open = false;
  const flush = () => {
    if (open) out.push(total);
    total = 0;
    last = 0;
    open = false;
  };
  const add = (v: number, english: boolean) => {
    // "এক হাজার পাঁচশো" 1500, "two thousand five hundred" 2500, "twenty five" 25: a smaller term continues the number.
    if (open && v < last && (last >= 100 || (english && last >= 20 && last % 10 === 0 && v < 10))) {
      total += v;
      last = v;
    } else {
      flush();
      total = v;
      last = v;
      open = true;
    }
  };
  for (let i = 0; i < words.length; ) {
    const w = words[i];
    let v: number;
    let used = 1;
    if (w === SADE && i + 1 < words.length && hasKey(WORD_BASES, words[i + 1])) {
      v = WORD_BASES[words[i + 1]] + 0.5;
      used = 2;
    } else if (hasKey(WORD_BASES, w)) {
      v = WORD_BASES[w];
    } else if (hasKey(WORD_MULTS, w)) {
      add(WORD_MULTS[w], /^[a-z]/.test(w));
      i += 1;
      continue;
    } else {
      flush();
      i += 1;
      continue;
    }
    const next = words[i + used];
    if (next !== undefined && hasKey(WORD_MULTS, next)) {
      v *= WORD_MULTS[next];
      used += 1;
    }
    add(v, /^[a-z]/.test(w));
    i += used;
  }
  flush();
  return out;
};

const MULT_ALT = ['হাজার', 'লাখ', 'লক্ষ', 'শত', 'শো', 'শ', 'thousand', 'hundred', 'lakh', 'lac', 'k'].map(nfc).join('|');
const DIGIT_NUMBER_RE = new RegExp(`(${nfc('সাড়ে')}\\s*)?(\\d+(?:\\.\\d+)?)(?:\\s*(${MULT_ALT})(?![a-z\\u0980-\\u09ff]))?`, 'gi');

/** Digit numbers in `text`, Bangla digits and commas handled; "৫ হাজার" also gives 5000, "সাড়ে ৩ হাজার" 3500. */
export const digitNumbers = (text: string): number[] => {
  const base = asciiDigits(nfc(text)).toLowerCase();
  const out: number[] = [];
  // "1,200" and Bangladesh's "1,00,000" are one number; a list like "900,1200" is read both ways.
  for (const variant of [base.replace(/(\d),(?=\d)/g, '$1'), base.replace(/,/g, ' ')]) {
    for (const m of variant.matchAll(DIGIT_NUMBER_RE)) {
      const n = Number(m[2]);
      if (!Number.isFinite(n)) continue;
      out.push(n);
      const mult = m[3] ? (m[3] === 'k' ? 1000 : WORD_MULTS[m[3]]) : 0;
      if (mult) out.push((n + (m[1] ? 0.5 : 0)) * mult);
      else if (m[1]) out.push(n + 0.5);
    }
  }
  return out;
};

export interface FarmerSaid {
  /** Was this number in the farmer's words? */
  has: (n: number) => boolean;
  /** Every number the farmer said (for "total / quantity"). */
  values: () => number[];
  /** Days a day word of theirs points to (আজ, গতকাল, আগামীকাল, today, yesterday, tomorrow). */
  days: string[];
}

const numKey = (n: number) => Math.round(n * 1000);

/**
 * The numbers and day words in the farmer's latest message and their last 2 earlier messages (never the
 * assistant's own text), in digits and in words: "৫ মণ, দাম বারোশো" has both.
 */
export const farmerSaid = (texts: string[], today: string): FarmerSaid => {
  const joined = texts.map((t) => String(t ?? '')).join('\n');
  // The digits are taken out first, so the হাজার of "৫ হাজার" is not read as a number of its own.
  const nums = [...digitNumbers(joined), ...wordNumbers(asciiDigits(nfc(joined)).toLowerCase().replace(DIGIT_NUMBER_RE, ' . '))];
  const keys = new Set(nums.map(numKey));
  const lower = nfc(joined).toLowerCase();
  const days: string[] = [];
  if (/আজ|\btoday\b/.test(lower)) days.push(today);
  if (/গতকাল|\byesterday\b/.test(lower)) days.push(addDays(today, -1));
  if (/আগামীকাল|\btomorrow\b/.test(lower)) days.push(addDays(today, 1));
  return { has: (n) => Number.isFinite(n) && keys.has(numKey(n)), values: () => [...new Set(nums)], days };
};

const AMOUNT_NOT_SAID = 'amount_not_in_message: ask the farmer to say the amount';

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

/** A number from a number or a digit string ("৯০০", "1,200", "৳ 900"); null otherwise. */
export const toNumber = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = asciiDigits(v).replace(/[,\s৳]/g, '').replace(/^tk\.?/i, '').replace(/(taka|টাকা)$/i, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const CATEGORY_ALIASES: Record<string, ExpenseCategory> = {
  seed: 'seeds',
  seedling: 'seeds',
  seedlings: 'seeds',
  fertiliser: 'fertilizer',
  fertilisers: 'fertilizer',
  fertilizers: 'fertilizer',
  labour: 'labor',
  pesticides: 'pesticide',
  fungicide: 'pesticide',
  ploughing: 'tillage',
  plowing: 'tillage',
  rent: 'lease',
};

/** Bangla words for a cost kind (NFC). A longer phrase is tried before a shorter one it contains. */
const BANGLA_CATEGORY_WORDS: Array<[string, ExpenseCategory]> = (
  [
    ['জৈব সার', 'fertilizer'],
    ['ইউরিয়া', 'fertilizer'],
    ['টিএসপি', 'fertilizer'],
    ['পটাশ', 'fertilizer'],
    ['ডিএপি', 'fertilizer'],
    ['সার', 'fertilizer'],
    ['বীজ', 'seeds'],
    ['চারা', 'seeds'],
    ['কীটনাশক', 'pesticide'],
    ['ছত্রাকনাশক', 'pesticide'],
    ['বিষ', 'pesticide'],
    ['সেচ', 'irrigation'],
    ['পানি', 'irrigation'],
    ['মজুরি', 'labor'],
    ['কামলা', 'labor'],
    ['শ্রমিক', 'labor'],
    ['ট্রাক্টর', 'tillage'],
    ['চাষ', 'tillage'],
    ['হাল', 'tillage'],
  ] as Array<[string, ExpenseCategory]>
)
  .map(([w, c]): [string, ExpenseCategory] => [w.normalize('NFC'), c])
  .sort((a, b) => b[0].length - a[0].length);

const expenseCategory = (raw: unknown): ExpenseCategory => {
  const s = typeof raw === 'string' ? raw.normalize('NFC').trim().toLowerCase() : '';
  if ((EXPENSE_CATEGORIES as readonly string[]).includes(s)) return s as ExpenseCategory;
  if (Object.prototype.hasOwnProperty.call(CATEGORY_ALIASES, s)) return CATEGORY_ALIASES[s];
  const bn = BANGLA_CATEGORY_WORDS.find(([word]) => s.includes(word));
  return bn ? bn[1] : fail(`category_invalid: one of ${EXPENSE_CATEGORIES.join(', ')}`);
};

const optionalLine = (raw: unknown, max: number): string | undefined => {
  const s = tidyLine(raw).slice(0, max).trim();
  return s ? s : undefined;
};

/** Text that must never be stored as a memory: phone / ID / account numbers, e-mail, links, secrets. */
const SECRET_WORDS =
  /\b(password|passcode|pin|otp|nid|cvv|account\s*(no|number)|card\s*number)\b|পাসওয়ার্ড|পিন\s*নম্বর|পিন\s*কোড|ওটিপি|এনআইডি|জাতীয়\s*পরিচয়|পরিচয়পত্র|অ্যাকাউন্ট\s*নম্বর|একাউন্ট\s*নম্বর|কার্ড\s*নম্বর|মোবাইল\s*নম্বর|ফোন\s*নম্বর/i;

export const memoryTextProblem = (text: string): string | null => {
  const t = text.normalize('NFC');
  const ascii = asciiDigits(t);
  for (const run of ascii.match(/[+\d][\d\s\-().]{5,}\d/g) ?? []) {
    if ((run.match(/\d/g) ?? []).length >= 7) return 'looks_like_a_phone_or_id_number';
  }
  if (/\S+@\S+\.\S+/.test(t)) return 'looks_like_an_email';
  if (/https?:\/\/|www\./i.test(t)) return 'looks_like_a_link';
  if (SECRET_WORDS.test(t)) return 'looks_like_a_secret_or_id';
  return null;
};

// ---------------------------------------------------------------------------
// Seasons
// ---------------------------------------------------------------------------

export interface SeasonDoc {
  id: string;
  data: Record<string, unknown>;
}

const isDayLike = (v: unknown): boolean => typeof v === 'string' && DATE_RE.test(v);

/** Not harvested: the same rule as the active season in farmer-context.ts. */
export const isOpenSeason = (d: SeasonDoc): boolean => d.data.stage !== 'harvested' && !isDayLike(d.data.harvestDate);

const stamp = (d: SeasonDoc) => String(d.data.updatedAt ?? d.data.createdAt ?? '');
const newestFirst = (a: SeasonDoc, b: SeasonDoc) => stamp(b).localeCompare(stamp(a)) || a.id.localeCompare(b.id);

export interface ResolvedSeason {
  seasonId: string | null;
  /** The season's crop key, or the asked crop when no season matched; null when neither. */
  crop: string | null;
  /** 'crop_open': an open season of the named crop; 'crop_harvested': (sales only) the newest harvested one;
   *  'active': no crop named, the active season; 'none': no season to save into. */
  match: 'crop_open' | 'crop_harvested' | 'active' | 'none';
}

/**
 * The season a cost, sale or sowing date belongs to, for the caller's own seasons:
 *  - crop named: the newest open season of that crop; for a sale (sales come after the
 *    harvest) else the newest harvested season of that crop; else none. A named crop is
 *    never put on another crop's season.
 *  - no crop named: the active season (the newest open one); else none.
 */
export const resolveSeason = (
  docs: SeasonDoc[],
  askedCrop: string,
  canonical: (raw: unknown) => string,
  opts: { allowHarvested?: boolean } = {}
): ResolvedSeason => {
  const cropOf = (d: SeasonDoc) => (typeof d.data.crop === 'string' ? d.data.crop.slice(0, CROP_KEY_MAX) : null);
  if (askedCrop) {
    const key = canonical(askedCrop);
    const same = docs.filter((d) => canonical(d.data.crop) === key);
    const open = same.filter(isOpenSeason).sort(newestFirst)[0];
    if (open) return { seasonId: open.id, crop: cropOf(open) ?? key, match: 'crop_open' };
    if (opts.allowHarvested) {
      const done = same.filter((d) => !isOpenSeason(d)).sort(newestFirst)[0];
      if (done) return { seasonId: done.id, crop: cropOf(done) ?? key, match: 'crop_harvested' };
    }
    return { seasonId: null, crop: key.slice(0, CROP_KEY_MAX) || null, match: 'none' };
  }
  const active = docs.filter(isOpenSeason).sort(newestFirst)[0];
  if (active) return { seasonId: active.id, crop: cropOf(active), match: 'active' };
  return { seasonId: null, crop: null, match: 'none' };
};

// ---------------------------------------------------------------------------
// Collector (per turn)
// ---------------------------------------------------------------------------

/** A short random id, [A-Za-z0-9_-], 18 characters. */
export const randomProposalId = (): string => {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return `p_${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
};

const sameDraft = (a: ProposalDraft, b: AssistantProposal): boolean => {
  const { id: _id, ...rest } = b;
  return JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(rest, Object.keys(rest).sort());
};

export interface ActionCollector {
  /** Adds a proposal; an identical one is not added twice. Throws ToolArgError when 3 are already shown. */
  propose: (draft: ProposalDraft) => { proposal: AssistantProposal; duplicate: boolean };
  /** Adds a screen button; the same screen is not added twice. Throws ToolArgError when 2 are already shown. */
  open: (screen: OpenScreen) => { screen: OpenScreen; duplicate: boolean };
  collected: () => { proposals: AssistantProposal[]; openScreens: OpenScreen[] };
}

export const createActionCollector = (randomId: () => string = randomProposalId): ActionCollector => {
  const proposals: AssistantProposal[] = [];
  const openScreens: OpenScreen[] = [];
  return {
    propose(draft) {
      const existing = proposals.find((p) => sameDraft(draft, p));
      if (existing) return { proposal: existing, duplicate: true };
      if (proposals.length >= MAX_PROPOSALS) fail('too_many_proposals: at most 3 cards per answer; ask the farmer to confirm these first');
      let id = randomId();
      if (!PROPOSAL_ID_RE.test(id) || proposals.some((p) => p.id === id)) id = randomProposalId();
      const proposal = { id, ...draft } as AssistantProposal;
      proposals.push(proposal);
      return { proposal, duplicate: false };
    },
    open(screen) {
      const existing = openScreens.find((s) => s.screen === screen.screen);
      if (existing) return { screen: existing, duplicate: true };
      if (openScreens.length >= MAX_OPEN_SCREENS) fail('too_many_screens: at most 2 screen buttons per answer');
      openScreens.push(screen);
      return { screen, duplicate: false };
    },
    collected: () => ({
      proposals: proposals.map((p) => ({ ...p })),
      openScreens: openScreens.map((s) => (s.screen === 'expert_request' ? { screen: s.screen, seed: { ...s.seed } } : { ...s })),
    }),
  };
};

// ---------------------------------------------------------------------------
// Executors
// ---------------------------------------------------------------------------

export interface ActionContext {
  lang: AssistantLang;
  /** Today in Dhaka, YYYY-MM-DD. */
  today: string;
  /**
   * What the farmer said this turn: their latest message and their last 2 earlier messages (never the
   * assistant's own text). An amount, quantity, price or explicit date the model passes must be in here.
   */
  farmerTexts: string[];
  /** The caller's own seasons (a GET, shared with the read tools). */
  listSeasons: (signal: AbortSignal) => Promise<SeasonDoc[]>;
  /** Crop name in English / Bangla / app id -> one key (assistant-tools `canonicalCrop`). */
  canonicalCrop: (raw: unknown) => string;
  /** A crop key -> its English and Bangla names. */
  cropNames: (key: string) => { en: string | null; bn: string | null };
  collector: ActionCollector;
}

type Executor = (args: Record<string, unknown>, signal: AbortSignal) => Promise<ToolResult>;

const PROPOSED_NOTE =
  'This proposal is SHOWN to the farmer as a yes/no card. It is NOT saved until they tap "হ্যাঁ" (yes). In your answer, say in one sentence what will be saved after "হ্যাঁ" (e.g. "আলুর মৌসুমে সার খরচ হিসেবে ৳৯০০ লিখব?"). Do not say it is saved.';
const DUPLICATE_NOTE = 'The same card is already shown to the farmer; it was not added again.';
const NO_SEASON_NOTE =
  'There is no open crop season to save this into, so the card cannot save it; it offers to open the Profit & Cost (লাভ-খরচ) screen instead. Tell the farmer that plainly.';

/** What the model sees about a proposal: no sources label for the answer, no ids. */
const proposalResult = (
  proposal: AssistantProposal,
  duplicate: boolean,
  extra: Record<string, unknown> = {}
): ToolResult => {
  const { id: _id, ...shown } = proposal;
  return {
    source: 'app_data',
    noSourceLabel: true,
    status: duplicate ? 'already_proposed' : 'proposed_not_saved',
    saved: false,
    proposal: shown,
    ...extra,
    note: duplicate ? DUPLICATE_NOTE : PROPOSED_NOTE,
  };
};

const seasonView = (s: ResolvedSeason, ctx: ActionContext) => {
  const key = s.crop ? ctx.canonicalCrop(s.crop) : '';
  const names = key ? ctx.cropNames(key) : { en: null, bn: null };
  return {
    season:
      s.seasonId === null
        ? { found: false, note: NO_SEASON_NOTE }
        : { found: true, match: s.match, cropName: names.en, cropNameBn: names.bn },
  };
};

export const createActionExecutors = (ctx: ActionContext): Record<string, Executor> => {
  const { today, collector } = ctx;
  const said = farmerSaid(ctx.farmerTexts ?? [], today);
  const season = async (args: Record<string, unknown>, signal: AbortSignal, allowHarvested = false) =>
    resolveSeason(await ctx.listSeasons(signal), tidyLine(args.crop).slice(0, 60), ctx.canonicalCrop, { allowHarvested });

  return {
    async propose_add_reminder(args) {
      const title = optionalLine(args.title, REMINDER_TITLE_MAX) ?? fail('title_missing: what should the reminder say?');
      const dueDate = reminderDay(args, today, said);
      const cropRaw = tidyLine(args.crop);
      const crop = cropRaw ? ctx.canonicalCrop(cropRaw).slice(0, CROP_KEY_MAX) : '';
      const { proposal, duplicate } = collector.propose({
        kind: 'add_reminder',
        title,
        dueDate,
        ...(crop ? { crop } : {}),
      });
      return proposalResult(proposal, duplicate, { today });
    },

    async propose_log_cost(args, signal) {
      const n = toNumber(args.amount);
      if (n === null) fail('amount_missing: ask the farmer how many taka');
      const amount = Math.round(n as number);
      if (amount < 1 || (n as number) > MAX_AMOUNT_BDT) fail('amount_out_of_range: 1 to 10,000,000 taka');
      const category = expenseCategory(args.category);
      if (!said.has(n as number) && !said.has(amount)) fail(AMOUNT_NOT_SAID);
      const date = pastDay(args.date, today, false, said);
      const note = optionalLine(args.note, NOTE_MAX);
      const s = await season(args, signal);
      const { proposal, duplicate } = collector.propose({
        kind: 'log_cost',
        seasonId: s.seasonId,
        crop: s.crop,
        category,
        amount,
        date,
        ...(note ? { note } : {}),
      });
      const label = EXPENSE_CATEGORY_LABELS[category];
      return proposalResult(proposal, duplicate, {
        categoryName: label.en,
        categoryNameBn: label.bn,
        ...seasonView(s, ctx),
      });
    },

    async propose_log_sale(args, signal) {
      const q = toNumber(args.quantityMon);
      if (q === null) fail('quantity_missing: ask the farmer how many mon');
      const quantityMon = Math.round((q as number) * 100) / 100;
      if (quantityMon <= 0 || quantityMon > MAX_QUANTITY_MON) fail('quantity_out_of_range: more than 0, at most 100,000 mon');
      const p = toNumber(args.pricePerMon);
      if (p === null) fail('price_missing: ask the farmer the price per mon');
      const pricePerMon = Math.round(p as number);
      if (pricePerMon < 1 || pricePerMon > MAX_PRICE_PER_MON) fail('price_out_of_range: 1 to 100,000 taka per mon');
      const b = typeof args.buyerType === 'string' ? args.buyerType.trim().toLowerCase() : '';
      const buyerType = (BUYER_TYPES as string[]).includes(b) ? (b as BuyerType) : undefined;
      if (!said.has(q as number) && !said.has(quantityMon)) fail(AMOUNT_NOT_SAID);
      // The price is the farmer's own, or the total they said divided by the quantity.
      if (!said.has(p as number) && !said.has(pricePerMon)) {
        const fromTotal = said.values().some((total) => total > 0 && Math.round(total / quantityMon) === pricePerMon);
        if (!fromTotal) fail(AMOUNT_NOT_SAID);
      }
      const date = pastDay(args.date, today, false, said);
      const s = await season(args, signal, true);
      const { proposal, duplicate } = collector.propose({
        kind: 'log_sale',
        seasonId: s.seasonId,
        crop: s.crop,
        quantityMon,
        pricePerMon,
        ...(buyerType ? { buyerType } : {}),
        date,
      });
      return proposalResult(proposal, duplicate, {
        totalTaka: Math.round(quantityMon * pricePerMon),
        ...(buyerType ? { buyerNameBn: BUYER_LABELS[buyerType].bn } : {}),
        ...seasonView(s, ctx),
      });
    },

    async propose_set_sowing_date(args, signal) {
      const sowingDate = pastDay(args.date, today, true, said);
      const s = await season(args, signal);
      const { proposal, duplicate } = collector.propose({
        kind: 'set_sowing_date',
        seasonId: s.seasonId,
        crop: s.crop,
        sowingDate,
      });
      return proposalResult(proposal, duplicate, seasonView(s, ctx));
    },

    async propose_remember_fact(args) {
      const raw = tidyLine(args.text);
      if (!raw) fail('text_missing');
      const text = cleanMemoryText(raw) ?? fail('text_length: 3 to 200 characters, one sentence');
      const problem = memoryTextProblem(text);
      if (problem) fail(`${problem}: never remember numbers, IDs, secrets or contact details`);
      const category = isMemoryCategory(args.category) ? args.category : fail(`category_invalid: one of ${MEMORY_CATEGORIES.join(', ')}`);
      const { proposal, duplicate } = collector.propose({ kind: 'remember_fact', text, category });
      return proposalResult(proposal, duplicate, { categoryNameBn: MEMORY_CATEGORY_LABELS[category].bn });
    },

    async open_screen(args) {
      const name = typeof args.screen === 'string' ? args.screen.trim() : '';
      if (!(SCREEN_NAMES as readonly string[]).includes(name)) fail(`screen_invalid: one of ${SCREEN_NAMES.join(', ')}`);
      const cropRaw = tidyLine(args.crop);
      const crop = cropRaw ? ctx.canonicalCrop(cropRaw).slice(0, CROP_KEY_MAX) : '';
      let screen: OpenScreen;
      switch (name as ScreenName) {
        case 'dose_calculator': {
          const product = optionalLine(args.product, PRODUCT_MAX);
          screen = { screen: 'dose_calculator', ...(product ? { product } : {}), ...(crop ? { crop } : {}) };
          break;
        }
        case 'profit':
          screen = { screen: 'profit', ...(crop ? { crop } : {}) };
          break;
        case 'expert_request': {
          const summary = optionalLine(args.summary, EXPERT_SUMMARY_MAX);
          const c = typeof args.category === 'string' ? args.category.trim() : '';
          const category = (EXPERT_CATEGORY_IDS as readonly string[]).includes(c) ? c : undefined;
          screen = {
            screen: 'expert_request',
            seed: { ...(category ? { category } : {}), ...(crop ? { crop } : {}), ...(summary ? { diagnosisSummary: summary } : {}) },
          };
          break;
        }
        default:
          screen = { screen: name as 'crop_doctor_camera' | 'gov_schemes' | 'weather' };
      }
      const { duplicate } = collector.open(screen);
      return {
        source: 'app_data',
        noSourceLabel: true,
        status: duplicate ? 'already_shown' : 'button_shown',
        screen: screen.screen,
        note: 'A button that opens this screen is shown under your answer. Tell the farmer in a few words to tap it. Nothing was saved.',
      };
    },
  };
};

// ---------------------------------------------------------------------------
// Fixed sentence (when the model cannot finish after proposing)
// ---------------------------------------------------------------------------

/** One line telling the farmer cards are waiting, for the quick/fallback answers. Null when there are none. */
export const proposalsSentence = (proposals: AssistantProposal[], openScreens: OpenScreen[], lang: AssistantLang): string | null => {
  if (proposals.length > 0) {
    return lang === 'bn'
      ? 'নিচের কার্ডে দেখুন: "হ্যাঁ" চাপলে তবেই সেভ হবে, "না" চাপলে কিছু সেভ হবে না।'
      : 'Please check the card below: it is saved only if you tap "Yes"; "No" saves nothing.';
  }
  if (openScreens.length > 0) {
    return lang === 'bn' ? 'নিচের বোতাম চেপে স্ক্রিনটি খুলুন।' : 'Tap the button below to open the screen.';
  }
  return null;
};

// ---------------------------------------------------------------------------
// "It is saved" claims
// ---------------------------------------------------------------------------

/** Past-tense claims that something was saved / recorded (Bangla and English). */
const SAVED_CLAIM_BN =
  /সেভ\s*(হয়েছে|হয়ে\s*(গেছে|গিয়েছে)|করা\s*(হয়েছে|হলো)|করেছি|করে\s*(দিয়েছি|রেখেছি))|সংরক্ষণ\s*করা\s*হয়েছে|সংরক্ষিত\s*হয়েছে|সংরক্ষণ\s*করেছি|লিখে\s*(রেখেছি|নিয়েছি)|লিপিবদ্ধ\s*(করা\s*হয়েছে|করেছি)|(যোগ|রেকর্ড)\s*(করা\s*হয়েছে|করেছি)/;
const SAVED_CLAIM_EN =
  /\b(i|we)\s*(have\s*|'ve\s*)?(saved|recorded|logged|noted)\b|\b(has|have|had)\s+been\s+(saved|recorded|logged|added)\b|\b(was|is\s+now|is\s+already)\s+(saved|recorded|logged)\b|\b(saved|recorded|logged)\s+(it|that|this|your)\b/i;
/** A sentence that says nothing was saved is left alone. */
const SAVED_NEGATED = /হয়নি|করিনি|(^|[\s,])না([\s,।?!]|$)|\b(not|no|nothing|never)\b|n't/i;

const claimsSaved = (sentence: string): boolean =>
  (SAVED_CLAIM_BN.test(sentence) || SAVED_CLAIM_EN.test(sentence)) && !SAVED_NEGATED.test(sentence);

/**
 * The server never saves anything: only the farmer's tap on a card does. If the answer still says it
 * saved / recorded something, that sentence is replaced (once) by the "tap the card" line when there
 * are cards, else by a neutral line.
 */
export const stripSavedClaims = (
  text: string,
  lang: AssistantLang,
  proposals: AssistantProposal[],
  openScreens: OpenScreen[]
): string => {
  const sentences = String(text ?? '').normalize('NFC').split(/(?<=[।.!?\n])/);
  let replaced = false;
  const out: string[] = [];
  for (const sentence of sentences) {
    if (claimsSaved(sentence)) {
      if (!replaced) {
        replaced = true;
        out.push(/^[ \t]+/.exec(sentence)?.[0] ?? '');
        out.push(
          (proposals.length > 0 ? proposalsSentence(proposals, openScreens, lang) : null) ??
            (lang === 'bn'
              ? 'আমি নিজে কিছু সেভ করিনি; কার্ডে "হ্যাঁ" চাপলে তবেই সেভ হয়।'
              : 'I have not saved anything myself; things are saved only when you tap "Yes" on a card.')
        );
        if (/\n$/.test(sentence)) out.push('\n');
      }
      continue;
    }
    out.push(sentence);
  }
  return replaced ? out.join('').replace(/\s+$/, '') : text;
};
