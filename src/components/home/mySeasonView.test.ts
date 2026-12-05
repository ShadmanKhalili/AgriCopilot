import { describe, expect, it } from 'vitest';
import {
  banglaOrdinal,
  buildMySeasonView,
  calendarKeyFor,
  dueWhenText,
  nextStep,
  pickActiveSeason,
  seasonDay,
  whenText,
  type ActiveSeasonLike,
} from './mySeasonView';
import { lightWord } from './todayLights';

const season = (over: Partial<ActiveSeasonLike> & { id: string }): ActiveSeasonLike => ({
  crop: 'paddy_boro',
  updatedAt: '2026-11-01T00:00:00Z',
  ...over,
});

describe('pickActiveSeason (same rule as the server)', () => {
  it('returns null for no seasons', () => {
    expect(pickActiveSeason([])).toBeNull();
  });
  it('takes the newest-updated season that is not harvested, whatever its stage', () => {
    const list = [
      season({ id: 'planned', stage: 'planned', updatedAt: '2026-12-01T00:00:00Z' }),
      season({ id: 'g-old', stage: 'growing', updatedAt: '2026-10-01T00:00:00Z' }),
      season({ id: 'g-new', stage: 'growing', updatedAt: '2026-11-15T00:00:00Z' }),
    ];
    expect(pickActiveSeason(list)?.id).toBe('planned');
  });
  it('works with no stage set', () => {
    const list = [season({ id: 'a', updatedAt: '2026-10-01T00:00:00Z' }), season({ id: 'b', updatedAt: '2026-11-01T00:00:00Z' })];
    expect(pickActiveSeason(list)?.id).toBe('b');
  });
  it('never picks a harvested season (stage, or a real harvest day)', () => {
    const list = [
      season({ id: 'h1', stage: 'harvested' }),
      season({ id: 'h2', stage: 'growing', harvestDate: '2026-11-20' }),
    ];
    expect(pickActiveSeason(list)).toBeNull();
  });
  it('treats a harvest date that is not a real day as not harvested', () => {
    const list = [season({ id: 'x', stage: 'growing', harvestDate: 'soon' })];
    expect(pickActiveSeason(list)?.id).toBe('x');
  });
  it('breaks a tie on the update time by the smaller id', () => {
    const list = [season({ id: 'b' }), season({ id: 'a' })];
    expect(pickActiveSeason(list)?.id).toBe('a');
  });
  it('does not change the list it is given', () => {
    const list = [season({ id: 'b', updatedAt: '2026-10-01T00:00:00Z' }), season({ id: 'a', updatedAt: '2026-11-01T00:00:00Z' })];
    pickActiveSeason(list);
    expect(list.map((s) => s.id)).toEqual(['b', 'a']);
  });
});

describe('banglaOrdinal', () => {
  it('uses proper Bangla ordinals', () => {
    expect(banglaOrdinal(1)).toBe('১ম');
    expect(banglaOrdinal(2)).toBe('২য়');
    expect(banglaOrdinal(3)).toBe('৩য়');
    expect(banglaOrdinal(4)).toBe('৪র্থ');
    expect(banglaOrdinal(5)).toBe('৫ম');
    expect(banglaOrdinal(6)).toBe('৬ষ্ঠ');
    expect(banglaOrdinal(7)).toBe('৭তম');
    expect(banglaOrdinal(10)).toBe('১০ম');
    expect(banglaOrdinal(12)).toBe('১২তম');
    expect(banglaOrdinal(45)).toBe('৪৫তম');
  });
});

describe('seasonDay', () => {
  it('counts the sowing day as day 1', () => {
    expect(seasonDay('2026-11-01', '2026-11-01')).toBe(1);
    expect(seasonDay('2026-11-01', '2026-12-01')).toBe(31);
  });
  it('is null without a valid date or before sowing', () => {
    expect(seasonDay(undefined, '2026-12-01')).toBeNull();
    expect(seasonDay('not-a-date', '2026-12-01')).toBeNull();
    expect(seasonDay('2026-12-05', '2026-12-01')).toBeNull();
  });
});

