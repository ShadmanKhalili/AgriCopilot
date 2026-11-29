import { describe, expect, it } from 'vitest';
import {
  cleanOpenScreen,
  cleanProposal,
  isRealDay,
  proposalDateProblem,
} from './assistantProposal';

describe('isRealDay', () => {
  it('accepts real days and rejects the rest', () => {
    expect(isRealDay('2028-02-29')).toBe(true);
    expect(isRealDay('2026-02-29')).toBe(false);
    expect(isRealDay('2026-04-31')).toBe(false);
    expect(isRealDay('2026-13-01')).toBe(false);
    expect(isRealDay('2026-1-1')).toBe(false);
    expect(isRealDay(20261129)).toBe(false);
    expect(isRealDay(null)).toBe(false);
  });
});

describe('cleanProposal', () => {
  it('rejects non-objects, a bad id and an unknown kind', () => {
    expect(cleanProposal(null)).toBeNull();
    expect(cleanProposal([])).toBeNull();
    expect(cleanProposal({ id: 'short', kind: 'remember_fact', text: 'hello there', category: 'farm' })).toBeNull();
    expect(cleanProposal({ id: 'x'.repeat(41), kind: 'remember_fact', text: 'hello there', category: 'farm' })).toBeNull();
    expect(cleanProposal({ id: 'prop_1234', kind: 'wipe' })).toBeNull();
  });

  it('is idempotent on a clean proposal', () => {
    const p = cleanProposal({ id: 'prop_1234', kind: 'log_cost', seasonId: 's1', crop: 'potato', category: 'seeds', amount: 50, date: '2026-11-29', note: ' hi ' });
    expect(p).toMatchObject({ note: 'hi' });
    expect(cleanProposal(p)).toEqual(p);
  });

  it('drops a non-string note or crop rather than guessing', () => {
    const base = { id: 'prop_1234', kind: 'log_cost', seasonId: 's1', crop: null, category: 'seeds', amount: 50, date: '2026-11-29' };
    expect(cleanProposal({ ...base, note: 5 })).toBeNull();
    expect(cleanProposal({ ...base, crop: 5 })).toBeNull();
    expect(cleanProposal({ ...base, crop: 'x'.repeat(65) })).toBeNull();
  });
});

describe('cleanOpenScreen', () => {
  it('handles the argument-less screens and rejects unknown ones', () => {
    for (const screen of ['crop_doctor_camera', 'gov_schemes', 'weather']) {
      expect(cleanOpenScreen({ screen, junk: 1 })).toEqual({ screen });
    }
    expect(cleanOpenScreen({ screen: 'settings' })).toBeNull();
    expect(cleanOpenScreen('weather')).toBeNull();
  });

  it('allows an empty expert seed and drops a seed summary over 2000 characters', () => {
    expect(cleanOpenScreen({ screen: 'expert_request', seed: {} })).toEqual({ screen: 'expert_request', seed: {} });
    expect(cleanOpenScreen({ screen: 'expert_request', seed: { diagnosisSummary: 'x'.repeat(2001) } })).toBeNull();
  });
});

describe('proposalDateProblem', () => {
  const today = '2026-11-29';
  const cost = (date: string) => ({ id: 'prop_1234', kind: 'log_cost' as const, seasonId: 's', crop: null, category: 'seeds' as const, amount: 1, date });

  it('keeps reminders between today and 365 days ahead', () => {
    const r = (dueDate: string) => ({ id: 'prop_1234', kind: 'add_reminder' as const, title: 't', dueDate });
    expect(proposalDateProblem(r('2026-11-29'), today)).toBeNull();
    expect(proposalDateProblem(r('2027-11-29'), today)).toBeNull();
    expect(proposalDateProblem(r('2026-11-28'), today)).toBe('reminder_in_past');
    expect(proposalDateProblem(r('2027-11-30'), today)).toBe('reminder_too_far');
  });

  it('refuses future and very old dates for everything else', () => {
    expect(proposalDateProblem(cost('2026-11-29'), today)).toBeNull();
    expect(proposalDateProblem(cost('2026-11-30'), today)).toBe('date_in_future');
    expect(proposalDateProblem(cost('2024-11-28'), today)).toBe('date_too_old');
    expect(proposalDateProblem({ id: 'prop_1234', kind: 'set_sowing_date', seasonId: 's', crop: null, sowingDate: '2026-12-01' }, today)).toBe('date_in_future');
  });

  it('has no date rule for a remembered fact', () => {
    expect(proposalDateProblem({ id: 'prop_1234', kind: 'remember_fact', text: 'abc', category: 'farm' }, today)).toBeNull();
  });
});
