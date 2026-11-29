/**
 * "What I remember": the pure parts of the memory card (checking a typed fact,
 * grouping by category, the words for each error). No network, no React.
 */

import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  MEMORY_FACT_LIMIT,
  MEMORY_TEXT_MAX,
  MEMORY_TEXT_MIN,
  type MemoryCategory,
  type MemoryFact,
} from '../../services/assistantMemory';
import { cleanMemoryText, tidyLine } from '../../../netlify/functions/_shared/assistant-memory-model';
import { toBn } from '../../utils/banglaNum';

type Lang = 'bn' | 'en';

export type FactTextProblem = 'too_short' | 'too_long';

export type FactTextCheck = { ok: true; text: string } | { ok: false; problem: FactTextProblem };

/** Check what the farmer typed: 3 to 200 characters after tidying. */
export const checkFactText = (value: string): FactTextCheck => {
  const clean = cleanMemoryText(value);
  if (clean) return { ok: true, text: clean };
  return { ok: false, problem: tidyLine(value).length > MEMORY_TEXT_MAX ? 'too_long' : 'too_short' };
};

const num = (n: number, lang: Lang): string => (lang === 'bn' ? toBn(n) : String(n));

/** The message under the text box for a problem. */
export const textProblemMessage = (problem: FactTextProblem, lang: Lang): string => {
  const min = num(MEMORY_TEXT_MIN, lang);
  const max = num(MEMORY_TEXT_MAX, lang);
  if (problem === 'too_short') {
    return lang === 'bn' ? `কমপক্ষে ${min}টি অক্ষর লিখুন।` : `Write at least ${min} characters.`;
  }
  return lang === 'bn' ? `সর্বোচ্চ ${max}টি অক্ষর লেখা যায়। একটু ছোট করুন।` : `At most ${max} characters. Please shorten it.`;
};

/** The problem message for what was typed, or null when it is fine. */
export const factTextMessage = (value: string, lang: Lang): string | null => {
  const check = checkFactText(value);
  return check.ok === false ? textProblemMessage(check.problem, lang) : null;
};

/** "১২/২০০" style counter. */
export const textCounter = (value: string, lang: Lang): string =>
  `${num(tidyLine(value).length, lang)}/${num(MEMORY_TEXT_MAX, lang)}`;

export const categoryLabel = (category: MemoryCategory, lang: Lang): string => MEMORY_CATEGORY_LABELS[category][lang];

export interface FactGroup {
  category: MemoryCategory;
  label: string;
  facts: MemoryFact[];
}

/** Facts the assistant uses (switched-off ones are not shown). Order is kept. */
export const activeFacts = (facts: readonly MemoryFact[]): MemoryFact[] => facts.filter((fact) => fact.active);

/**
 * Active facts grouped by category in the fixed category order, newest first
 * inside a group. Empty groups are left out.
 */
export const groupFacts = (facts: readonly MemoryFact[], lang: Lang): FactGroup[] => {
  const active = activeFacts(facts);
  const groups: FactGroup[] = [];
  for (const category of MEMORY_CATEGORIES) {
    const inCategory = active
      .filter((fact) => fact.category === category)
      .sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
      );
    if (inCategory.length > 0) groups.push({ category, label: categoryLabel(category, lang), facts: inCategory });
  }
  return groups;
};

/** "৩টি কথা" / "3 things". */
export const countText = (count: number, lang: Lang): string => {
  if (lang === 'bn') return `${toBn(count)}টি কথা`;
  return count === 1 ? '1 thing' : `${count} things`;
};

/** True while the farmer may still add one (the app keeps the limit; the rules do not). */
export const canAddFact = (facts: readonly MemoryFact[]): boolean => facts.length < MEMORY_FACT_LIMIT;

/** What the screen says for an error from the service (short codes) or a network failure. */
export const memoryErrorMessage = (error: unknown, lang: Lang): string => {
  const code = error instanceof Error ? error.message : '';
  if (code === 'memory_text_invalid') return textProblemMessage('too_short', lang);
  if (code === 'memory_full') {
    return lang === 'bn'
      ? `আর জায়গা নেই (${toBn(MEMORY_FACT_LIMIT)}টি)। আগে কিছু মুছুন।`
      : `The list is full (${MEMORY_FACT_LIMIT}). Delete one first.`;
  }
  return lang === 'bn' ? 'সংরক্ষণ করা গেল না। আবার চেষ্টা করুন।' : 'Could not save. Please try again.';
};

export const memoryLoadErrorMessage = (lang: Lang): string =>
  lang === 'bn'
    ? 'তালিকা আনা গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন।'
    : 'Could not load the list. Check your connection and try again.';