describe('calendarKeyFor', () => {
  it('maps the profit crop key to the calendar key', () => {
    expect(calendarKeyFor('paddy_boro')).toBe('paddy');
    expect(calendarKeyFor('potato')).toBe('potato');
  });
  it('is null for a crop with no calendar', () => {
    expect(calendarKeyFor('mystery')).toBeNull();
  });
});

describe('nextStep', () => {
  // Paddy stages fall on days 1, 15, 40, 75, 110 after sowing.
  it('gives the soonest stage not done', () => {
    // Sown 2026-11-01: day 15 is 2026-11-15; today 2026-11-12 is 3 days before it.
    const step = nextStep({ crop: 'paddy_boro', sowingDate: '2026-11-01' }, '2026-11-12');
    expect(step?.daysFromToday).toBe(3);
    expect(step?.title.bn).toBeTruthy();
  });
  it('skips stages the farmer ticked off on the season', () => {
    const step = nextStep({ crop: 'paddy_boro', sowingDate: '2026-11-01', completedStages: [0, 1] }, '2026-11-12');
    expect(step?.daysFromToday).toBe(28); // stage 2 is due 2026-12-10
  });
  it('is null when every stage in reach is ticked off', () => {
    expect(nextStep({ crop: 'paddy_boro', sowingDate: '2026-11-01', completedStages: [0, 1, 2] }, '2026-11-12')).toBeNull();
  });
  it('is null with no sowing date or no calendar', () => {
    expect(nextStep({ crop: 'paddy_boro' }, '2026-11-12')).toBeNull();
    expect(nextStep({ crop: 'mystery', sowingDate: '2026-11-01' }, '2026-11-12')).toBeNull();
  });
});

describe('whenText', () => {
  it('words today, ahead and overdue in Bangla and English', () => {
    expect(whenText(0, 'bn')).toBe('আজ');
    expect(whenText(3, 'bn')).toBe('৩ দিন পর');
    expect(whenText(-2, 'bn')).toBe('২ দিন আগে');
    expect(whenText(1, 'en')).toBe('in 1 day');
    expect(whenText(-2, 'en')).toBe('2 days ago');
  });
});

describe('dueWhenText', () => {
  it('words a stage on a to-do list, overdue ones as should-have-been-done', () => {
    expect(dueWhenText(0, 'bn')).toBe('আজ');
    expect(dueWhenText(3, 'bn')).toBe('৩ দিন পর');
    expect(dueWhenText(-2, 'bn')).toBe('২ দিন আগে করার কথা ছিল');
    expect(dueWhenText(-1, 'en')).toBe('Was due 1 day ago');
    expect(dueWhenText(-3, 'en')).toBe('Was due 3 days ago');
  });
});

