import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantProposal } from '../constants/assistant';

const m = vi.hoisted(() => ({
  listSeasons: vi.fn(),
  addExpense: vi.fn(),
  listSales: vi.fn(),
  addSale: vi.fn(),
  updateSeasonProgress: vi.fn(),
  addFact: vi.fn(),
  addReminderTask: vi.fn(),
}));

vi.mock('./seasons', () => ({ listSeasons: m.listSeasons, addExpense: m.addExpense }));
vi.mock('./farmRecord', () => ({
  listSales: m.listSales,
  addSale: m.addSale,
  updateSeasonProgress: m.updateSeasonProgress,
}));
vi.mock('./assistantMemory', () => ({ addFact: m.addFact }));
vi.mock('./farmTasks', () => ({ addReminderTask: m.addReminderTask }));

import {
  answerToolCalls,
  describeProposal,
  executeProposal,
  formatProposalDate,
  lateFailureMessage,
  mapProposalError,
  outcomeOf,
  previousSowingDate,
  previousSowingLine,
  proposalSummary,
  proposalToolCall,
  resultMessage,
} from './assistantActions';
import { cleanToolCalls } from '../../netlify/functions/_shared/assistant-memory-model';

const TODAY = '2026-11-29';
const opts = { today: TODAY, writeTimeoutMs: 30 };

const season = { id: 's1', crop: 'potato', landSize: 1, landUnit: 'bigha', expectedYieldMon: 100, expectedPricePerMon: 800, plannedCost: 5000, createdAt: 'a', updatedAt: 'b' };

const cost: AssistantProposal = {
  id: 'prop_cost01',
  kind: 'log_cost',
  seasonId: 's1',
  crop: 'potato',
  category: 'fertilizer',
  amount: 900,
  date: TODAY,
};
const sale: AssistantProposal = {
  id: 'prop_sale01',
  kind: 'log_sale',
  seasonId: 's1',
  crop: 'potato',
  quantityMon: 10,
  pricePerMon: 1200,
  buyerType: 'trader',
  date: '2026-11-28',
};
const sowing: AssistantProposal = { id: 'prop_sow001', kind: 'set_sowing_date', seasonId: 's1', crop: 'potato', sowingDate: '2026-11-20' };
const reminder: AssistantProposal = { id: 'prop_rem001', kind: 'add_reminder', title: 'সেচ দিন', dueDate: '2026-12-02', crop: 'potato' };
const fact: AssistantProposal = { id: 'prop_fact01', kind: 'remember_fact', text: 'আমার জমি বন্যায় ডোবে', category: 'farm' };

const firestoreError = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  vi.resetAllMocks();
  m.listSeasons.mockResolvedValue([season]);
  m.listSales.mockResolvedValue([]);
  m.addExpense.mockReturnValue({ item: { id: 'exp1' }, saved: Promise.resolve() });
  m.addSale.mockReturnValue({ item: { id: 'sale1' }, saved: Promise.resolve() });
  m.updateSeasonProgress.mockReturnValue({ item: { id: 's1' }, saved: Promise.resolve() });
  m.addFact.mockResolvedValue('fact1');
  m.addReminderTask.mockReturnValue({ id: 'task1', saved: Promise.resolve() });
});

