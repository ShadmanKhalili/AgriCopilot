import { describe, expect, it } from 'vitest';
import {
  dueFollowUps,
  expertSeedForWorse,
  offersExpert,
  offersReminder,
  recoveryInputFor,
} from './followUpView';

const task = (over: Record<string, unknown> = {}) => ({
  kind: 'follow_up' as const,
  status: 'open' as const,
  dueDate: '2026-12-02',
  ...over,
});

describe('dueFollowUps', () => {
  it('keeps open follow-ups due today or overdue, and drops reminders and future ones', () => {
    const list = [
      task({ id: 'a' }),
      task({ id: 'b', dueDate: '2026-11-30' }),
      task({ id: 'c', dueDate: '2026-12-05' }),
      task({ id: 'd', kind: 'reminder' }),
      task({ id: 'e', status: 'done' }),
    ];
    expect(dueFollowUps(list, '2026-12-02').map((t) => (t as { id?: string }).id)).toEqual(['a', 'b']);
  });
});

describe('recoveryInputFor', () => {
  it('writes the answer as the change, with no action', () => {
    expect(recoveryInputFor({ diagnosisId: 'd1' }, 'worse', '2026-12-02', 'bn')).toEqual({
      diagnosisId: 'd1',
      date: '2026-12-02',
      action: '',
      change: 'খারাপ হচ্ছে',
    });
    expect(recoveryInputFor({ diagnosisId: 'd1' }, 'better', '2026-12-02', 'en')?.change).toBe('Getting better');
  });

  it('is null without a diagnosis id', () => {
    expect(recoveryInputFor({}, 'same', '2026-12-02', 'bn')).toBeNull();
    expect(recoveryInputFor({ diagnosisId: '  ' }, 'same', '2026-12-02', 'bn')).toBeNull();
  });

  it('always has a non-empty change, so the log accepts it', () => {
    for (const id of ['better', 'same', 'worse'] as const) {
      expect(recoveryInputFor({ diagnosisId: 'd1' }, id, '2026-12-02', 'bn')?.change.length).toBeGreaterThan(0);
    }
  });
});

describe('follow-up offers', () => {
  it('offers the reminder unless the crop is better, and the expert only when worse', () => {
    expect(offersReminder('better')).toBe(false);
    expect(offersReminder('same')).toBe(true);
    expect(offersReminder('worse')).toBe(true);
    expect(offersExpert('worse')).toBe(true);
    expect(offersExpert('same')).toBe(false);
  });

  it('builds the expert seed with the crop and the worse-after-treatment note', () => {
    expect(expertSeedForWorse({ crop: 'tomato' }, 'bn')).toEqual({
      category: 'crop_disease',
      crop: 'tomato',
      diagnosisSummary: 'চিকিৎসার পরও খারাপ হচ্ছে',
    });
    expect(expertSeedForWorse({}, 'bn')).not.toHaveProperty('crop');
  });
});
