import { describe, expect, it } from 'vitest';
import { CROP_SCHEDULES } from '../data/cropCalendars';
import { calendarKeyForCrop, homeCalendarMode, seasonStageView, withStageDone } from './seasonStage';

// Paddy: stages on days 1, 15, 40, 75, 110 after sowing; 120 days in all.
const paddy = (over: { sowingDate?: string; completedStages?: number[]; crop?: string } = {}) => ({
  crop: 'paddy_boro',
  sowingDate: '2026-11-01',
  ...over,
});

describe('calendarKeyForCrop', () => {
  it('maps the profit crop keys to the calendar key', () => {
    expect(calendarKeyForCrop('paddy_boro')).toBe('paddy');
    expect(calendarKeyForCrop('paddy_aman')).toBe('paddy');
    expect(calendarKeyForCrop('potato')).toBe('potato');
  });
  it('is null for a crop with no calendar', () => {
    expect(calendarKeyForCrop('mystery')).toBeNull();
    expect(calendarKeyForCrop('')).toBeNull();
  });
});

describe('seasonStageView: when there is nothing to show', () => {
  it('is null with no calendar for the crop', () => {
    expect(seasonStageView({ crop: 'mystery', sowingDate: '2026-11-01' }, '2026-11-12')).toBeNull();
  });
  it('is null with no sowing date or one that is not a real day', () => {
    expect(seasonStageView({ crop: 'paddy_boro' }, '2026-11-12')).toBeNull();
    expect(seasonStageView(paddy({ sowingDate: 'last week' }), '2026-11-12')).toBeNull();
    expect(seasonStageView(paddy({ sowingDate: '2026-02-31' }), '2026-11-12')).toBeNull();
  });
  it('is null when today is not a date', () => {
    expect(seasonStageView(paddy(), 'today')).toBeNull();
  });
});

describe('seasonStageView: a sown season', () => {
  it('counts the sowing day as day 1 and finds the current stage', () => {
    const sowingDay = seasonStageView(paddy(), '2026-11-01')!;
    expect(sowingDay.dayN).toBe(1);
    expect(sowingDay.stageIndex).toBe(0);
    expect(sowingDay.calendarKey).toBe('paddy');

    // 2026-11-15 is day 15: stage 1 has just started.
    const day15 = seasonStageView(paddy(), '2026-11-15')!;
    expect(day15.dayN).toBe(15);
    expect(day15.stageIndex).toBe(1);

    // Day 14 is still stage 0.
    expect(seasonStageView(paddy(), '2026-11-14')!.stageIndex).toBe(0);
  });

  it('lists every stage with its date and distance from today', () => {
    const view = seasonStageView(paddy(), '2026-11-12')!;
    expect(view.stages).toHaveLength(CROP_SCHEDULES.paddy.stages.length);
    const second = view.stages[1];
    expect(second.index).toBe(1);
    expect(second.day).toBe(15);
    expect(second.dueDate).toBe('2026-11-15');
    expect(second.daysFromToday).toBe(3);
    expect(second.done).toBe(false);
    expect(second.title.bn).toBe(CROP_SCHEDULES.paddy.stages[1].stageNameBn);
    expect(second.detail.en).toBe(CROP_SCHEDULES.paddy.stages[1].actionEn);
    expect(second.type).toBe(CROP_SCHEDULES.paddy.stages[1].type);
  });

  it('marks the stages the farmer ticked, whatever order or repeats they were saved in', () => {
    const view = seasonStageView(paddy({ completedStages: [1, 0, 1] }), '2026-11-12')!;
    expect(view.stages.map((s) => s.done)).toEqual([true, true, false, false, false]);
  });

  it('ignores junk in the ticked list', () => {
    const view = seasonStageView(paddy({ completedStages: [-1, 1.5, 99, 2] as number[] }), '2026-11-12')!;
    expect(view.stages.filter((s) => s.done).map((s) => s.index)).toEqual([2]);
  });

  it('puts stages within a week either side in dueSoon, soonest first, and leaves out done ones', () => {
    // Today is day 12: stage 0 (day 1) is 11 days overdue, stage 1 (day 15) is in 3 days.
    expect(seasonStageView(paddy(), '2026-11-12')!.dueSoon.map((s) => s.index)).toEqual([1]);
    // Day 17: stage 1 is 2 days overdue; stage 2 (day 40) is far away.
    const late = seasonStageView(paddy(), '2026-11-17')!;
    expect(late.dueSoon.map((s) => [s.index, s.daysFromToday])).toEqual([[1, -2]]);
    // Ticked: gone.
    expect(seasonStageView(paddy({ completedStages: [1] }), '2026-11-17')!.dueSoon).toEqual([]);
    // Exactly a week overdue still counts; eight days does not.
    expect(seasonStageView(paddy(), '2026-11-22')!.dueSoon.map((s) => s.index)).toEqual([1]);
    expect(seasonStageView(paddy(), '2026-11-23')!.dueSoon).toEqual([]);
    // Exactly a week ahead counts (stage 2 is due 2026-12-10); eight days does not.
    expect(seasonStageView(paddy(), '2026-12-03')!.dueSoon.map((s) => s.index)).toEqual([2]);
    expect(seasonStageView(paddy(), '2026-12-02')!.dueSoon).toEqual([]);
  });

  it('puts the most overdue stage first when more than one is due', () => {
    // Day 8: stage 0 (day 1) is 7 days overdue and stage 1 (day 15) is 7 days ahead.
    const view = seasonStageView(paddy(), '2026-11-08')!;
    expect(view.dueSoon.map((s) => [s.index, s.daysFromToday])).toEqual([[0, -7], [1, 7]]);
  });

  it('works out progress from the calendar duration', () => {
    const view = seasonStageView(paddy(), '2026-12-30')!; // day 60 of 120
    expect(view.dayN).toBe(60);
    expect(view.durationDays).toBe(120);
    expect(view.progress).toBeCloseTo(0.5, 5);
    expect(view.finished).toBe(false);
    expect(view.stageIndex).toBe(2); // day 40 stage
  });

  it('is finished once day N is past the duration, with progress held at 1', () => {
    const lastDay = seasonStageView(paddy(), '2027-02-28')!; // day 120
    expect(lastDay.dayN).toBe(120);
    expect(lastDay.finished).toBe(false);
    expect(lastDay.progress).toBe(1);
    const after = seasonStageView(paddy(), '2027-03-01')!; // day 121
    expect(after.finished).toBe(true);
    expect(after.progress).toBe(1);
    expect(after.stageIndex).toBe(4);
    expect(after.dueSoon).toEqual([]); // the day-110 stage is 11 days back: too old to nag about
  });

  it('keeps the same stages for a crop saved under a profit key', () => {
    const boro = seasonStageView(paddy({ crop: 'paddy_boro' }), '2026-11-12')!;
    const aman = seasonStageView(paddy({ crop: 'paddy_aman' }), '2026-11-12')!;
    expect(aman.stages).toEqual(boro.stages);
  });
});

