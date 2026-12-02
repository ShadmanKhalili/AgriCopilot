import { describe, expect, it, vi } from 'vitest';

// The real words from the action service; only the services that talk to Firestore are replaced.
vi.mock('../../services/seasons', () => ({ listSeasons: vi.fn(), addExpense: vi.fn() }));
vi.mock('../../services/farmRecord', () => ({ listSales: vi.fn(), addSale: vi.fn(), updateSeasonProgress: vi.fn() }));
vi.mock('../../services/assistantMemory', () => ({ addFact: vi.fn() }));
vi.mock('../../services/farmTasks', () => ({ addReminderTask: vi.fn() }));

import { liveCardEndEntry, liveCardsLabels, liveOutcomeOf, visibleLiveCards } from './liveCardsView';
import { cleanToolCalls } from '../../../netlify/functions/_shared/assistant-memory-model';

const cost = { id: 'cost001', kind: 'log_cost', seasonId: 's1', crop: 'potato', category: 'fertilizer', amount: 900, date: '2026-11-29' } as any;

describe('visibleLiveCards', () => {
  const card = (id: string) => ({ id, kind: 'screen', screen: { screen: 'weather' } }) as any;

  it('shows at most 3, in the order given (newest first)', () => {
    expect(visibleLiveCards([card('a'), card('b'), card('c'), card('d')]).map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(visibleLiveCards([card('a')])).toHaveLength(1);
  });

  it('copes with nothing', () => {
    expect(visibleLiveCards(null)).toEqual([]);
    expect(visibleLiveCards(undefined)).toEqual([]);
    expect(visibleLiveCards([card('a')], 0)).toEqual([]);
  });
});

describe('liveOutcomeOf', () => {
  it('maps a card state to the way the session summary knows it', () => {
    expect(liveOutcomeOf({ status: 'saved' })).toBe('done');
    expect(liveOutcomeOf({ status: 'saved', queued: true })).toBe('done');
    expect(liveOutcomeOf({ status: 'declined' })).toBe('declined');
    expect(liveOutcomeOf({ status: 'failed', reason: 'offline' })).toBe('failed');
    expect(liveOutcomeOf({ status: 'failed', reason: 'no_season' })).toBe('failed');
  });

  it('is null while the card is waiting or saving', () => {
    expect(liveOutcomeOf({ status: 'idle' })).toBeNull();
    expect(liveOutcomeOf({ status: 'saving' })).toBeNull();
  });
});

describe('liveCardEndEntry', () => {
  it('writes the same line as the assistant screen after a save', () => {
    const entry = liveCardEndEntry({ proposal: cost, state: { status: 'saved' }, record: true }, 'bn')!;
    expect(entry.text).toBe('✓ সেভ হয়েছে: সার খরচ ৳৯০০');
    expect(entry.toolCalls).toEqual([{ name: 'propose_log_cost', status: 'done' }]);
  });

  it('says "no" and a failure', () => {
    expect(liveCardEndEntry({ proposal: cost, state: { status: 'declined' }, record: true }, 'bn')!.text).toBe('বাদ দেওয়া হলো');
    const failed = liveCardEndEntry({ proposal: cost, state: { status: 'failed', reason: 'offline' }, record: true }, 'bn')!;
    expect(failed.text).toContain('ইন্টারনেট নেই');
    expect(failed.toolCalls).toEqual([{ name: 'propose_log_cost', status: 'failed' }]);
  });

  it('does not call a save kept on the phone "saved"', () => {
    const entry = liveCardEndEntry({ proposal: cost, state: { status: 'saved', queued: true }, record: true }, 'bn')!;
    expect(entry.text).not.toContain('সেভ হয়েছে');
    expect(entry.text).toContain('ফোনে রাখা হয়েছে');
    expect(entry.toolCalls[0].status).toBe('confirmed');
  });

  it('tells a queued save that was refused later', () => {
    const entry = liveCardEndEntry({ proposal: cost, state: { status: 'failed', reason: 'error' }, record: true, late: true }, 'bn')!;
    expect(entry.text).toContain('শেষ পর্যন্ত সেভ হয়নি');
  });

  it('writes nothing for a repeated failure or an unfinished card', () => {
    expect(liveCardEndEntry({ proposal: cost, state: { status: 'failed', reason: 'error' }, record: false }, 'bn')).toBeNull();
    expect(liveCardEndEntry({ proposal: cost, state: { status: 'saving' }, record: true }, 'bn')).toBeNull();
  });

  it('writes English for an English farmer', () => {
    expect(liveCardEndEntry({ proposal: cost, state: { status: 'saved' }, record: true }, 'en')!.text).toMatch(/^✓ Saved: .+ cost ৳900$/);
  });

  it('the tool call it records is one the conversation accepts', () => {
    const entry = liveCardEndEntry({ proposal: cost, state: { status: 'saved' }, record: true }, 'bn')!;
    expect(cleanToolCalls(entry.toolCalls)).toEqual(entry.toolCalls);
  });
});

describe('liveCardsLabels', () => {
  it('has words in both languages, none empty', () => {
    for (const lang of ['bn', 'en'] as const) {
      const labels = liveCardsLabels(lang);
      Object.values(labels).forEach((text) => expect(text.length).toBeGreaterThan(3));
    }
    expect(liveCardsLabels('bn').dismiss).toBe('কার্ডটি বন্ধ করুন');
  });
});