describe('executeProposal: log_cost', () => {
  it('saves the cost on the farmer\'s own season', async () => {
    const out = await executeProposal('u1', { ...cost, note: 'ইউরিয়া' }, opts);
    expect(out).toEqual({ ok: true, savedId: 'exp1' });
    expect(m.addExpense).toHaveBeenCalledWith('u1', 's1', { category: 'fertilizer', amount: 900, note: 'ইউরিয়া', date: TODAY });
  });

  it('sends an empty note when there is none', async () => {
    await executeProposal('u1', cost, opts);
    expect(m.addExpense.mock.calls[0][2].note).toBe('');
  });

  it('says no_season when the proposal has none, or the season is not the farmer\'s', async () => {
    expect(await executeProposal('u1', { ...cost, seasonId: null }, opts)).toEqual({ ok: false, reason: 'no_season' });
    expect(await executeProposal('u1', { ...cost, seasonId: 'someone-elses' }, opts)).toEqual({ ok: false, reason: 'no_season' });
    expect(m.addExpense).not.toHaveBeenCalled();
  });

  it('refuses bad input on the client without touching the services', async () => {
    const bad: AssistantProposal[] = [
      { ...cost, amount: 0 },
      { ...cost, amount: 12.5 },
      { ...cost, amount: 10_000_001 },
      { ...cost, category: 'gold' as never },
      { ...cost, date: '2026-12-01' }, // future
      { ...cost, date: '2026-02-30' },
      { ...cost, date: '2020-01-01' }, // too old
      { ...cost, note: 'x'.repeat(201) },
      { ...cost, id: 'x' },
    ];
    for (const p of bad) expect(await executeProposal('u1', p, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(m.listSeasons).not.toHaveBeenCalled();
    expect(m.addExpense).not.toHaveBeenCalled();
  });

  it('accepts the boundaries: amount 1 and 10,000,000, a date 730 days back', async () => {
    expect((await executeProposal('u1', { ...cost, amount: 1 }, opts)).ok).toBe(true);
    expect((await executeProposal('u1', { ...cost, amount: 10_000_000 }, opts)).ok).toBe(true);
    expect((await executeProposal('u1', { ...cost, date: '2024-11-29' }, opts)).ok).toBe(true);
  });
});

describe('executeProposal: log_sale', () => {
  it('saves the sale with its buyer type', async () => {
    const out = await executeProposal('u1', sale, opts);
    expect(out).toEqual({ ok: true, savedId: 'sale1' });
    expect(m.addSale).toHaveBeenCalledWith('u1', 's1', { quantityMon: 10, pricePerMon: 1200, buyerType: 'trader', date: '2026-11-28' });
  });

  it('uses "other" when no buyer type was given', async () => {
    const { buyerType: _omit, ...noBuyer } = sale as Extract<AssistantProposal, { kind: 'log_sale' }>;
    await executeProposal('u1', noBuyer as AssistantProposal, opts);
    expect(m.addSale.mock.calls[0][2].buyerType).toBe('other');
  });

  it('refuses a future sale, a zero quantity, and a season already holding 50 sales', async () => {
    expect(await executeProposal('u1', { ...sale, date: '2026-11-30' }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...sale, quantityMon: 0 }, opts)).toEqual({ ok: false, reason: 'invalid' });
    m.listSales.mockResolvedValue(new Array(50).fill({}));
    expect(await executeProposal('u1', sale, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(m.addSale).not.toHaveBeenCalled();
  });

  it('says invalid when the service refuses the sale, no_season for an unknown season', async () => {
    m.addSale.mockReturnValue(null);
    expect(await executeProposal('u1', sale, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...sale, seasonId: 'zzz' }, opts)).toEqual({ ok: false, reason: 'no_season' });
  });
});

describe('executeProposal: set_sowing_date', () => {
  it('updates only the sowing date, passing the season it just read', async () => {
    const out = await executeProposal('u1', sowing, opts);
    expect(out).toEqual({ ok: true, savedId: 's1' });
    expect(m.updateSeasonProgress).toHaveBeenCalledWith('u1', 's1', { sowingDate: '2026-11-20' }, season);
  });

  it('refuses a sowing date after the harvest date, a future date, and a missing season', async () => {
    m.listSeasons.mockResolvedValue([{ ...season, harvestDate: '2026-11-10' }]);
    expect(await executeProposal('u1', sowing, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...sowing, sowingDate: '2026-12-01' }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...sowing, seasonId: null }, opts)).toEqual({ ok: false, reason: 'no_season' });
    expect(m.updateSeasonProgress).not.toHaveBeenCalled();
  });

  it('says invalid when the service returns null', async () => {
    m.updateSeasonProgress.mockReturnValue(null);
    expect(await executeProposal('u1', sowing, opts)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('executeProposal: add_reminder', () => {
  it('saves the reminder', async () => {
    const out = await executeProposal('u1', reminder, opts);
    expect(out).toEqual({ ok: true, savedId: 'task1' });
    expect(m.addReminderTask).toHaveBeenCalledWith('u1', { title: 'সেচ দিন', dueDate: '2026-12-02', crop: 'potato' });
  });

  it('leaves the crop out when there is none and needs no season', async () => {
    const { crop: _omit, ...plain } = reminder as Extract<AssistantProposal, { kind: 'add_reminder' }>;
    await executeProposal('u1', plain as AssistantProposal, opts);
    expect(m.addReminderTask.mock.calls[0][1]).toEqual({ title: 'সেচ দিন', dueDate: '2026-12-02' });
    expect(m.listSeasons).not.toHaveBeenCalled();
  });

  it('allows today and 365 days ahead, refuses the past and 366 days ahead', async () => {
    expect((await executeProposal('u1', { ...reminder, dueDate: TODAY }, opts)).ok).toBe(true);
    expect((await executeProposal('u1', { ...reminder, dueDate: '2027-11-29' }, opts)).ok).toBe(true);
    expect(await executeProposal('u1', { ...reminder, dueDate: '2026-11-28' }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...reminder, dueDate: '2027-11-30' }, opts)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('refuses an empty or over-long title', async () => {
    expect(await executeProposal('u1', { ...reminder, title: '  ' }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...reminder, title: 'x'.repeat(201) }, opts)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('executeProposal: remember_fact', () => {
  it('saves the fact', async () => {
    const out = await executeProposal('u1', fact, opts);
    expect(out).toEqual({ ok: true, savedId: 'fact1' });
    expect(m.addFact).toHaveBeenCalledWith('u1', 'আমার জমি বন্যায় ডোবে', 'farm');
  });

  it('refuses text under 3 or over 200 characters and an unknown category', async () => {
    expect(await executeProposal('u1', { ...fact, text: 'ab' }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...fact, text: 'x'.repeat(201) }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(await executeProposal('u1', { ...fact, category: 'weird' as never }, opts)).toEqual({ ok: false, reason: 'invalid' });
    expect(m.addFact).not.toHaveBeenCalled();
  });

  it('maps the memory service\'s short codes', async () => {
    m.addFact.mockRejectedValue(new Error('memory_text_invalid'));
    expect(await executeProposal('u1', fact, opts)).toEqual({ ok: false, reason: 'invalid' });
    m.addFact.mockRejectedValue(new Error('memory_full'));
    expect(await executeProposal('u1', fact, opts)).toEqual({ ok: false, reason: 'error' });
  });
});

describe('executeProposal: guards and errors', () => {
  it('refuses with no signed-in farmer', async () => {
    expect(await executeProposal(null, cost, opts)).toEqual({ ok: false, reason: 'denied' });
    expect(await executeProposal('', cost, opts)).toEqual({ ok: false, reason: 'denied' });
    expect(m.listSeasons).not.toHaveBeenCalled();
  });

  it('maps a Firestore refusal on the write to denied', async () => {
    m.addExpense.mockReturnValue({ item: { id: 'e' }, saved: Promise.reject(firestoreError('permission-denied')) });
    expect(await executeProposal('u1', cost, opts)).toEqual({ ok: false, reason: 'denied' });
  });

  it('maps unavailable to offline and invalid-argument to invalid', async () => {
    m.addReminderTask.mockReturnValue({ id: 't', saved: Promise.reject(firestoreError('unavailable')) });
    expect(await executeProposal('u1', reminder, opts)).toEqual({ ok: false, reason: 'offline' });
    m.addReminderTask.mockReturnValue({ id: 't', saved: Promise.reject(firestoreError('invalid-argument')) });
    expect(await executeProposal('u1', reminder, opts)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('maps a failed season read and a service that throws', async () => {
    m.listSeasons.mockRejectedValue(firestoreError('permission-denied'));
    expect(await executeProposal('u1', cost, opts)).toEqual({ ok: false, reason: 'denied' });
    m.listSeasons.mockResolvedValue([season]);
    m.addExpense.mockImplementation(() => {
      throw new Error('seasons: the cost is not valid');
    });
    expect(await executeProposal('u1', cost, opts)).toEqual({ ok: false, reason: 'invalid' });
    m.addExpense.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(await executeProposal('u1', cost, opts)).toEqual({ ok: false, reason: 'error' });
  });

  it('reports a write that never settles (no signal) as queued, not failed', async () => {
    m.addExpense.mockReturnValue({ item: { id: 'exp9' }, saved: new Promise(() => undefined) });
    expect(await executeProposal('u1', cost, opts)).toEqual({ ok: true, savedId: 'exp9', queued: true, settled: expect.any(Promise) });
    m.addFact.mockReturnValue(new Promise(() => undefined));
    expect(await executeProposal('u1', fact, opts)).toEqual({ ok: true, savedId: 'prop_fact01', queued: true, settled: expect.any(Promise) });
  });

  it('lets the caller watch a queued write: saved when the server accepts it later', async () => {
    let accept: () => void = () => undefined;
    m.addExpense.mockReturnValue({ item: { id: 'exp9' }, saved: new Promise<void>((resolve) => (accept = resolve)) });
    const out = await executeProposal('u1', cost, opts);
    expect(out.ok && out.queued).toBe(true);
    accept();
    await expect(out.ok ? out.settled : undefined).resolves.toBe('saved');
  });

  it('lets the caller watch a queued write: failed (and logged) when the server refuses it later', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      let refuse: (e: unknown) => void = () => undefined;
      m.addExpense.mockReturnValue({ item: { id: 'exp9' }, saved: new Promise<void>((_, reject) => (refuse = reject)) });
      const out = await executeProposal('u1', cost, opts);
      expect(out.ok && out.queued).toBe(true);
      refuse(firestoreError('permission-denied'));
      await expect(out.ok ? out.settled : undefined).resolves.toBe('failed');
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('a write that settles in time carries no settled promise', async () => {
    const out = await executeProposal('u1', cost, opts);
    expect(out).toEqual({ ok: true, savedId: 'exp1' });
  });

  it('does not write when the browser says it is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    try {
      expect(await executeProposal('u1', cost, opts)).toEqual({ ok: false, reason: 'offline' });
      expect(m.listSeasons).not.toHaveBeenCalled();
      expect(m.addExpense).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not touch the services for a proposal with an unknown kind', async () => {
    expect(await executeProposal('u1', { id: 'prop_zzz999', kind: 'nuke' } as never, opts)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('mapProposalError', () => {
  it('maps the codes', () => {
    expect(mapProposalError(firestoreError('permission-denied'))).toBe('denied');
    expect(mapProposalError(firestoreError('firestore/permission-denied'))).toBe('denied');
    expect(mapProposalError(firestoreError('unauthenticated'))).toBe('denied');
    expect(mapProposalError(firestoreError('unavailable'))).toBe('offline');
    expect(mapProposalError(firestoreError('deadline-exceeded'))).toBe('offline');
    expect(mapProposalError(firestoreError('invalid-argument'))).toBe('invalid');
    expect(mapProposalError(new Error('memory_id_invalid'))).toBe('invalid');
    expect(mapProposalError(new Error('something else'))).toBe('error');
    expect(mapProposalError(null)).toBe('error');
    expect(mapProposalError('x')).toBe('error');
  });
});

describe('describeProposal', () => {
  it('describes a cost in Bangla with Bangla numerals', () => {
    const d = describeProposal(cost, 'bn');
    expect(d.title).toBe('সার খরচ');
    expect(d.lines).toEqual(['পরিমাণ: ৳৯০০', 'তারিখ: ২৯ নভেম্বর ২০২৬', 'ফসল: আলু']);
  });

  it('describes a cost in English and keeps a note', () => {
    const d = describeProposal({ ...cost, note: 'urea', amount: 150000 }, 'en');
    expect(d.title).toBe('Fertiliser cost');
    expect(d.lines).toEqual(['Amount: ৳1,50,000', 'Date: 29 Nov 2026', 'Note: urea', 'Crop: Potato']);
  });

  it('describes a sale with its total and buyer', () => {
    const d = describeProposal(sale, 'bn');
    expect(d.title).toBe('ফসল বিক্রি');
    expect(d.lines).toEqual(['পরিমাণ: ১০ মণ', 'দাম: মণ ৳১,২০০', 'মোট: ৳১২,০০০', 'ক্রেতা: ফড়িয়া / পাইকার', 'তারিখ: ২৮ নভেম্বর ২০২৬', 'ফসল: আলু']);
    expect(describeProposal({ ...sale, quantityMon: 10.5 }, 'bn').lines[0]).toBe('পরিমাণ: ১০.৫ মণ');
  });

  it('describes sowing dates, reminders and facts', () => {
    expect(describeProposal(sowing, 'bn')).toEqual({ title: 'লাগানোর তারিখ', lines: ['তারিখ: ২০ নভেম্বর ২০২৬', 'ফসল: আলু'] });
    expect(describeProposal(reminder, 'bn')).toEqual({
      title: 'মনে করিয়ে দেওয়া',
      lines: ['সেচ দিন', 'তারিখ: ২ ডিসেম্বর ২০২৬', 'ফসল: আলু'],
    });
    expect(describeProposal(fact, 'en')).toEqual({ title: 'Remember', lines: ['আমার জমি বন্যায় ডোবে', 'Type: Farm and land'] });
  });

  it('never shows a raw crop key in Bangla, but maps a variant key and keeps free text', () => {
    expect(describeProposal({ ...cost, crop: 'paddy_boro' }, 'bn').lines).toContain('ফসল: ধান');
    expect(describeProposal({ ...cost, crop: 'lemon_tree' }, 'bn').lines.some((l) => l.startsWith('ফসল'))).toBe(false);
    expect(describeProposal({ ...cost, crop: 'লেবু' }, 'bn').lines).toContain('ফসল: লেবু');
    expect(describeProposal({ ...cost, crop: null }, 'bn').lines.some((l) => l.startsWith('ফসল'))).toBe(false);
  });
});

describe('formatProposalDate', () => {
  it('formats both languages and passes a bad string through', () => {
    expect(formatProposalDate('2026-01-05', 'bn')).toBe('৫ জানুয়ারি ২০২৬');
    expect(formatProposalDate('2026-01-05', 'en')).toBe('5 Jan 2026');
    expect(formatProposalDate('soon', 'bn')).toBe('soon');
    expect(formatProposalDate('2026-13-05', 'en')).toBe('2026-13-05');
  });
});

describe('resultMessage', () => {
  it('confirms a save in the form the spec shows', () => {
    expect(resultMessage(cost, 'done', 'bn')).toBe('✓ সেভ হয়েছে: সার খরচ ৳৯০০');
    expect(resultMessage(cost, 'done', 'en')).toBe('✓ Saved: Fertiliser cost ৳900');
  });

  it('says a declined card saved nothing', () => {
    expect(resultMessage(cost, 'declined', 'bn')).toBe('বাদ দেওয়া হলো');
    expect(resultMessage(cost, 'declined', 'en')).toMatch(/nothing was saved/);
  });

  it('summarises each kind', () => {
    expect(proposalSummary(sale, 'bn')).toBe('বিক্রি ১০ মণ, মণ ৳১,২০০');
    expect(proposalSummary(sowing, 'bn')).toBe('লাগানোর তারিখ ২০ নভেম্বর ২০২৬');
    expect(proposalSummary(reminder, 'bn')).toBe('মনে করিয়ে দেওয়া: সেচ দিন (২ ডিসেম্বর ২০২৬)');
    expect(proposalSummary(fact, 'bn')).toBe('মনে রাখা: আমার জমি বন্যায় ডোবে');
    expect(resultMessage(fact, 'done', 'en')).toBe('✓ Saved: Remember: আমার জমি বন্যায় ডোবে');
  });

  it('words a queued save as kept on the phone, never as saved', () => {
    const bn = resultMessage(cost, 'done', 'bn', true);
    expect(bn).toBe('ফোনে রাখা হয়েছে, ইন্টারনেট এলে জমা হবে: সার খরচ ৳৯০০');
    expect(bn).not.toMatch(/সেভ হয়েছে|✓/);
    const en = resultMessage(cost, 'done', 'en', true);
    expect(en).toMatch(/Kept on your phone/);
    expect(en).not.toMatch(/✓|^Saved/);
  });

  it('says in a follow-up line that a queued save did not go through', () => {
    expect(lateFailureMessage(cost, 'bn')).toMatch(/সেভ হয়নি.*সার খরচ ৳৯০০/);
    expect(lateFailureMessage(cost, 'en')).toMatch(/could not be saved.*Fertiliser cost ৳900/);
    expect(lateFailureMessage(cost, 'bn').length).toBeLessThan(4000);
  });

  it('gives an exact sentence for each failure reason, in both languages', () => {
    for (const reason of ['no_season', 'invalid', 'offline', 'denied', 'error', 'failed'] as const) {
      const bn = resultMessage(cost, reason, 'bn');
      const en = resultMessage(cost, reason, 'en');
      expect(bn).toMatch(/সেভ/);
      expect(en).toMatch(/saved|save/i);
      expect(bn).not.toMatch(/^✓/);
    }
    expect(resultMessage(cost, 'no_season', 'bn')).toMatch(/মৌসুম/);
  });

  it('every message fits a saved assistant message (1..4000 characters)', () => {
    const longFact: AssistantProposal = { ...fact, text: 'অ'.repeat(200) };
    expect(resultMessage(longFact, 'done', 'bn', true).length).toBeLessThan(4000);
  });
});

describe('proposalToolCall', () => {
  it('names the tool and records done / declined / failed', () => {
    expect(proposalToolCall(cost, 'done')).toEqual({ name: 'propose_log_cost', status: 'done' });
    expect(proposalToolCall(sale, 'declined')).toEqual({ name: 'propose_log_sale', status: 'declined' });
    expect(proposalToolCall(sowing, 'failed')).toEqual({ name: 'propose_set_sowing_date', status: 'failed' });
    expect(proposalToolCall(reminder, 'offline')).toEqual({ name: 'propose_add_reminder', status: 'failed' });
    expect(proposalToolCall(fact, 'done').name).toBe('propose_remember_fact');
  });

  it('survives the same cleaning the saved-message writer applies (so the rules accept it)', () => {
    for (const p of [cost, sale, sowing, reminder, fact]) {
      for (const outcome of ['done', 'declined', 'failed'] as const) {
        const call = proposalToolCall(p, outcome);
        expect(cleanToolCalls([call])).toEqual([call]);
      }
    }
  });

  it('records a queued save as confirmed (the rules allow it), not done', () => {
    expect(proposalToolCall(cost, 'done', true)).toEqual({ name: 'propose_log_cost', status: 'confirmed' });
    expect(cleanToolCalls([proposalToolCall(cost, 'done', true)])).toEqual([{ name: 'propose_log_cost', status: 'confirmed' }]);
    expect(proposalToolCall(cost, 'failed', true).status).toBe('failed');
  });

  it('outcomeOf maps a result', () => {
    expect(outcomeOf({ ok: true, savedId: 'x' })).toBe('done');
    expect(outcomeOf({ ok: false, reason: 'denied' })).toBe('failed');
  });
});

describe('answerToolCalls', () => {
  it('records a successful propose_* call as proposed, and leaves the rest alone', () => {
    const out = answerToolCalls([
      { name: 'get_my_money', status: 'done' },
      { name: 'propose_log_cost', status: 'done' },
      { name: 'propose_log_sale', status: 'failed' },
    ]);
    expect(out).toEqual([
      { name: 'get_my_money', status: 'done' },
      { name: 'propose_log_cost', status: 'proposed' },
      { name: 'propose_log_sale', status: 'failed' },
    ]);
    expect(cleanToolCalls(out)).toEqual(out);
    expect(answerToolCalls(undefined)).toEqual([]);
  });
});

describe('previousSowingDate', () => {
  it('returns the date the season has now when saving would change it', async () => {
    m.listSeasons.mockResolvedValue([{ ...season, sowingDate: '2026-11-01' }]);
    expect(await previousSowingDate('u1', sowing)).toBe('2026-11-01');
    expect(previousSowingLine('2026-11-01', 'bn')).toBe('আগের তারিখ: ১ নভেম্বর ২০২৬');
    expect(previousSowingLine('2026-11-01', 'en')).toBe('Previous date: 1 Nov 2026');
  });

  it('returns null when there is nothing to replace', async () => {
    expect(await previousSowingDate('u1', sowing)).toBeNull();
    m.listSeasons.mockResolvedValue([{ ...season, sowingDate: sowing.sowingDate }]);
    expect(await previousSowingDate('u1', sowing)).toBeNull();
    expect(await previousSowingDate('u1', { ...sowing, seasonId: null })).toBeNull();
    expect(await previousSowingDate('u1', cost)).toBeNull();
    expect(await previousSowingDate(null, sowing)).toBeNull();
  });

  it('throws when the seasons cannot be read, so the card does not let the farmer overwrite unseen', async () => {
    m.listSeasons.mockRejectedValue(firestoreError('unavailable'));
    await expect(previousSowingDate('u1', sowing)).rejects.toBeTruthy();
  });
});