describe('buildMySeasonView', () => {
  const totals = { costTotal: 12000, costCount: 3, soldMon: 0, revenue: 0 };
  it('shows crop, day, next step and money so far in Bangla', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', stage: 'growing', sowingDate: '2026-11-01' }),
      totals,
      today: '2026-11-12',
      lang: 'bn',
    });
    expect(view.crop).toBe('বোরো ধান');
    expect(view.dayLabel).toBe('১২তম দিন');
    expect(view.due?.when).toBe('৩ দিন পর');
    expect(view.costs).toBe('৳১২,০০০');
    expect(view.sales).toBeNull();
  });
  it('words early days with proper ordinals', () => {
    const day = (today: string) =>
      buildMySeasonView({ season: season({ id: 's', sowingDate: '2026-11-01' }), totals, today, lang: 'bn' }).dayLabel;
    expect(day('2026-11-01')).toBe('১ম দিন');
    expect(day('2026-11-04')).toBe('৪র্থ দিন');
    expect(day('2026-11-06')).toBe('৬ষ্ঠ দিন');
  });
  it('shows a slim progress line with the current stage name', () => {
    // Sown 2026-11-01, today day 12: still the first stage (transplanting), 12 of 120 days.
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-01' }),
      totals,
      today: '2026-11-12',
      lang: 'bn',
    });
    expect(view.progress?.fraction).toBeCloseTo(0.1, 5);
    expect(view.progress?.caption).toBe('এখন: চারা রোপণ / বীজতলা');
    expect(view.progress?.valueText).toBe('১২০ দিনের মধ্যে ১২তম দিন');
    expect(view.progress?.finished).toBe(false);
  });
  it('offers the stage due this week with its index, and no separate next-step line', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-01' }),
      totals,
      today: '2026-11-12',
      lang: 'bn',
    });
    expect(view.due?.index).toBe(1);
    expect(view.due?.when).toBe('৩ দিন পর');
    expect(view.due?.overdue).toBe(false);
    expect(view.due?.title).toBeTruthy();
    expect(view.due?.detail).toBeTruthy();
    expect(view.nextStep).toBeNull();
  });
  it('moves on to the next stage once the due one is ticked', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-01', completedStages: [1] }),
      totals,
      today: '2026-11-12',
      lang: 'bn',
    });
    expect(view.due).toBeNull();
    // Stage 2 is due 2026-12-10: 28 days away, inside the 45 days, so it shows as the next step without a tick.
    expect(view.nextStep?.when).toBe('২৮ দিন পর');
  });
  it('flags an overdue stage', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-01' }),
      totals,
      today: '2026-11-17',
      lang: 'bn',
    });
    expect(view.due?.index).toBe(1);
    expect(view.due?.overdue).toBe(true);
    expect(view.due?.when).toBe('২ দিন আগে করার কথা ছিল');
  });
  it('says planting is still ahead when the sowing date is in the future, with nothing to tick', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-15' }),
      totals,
      today: '2026-11-12',
      lang: 'bn',
    });
    expect(view.dayLabel).toBeNull();
    expect(view.progress?.notSownYet).toBe(true);
    expect(view.progress?.fraction).toBe(0);
    expect(view.progress?.caption).toBe('লাগানো ৩ দিন পর');
    expect(view.due).toBeNull();
  });
  it('says the calendar is over once the days run out', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-01' }),
      totals,
      today: '2027-03-01',
      lang: 'en',
    });
    expect(view.progress?.finished).toBe(true);
    expect(view.progress?.caption).toBe('The calendar period is over');
    expect(view.progress?.fraction).toBe(1);
  });
  it('has no progress for a crop without a calendar', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', crop: 'mystery', sowingDate: '2026-11-01' }),
      totals,
      today: '2026-11-12',
      lang: 'bn',
    });
    expect(view.progress).toBeNull();
    expect(view.due).toBeNull();
    expect(view.dayLabel).toBe('১২তম দিন');
  });
  it('leaves out what is not known instead of inventing it', () => {
    const view = buildMySeasonView({
      season: season({ id: 's' }),
      totals: { costTotal: 0, costCount: 0, soldMon: 0, revenue: 0 },
      today: '2026-11-12',
      lang: 'en',
    });
    expect(view.dayLabel).toBeNull();
    expect(view.progress).toBeNull();
    expect(view.due).toBeNull();
    expect(view.nextStep).toBeNull();
    expect(view.costs).toBeNull();
    expect(view.sales).toBeNull();
  });
  it('shows sales once something is sold', () => {
    const view = buildMySeasonView({
      season: season({ id: 's', sowingDate: '2026-11-01' }),
      totals: { costTotal: 5000, costCount: 1, soldMon: 10, revenue: 20000 },
      today: '2026-11-12',
      lang: 'en',
    });
    expect(view.sales).toBe('৳20,000');
    expect(view.dayLabel).toBe('Day 12');
  });
});

describe('lightWord', () => {
  it('has a short word for every kind and status', () => {
    for (const kind of ['spray', 'irrigate', 'fertilise'] as const) {
      for (const status of ['go', 'wait', 'stop'] as const) {
        expect(lightWord(kind, status, 'bn').length).toBeGreaterThan(0);
        expect(lightWord(kind, status, 'en').length).toBeGreaterThan(0);
      }
    }
    expect(lightWord('spray', 'stop', 'bn')).toBe('করবেন না');
  });
});