describe('seasonStageView: before sowing', () => {
  it('flags notSownYet, says how long to sowing, and has nothing due', () => {
    const view = seasonStageView(paddy({ sowingDate: '2026-11-10' }), '2026-11-07')!;
    expect(view.notSownYet).toBe(true);
    expect(view.daysToSowing).toBe(3);
    expect(view.dayN).toBe(0);
    expect(view.stageIndex).toBe(-1);
    expect(view.progress).toBe(0);
    expect(view.finished).toBe(false);
    expect(view.dueSoon).toEqual([]);
    expect(view.stages).toHaveLength(CROP_SCHEDULES.paddy.stages.length);
  });

  it('is sown on the sowing day itself', () => {
    const view = seasonStageView(paddy({ sowingDate: '2026-11-10' }), '2026-11-10')!;
    expect(view.notSownYet).toBe(false);
    expect(view.daysToSowing).toBe(0);
    expect(view.dayN).toBe(1);
    expect(view.dueSoon.map((s) => s.index)).toEqual([0]);
  });
});

describe('withStageDone', () => {
  it('ticks a stage, keeping the list sorted and without repeats', () => {
    expect(withStageDone([3], 1, true)).toEqual([1, 3]);
    expect(withStageDone([1, 3], 1, true)).toEqual([1, 3]);
    expect(withStageDone(undefined, 2, true)).toEqual([2]);
  });
  it('un-ticks a stage, down to an empty list', () => {
    expect(withStageDone([1, 3], 1, false)).toEqual([3]);
    expect(withStageDone([3], 3, false)).toEqual([]);
    expect(withStageDone([], 3, false)).toEqual([]);
  });
  it('never returns a number that is not a stage index', () => {
    expect(withStageDone([1], 99, true)).toEqual([1]);
    expect(withStageDone([1], -1, true)).toEqual([1]);
  });
  it('does not change the list it is given', () => {
    const list = [2, 4];
    withStageDone(list, 0, true);
    expect(list).toEqual([2, 4]);
  });
});

describe('homeCalendarMode', () => {
  it('uses the device plan only when there is no active season', () => {
    expect(homeCalendarMode(null, '2026-11-12')).toBe('device-plan');
    expect(homeCalendarMode(undefined, '2026-11-12')).toBe('device-plan');
  });
  it('asks for the sowing date of a calendar season that has none (or a broken one)', () => {
    expect(homeCalendarMode({ crop: 'paddy_boro' }, '2026-11-12')).toBe('ask-sowing');
    expect(homeCalendarMode({ crop: 'paddy_boro', sowingDate: '2026-02-31' }, '2026-11-12')).toBe('ask-sowing');
  });
  it('follows the season once it has a sowing date', () => {
    expect(homeCalendarMode({ crop: 'paddy_boro', sowingDate: '2026-11-10' }, '2026-11-12')).toBe('season');
    expect(homeCalendarMode({ crop: 'potato', sowingDate: '2026-12-01' }, '2026-11-12')).toBe('season');
  });
  it('shows nothing for a season whose crop has no calendar', () => {
    expect(homeCalendarMode({ crop: 'mystery', sowingDate: '2026-11-10' }, '2026-11-12')).toBe('nothing');
  });
});
