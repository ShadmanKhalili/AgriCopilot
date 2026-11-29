/**
 * Phase 10: strict checks for the things the assistant proposes to save and the
 * screens it offers to open. Pure (no Firebase), so both the answer parser
 * (services/assistant.ts) and the saving step (services/assistantActions.ts)
 * use the same rules. See docs/PHASE10_ACTIONS_SPEC.md.
 *
 * Two layers:
 *  - cleanProposal / cleanOpenScreen: the shape and the limits. Anything
 *    malformed is dropped (null), never repaired by guessing.
 *  - proposalDateProblem: the date rules that depend on today (not in the
 *    future, reminders at most a year ahead).
 */

import {
  MAX_OPEN_SCREENS,
  MAX_PROPOSALS,
  type AssistantProposal,
  type OpenScreen,
} from '../constants/assistant';
import { EXPENSE_CATEGORIES, MAX_AMOUNT_BDT, NOTE_MAX, CROP_KEY_MAX, type ExpenseCategory } from './seasonMath';
import { addDaysToDateString } from './farmTaskDates';
import {
  BUYER_TYPES,
  MAX_PRICE_PER_MON,
  MAX_QUANTITY_MON,
} from '../../netlify/functions/_shared/farm-record-model';
import {
  cleanMemoryText,
  isMemoryCategory,
  isValidDocId,
  tidyLine,
} from '../../netlify/functions/_shared/assistant-memory-model';

export const PROPOSAL_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
export const REMINDER_TITLE_MAX = 200;
/** A reminder may be set at most this many days ahead. */
export const REMINDER_MAX_DAYS_AHEAD = 365;
/** A cost, sale or sowing date older than this many days is not believable. */
export const PAST_DATE_MAX_DAYS = 730;
const TEXT_SHORT_MAX = 100;
const DIAGNOSIS_SUMMARY_MAX = 2000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar day written YYYY-MM-DD (2026-02-30 is not one). */
export const isRealDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** A tidy one-line text of 1..max characters; null when empty, not a string, or too long. */
const lineOrNull = (value: unknown, max: number): string | null => {
  const text = tidyLine(value);
  return text.length >= 1 && text.length <= max ? text : null;
};

/** A crop key or name: null when absent, a tidy string when given; `false` when given but unusable. */
const optionalCrop = (value: unknown): string | null | false => {
  if (value === undefined || value === null) return null;
  const text = lineOrNull(value, CROP_KEY_MAX);
  return text ?? false;
};

/** A season id: a valid document id, or null for "no open season". `false` when malformed. */
const seasonIdOf = (value: unknown): string | null | false => {
  if (value === undefined || value === null) return null;
  return isValidDocId(value) ? value : false;
};

const isWholeTaka = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;

/**
 * Check one proposal from the server. Returns a clean copy with only the known
 * keys, or null when anything is wrong. The date rules that depend on today are
 * not applied here; see proposalDateProblem.
 */
export const cleanProposal = (raw: unknown): AssistantProposal | null => {
  if (!isRecord(raw)) return null;
  const id = raw.id;
  if (typeof id !== 'string' || !PROPOSAL_ID_RE.test(id)) return null;

  switch (raw.kind) {
    case 'add_reminder': {
      const title = lineOrNull(raw.title, REMINDER_TITLE_MAX);
      if (!title || !isRealDay(raw.dueDate)) return null;
      const crop = optionalCrop(raw.crop);
      if (crop === false) return null;
      return { id, kind: 'add_reminder', title, dueDate: raw.dueDate, ...(crop ? { crop } : {}) };
    }
    case 'log_cost': {
      const seasonId = seasonIdOf(raw.seasonId);
      const crop = optionalCrop(raw.crop);
      if (seasonId === false || crop === false) return null;
      if (!(EXPENSE_CATEGORIES as readonly unknown[]).includes(raw.category)) return null;
      if (!isWholeTaka(raw.amount, MAX_AMOUNT_BDT) || !isRealDay(raw.date)) return null;
      let note: string | undefined;
      if (raw.note !== undefined && raw.note !== null) {
        if (typeof raw.note !== 'string') return null;
        const tidy = tidyLine(raw.note);
        if (tidy.length > NOTE_MAX) return null;
        if (tidy) note = tidy;
      }
      return {
        id,
        kind: 'log_cost',
        seasonId,
        crop,
        category: raw.category as ExpenseCategory,
        amount: raw.amount,
        date: raw.date,
        ...(note ? { note } : {}),
      };
    }
    case 'log_sale': {
      const seasonId = seasonIdOf(raw.seasonId);
      const crop = optionalCrop(raw.crop);
      if (seasonId === false || crop === false) return null;
      const q = raw.quantityMon;
      if (typeof q !== 'number' || !Number.isFinite(q)) return null;
      const quantityMon = Math.round(q * 100) / 100;
      if (quantityMon <= 0 || quantityMon > MAX_QUANTITY_MON) return null;
      if (!isWholeTaka(raw.pricePerMon, MAX_PRICE_PER_MON) || !isRealDay(raw.date)) return null;
      // An unknown buyer type is left out (the sale then counts as "other"), not a reason to drop the sale.
      const buyerType = (BUYER_TYPES as readonly unknown[]).includes(raw.buyerType) ? (raw.buyerType as string) : undefined;
      return {
        id,
        kind: 'log_sale',
        seasonId,
        crop,
        quantityMon,
        pricePerMon: raw.pricePerMon,
        ...(buyerType ? { buyerType } : {}),
        date: raw.date,
      };
    }
    case 'set_sowing_date': {
      const seasonId = seasonIdOf(raw.seasonId);
      const crop = optionalCrop(raw.crop);
      if (seasonId === false || crop === false || !isRealDay(raw.sowingDate)) return null;
      return { id, kind: 'set_sowing_date', seasonId, crop, sowingDate: raw.sowingDate };
    }
    case 'remember_fact': {
      const text = cleanMemoryText(raw.text);
      if (!text || !isMemoryCategory(raw.category)) return null;
      return { id, kind: 'remember_fact', text, category: raw.category };
    }
    default:
      return null;
  }
};

