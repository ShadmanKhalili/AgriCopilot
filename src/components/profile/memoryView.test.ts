import { describe, expect, it } from 'vitest';
import type { MemoryFact } from '../../services/assistantMemory';
import {
  activeFacts,
  canAddFact,
  categoryLabel,
  checkFactText,
  countText,
  factTextMessage,
  groupFacts,
  memoryErrorMessage,
  textCounter,
  textProblemMessage,
} from './memoryView';

const fact = (id: string, category: MemoryFact['category'], updatedAt: string, active = true): MemoryFact => ({
  id,
  text: `fact ${id}`,
  category,
  source: 'farmer_said',
  createdAt: updatedAt,
  updatedAt,
  active,
});

describe('checkFactText', () => {
  it('accepts and tidies 3..200 characters', () => {
    expect(checkFactText('  আমার   জমি বন্যায় ডোবে ')).toEqual({ ok: true, text: 'আমার জমি বন্যায় ডোবে' });
    expect(checkFactText('abc').ok).toBe(true);
    expect(checkFactText('a'.repeat(200)).ok).toBe(true);
  });
  it('refuses too short and too long', () => {
    expect(checkFactText('')).toEqual({ ok: false, problem: 'too_short' });
    expect(checkFactText(' ab ')).toEqual({ ok: false, problem: 'too_short' });
    expect(checkFactText('a'.repeat(201))).toEqual({ ok: false, problem: 'too_long' });
  });
});

describe('messages', () => {
  it('uses Bangla numerals in Bangla', () => {
    expect(textProblemMessage('too_short', 'bn')).toContain('৩');
    expect(textProblemMessage('too_long', 'bn')).toContain('২০০');
    expect(textProblemMessage('too_long', 'en')).toContain('200');
    expect(textCounter('abcd', 'bn')).toBe('৪/২০০');
    expect(countText(12, 'bn')).toBe('১২টি কথা');
    expect(countText(1, 'en')).toBe('1 thing');
  });
  it('gives a message only for a bad text', () => {
    expect(factTextMessage('ab', 'en')).toContain('at least 3');
    expect(factTextMessage('abc', 'en')).toBeNull();
  });
  it('maps service error codes', () => {
    expect(memoryErrorMessage(new Error('memory_full'), 'en')).toContain('full');
    expect(memoryErrorMessage(new Error('memory_text_invalid'), 'bn')).toContain('অক্ষর');
    expect(memoryErrorMessage(new Error('permission-denied'), 'en')).toContain('Could not save');
    expect(memoryErrorMessage('x', 'bn')).toContain('সংরক্ষণ');
  });
});

describe('groupFacts', () => {
  const facts = [
    fact('a', 'crop', '2026-11-01T00:00:00.000Z'),
    fact('b', 'farm', '2026-11-02T00:00:00.000Z'),
    fact('c', 'crop', '2026-11-03T00:00:00.000Z'),
    fact('d', 'water', '2026-11-04T00:00:00.000Z', false),
    fact('e', 'other', '2026-11-05T00:00:00.000Z'),
  ];
  it('drops switched-off facts', () => {
    expect(activeFacts(facts).map((f) => f.id)).toEqual(['a', 'b', 'c', 'e']);
  });
  it('orders groups by category order and facts newest first', () => {
    const groups = groupFacts(facts, 'bn');
    expect(groups.map((g) => g.category)).toEqual(['farm', 'crop', 'other']);
    expect(groups[1].facts.map((f) => f.id)).toEqual(['c', 'a']);
    expect(groups[0].label).toBe(categoryLabel('farm', 'bn'));
    expect(groups[0].label).toBe('খামার ও জমি');
  });
  it('returns nothing for an empty list', () => {
    expect(groupFacts([], 'en')).toEqual([]);
  });
});

describe('canAddFact', () => {
  it('stops at the limit', () => {
    expect(canAddFact([])).toBe(true);
    const full = Array.from({ length: 200 }, (_, i) => fact(`f${i}`, 'farm', '2026-11-01T00:00:00.000Z'));
    expect(canAddFact(full)).toBe(false);
  });
});