/** The proposals worth showing: malformed ones and repeated ids dropped, at most 3. */
export const cleanProposals = (value: unknown): AssistantProposal[] => {
  if (!Array.isArray(value)) return [];
  const out: AssistantProposal[] = [];
  for (const item of value) {
    if (out.length >= MAX_PROPOSALS) break;
    const p = cleanProposal(item);
    if (p && !out.some((o) => o.id === p.id)) out.push(p);
  }
  return out;
};

/** Check one screen to open. Null when malformed or unknown. */
export const cleanOpenScreen = (raw: unknown): OpenScreen | null => {
  if (!isRecord(raw)) return null;
  const optional = (value: unknown, max: number): string | undefined | false => {
    if (value === undefined || value === null) return undefined;
    return lineOrNull(value, max) ?? false;
  };
  switch (raw.screen) {
    case 'crop_doctor_camera':
    case 'gov_schemes':
    case 'weather':
      return { screen: raw.screen };
    case 'dose_calculator': {
      const product = optional(raw.product, TEXT_SHORT_MAX);
      const crop = optional(raw.crop, CROP_KEY_MAX);
      if (product === false || crop === false) return null;
      return { screen: 'dose_calculator', ...(product ? { product } : {}), ...(crop ? { crop } : {}) };
    }
    case 'profit': {
      const crop = optional(raw.crop, CROP_KEY_MAX);
      if (crop === false) return null;
      return { screen: 'profit', ...(crop ? { crop } : {}) };
    }
    case 'expert_request': {
      if (!isRecord(raw.seed)) return null;
      const category = optional(raw.seed.category, TEXT_SHORT_MAX);
      const crop = optional(raw.seed.crop, CROP_KEY_MAX);
      // The summary may hold line breaks; keep it as given but trimmed and bounded.
      let diagnosisSummary: string | undefined | false;
      if (raw.seed.diagnosisSummary === undefined || raw.seed.diagnosisSummary === null) diagnosisSummary = undefined;
      else if (typeof raw.seed.diagnosisSummary !== 'string') diagnosisSummary = false;
      else {
        const text = raw.seed.diagnosisSummary.trim();
        diagnosisSummary = text.length >= 1 && text.length <= DIAGNOSIS_SUMMARY_MAX ? text : false;
      }
      if (category === false || crop === false || diagnosisSummary === false) return null;
      return {
        screen: 'expert_request',
        seed: {
          ...(category ? { category } : {}),
          ...(crop ? { crop } : {}),
          ...(diagnosisSummary ? { diagnosisSummary } : {}),
        },
      };
    }
    default:
      return null;
  }
};

/** The screens worth offering: malformed ones and repeats of the same screen dropped, at most 2. */
export const cleanOpenScreens = (value: unknown): OpenScreen[] => {
  if (!Array.isArray(value)) return [];
  const out: OpenScreen[] = [];
  for (const item of value) {
    if (out.length >= MAX_OPEN_SCREENS) break;
    const s = cleanOpenScreen(item);
    if (s && !out.some((o) => o.screen === s.screen)) out.push(s);
  }
  return out;
};

/**
 * The date rules that depend on today (a Dhaka YYYY-MM-DD). Returns a short
 * reason, or null when the dates are fine:
 *  - a reminder is today or later, at most 365 days ahead;
 *  - a cost, sale or sowing date is not in the future and not older than 730 days.
 */
export const proposalDateProblem = (p: AssistantProposal, today: string): string | null => {
  if (p.kind === 'remember_fact') return null;
  if (p.kind === 'add_reminder') {
    if (p.dueDate < today) return 'reminder_in_past';
    if (p.dueDate > addDaysToDateString(today, REMINDER_MAX_DAYS_AHEAD)) return 'reminder_too_far';
    return null;
  }
  const date = p.kind === 'set_sowing_date' ? p.sowingDate : p.date;
  if (date > today) return 'date_in_future';
  if (date < addDaysToDateString(today, -PAST_DATE_MAX_DAYS)) return 'date_too_old';
  return null;
};
