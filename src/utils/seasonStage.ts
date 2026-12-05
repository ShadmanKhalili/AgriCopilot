/**
 * Phase 13: where a season stands in its crop calendar. Pure: no React, no
 * storage, no network, so it runs in the node tests and the screens share it.
 *
 * Rules decide. The stage timing comes from `src/data/cropCalendars.ts` (general
 * guidance pending agronomist review); this file only places the farmer's
 * sowing date on it and marks the stages the farmer ticked "done"
 * (`completedStages` on the season).
 */

import type { StageEvent } from '../data/cropCalendars';
import { CROP_SCHEDULES } from '../data/cropCalendars';
import { hasCalendar, planTimeline } from './cropCalendar';
import { mainCropForBenchmark } from './profitPlan';
import { cleanCompletedStages } from '../../netlify/functions/_shared/farm-record-model';

/** How far either side of today a stage counts as "due soon" (a week late or a week ahead). */
export const DUE_SOON_DAYS = 7;

/** The calendar key (`paddy`) for a season crop key (`paddy_boro`), or null when the crop has no calendar. */
export function calendarKeyForCrop(cropKey: string): string | null {
  const mapped = mainCropForBenchmark(cropKey);
  if (hasCalendar(mapped)) return mapped;
  return hasCalendar(cropKey) ? cropKey : null;
}

/** The season fields this view reads. */
export interface SeasonStageInput {
  crop: string;
  sowingDate?: string;
  /** Calendar stages the farmer ticked "done" (indexes into the crop's stages). */
  completedStages?: number[];
}

export interface SeasonStageItem {
  /** Index into the crop calendar's stages; this is the number saved in `completedStages`. */
  index: number;
  /** Day after sowing the stage falls on (the sowing day is day 1). */
  day: number;
  title: { bn: string; en: string };
  detail: { bn: string; en: string };
  type: StageEvent['type'];
  /** 'YYYY-MM-DD'. */
  dueDate: string;
  done: boolean;
  /** Negative: overdue. */
  daysFromToday: number;
}

export interface SeasonStageView {
  /** Key in `CROP_SCHEDULES` (`paddy` for `paddy_boro`). */
  calendarKey: string;
  /** Day N of the season, the sowing day being day 1. 0 before sowing. */
  dayN: number;
  durationDays: number;
  /** The current stage: the last one whose day is at most `dayN`. -1 before sowing. */
  stageIndex: number;
  /** Every calendar stage, in order, with its date and whether the farmer ticked it. */
  stages: SeasonStageItem[];
  /**
   * Stages not done that are at most a week overdue or a week ahead, soonest
   * (most overdue) first. Empty before sowing: nothing is due in a season that
   * has not been sown yet.
   */
  dueSoon: SeasonStageItem[];
  /** 0..1: how far through the calendar's duration the season is. */
  progress: number;
  /** True once `dayN` is past the calendar's duration. */
  finished: boolean;
  /** The sowing date is still in the future. */
  notSownYet: boolean;
  /** Days until sowing when `notSownYet`, else 0. */
  daysToSowing: number;
}

/**
 * The season placed on its crop calendar, or null when the crop has no
 * calendar or there is no valid sowing date (or `todayStr` is not a date).
 * A sowing date still in the future gives a view with `notSownYet` set.
 */
export function seasonStageView(season: SeasonStageInput, todayStr: string): SeasonStageView | null {
  const calendarKey = calendarKeyForCrop(season?.crop ?? '');
  if (!calendarKey || !season.sowingDate) return null;
  const done = cleanCompletedStages(season.completedStages) ?? [];
  const timeline = planTimeline({ cropKey: calendarKey, sowingDate: season.sowingDate, completedStages: done }, todayStr);
  if (timeline.length === 0) return null; // an invalid sowing date or today

  const stages: SeasonStageItem[] = timeline.map((task) => {
    const stage = CROP_SCHEDULES[calendarKey].stages[task.stageIndex];
    return {
      index: task.stageIndex,
      day: stage.day,
      title: task.title,
      detail: task.detail,
      type: stage.type,
      dueDate: task.dueDate,
      done: task.done,
      daysFromToday: task.daysFromToday,
    };
  });

  const durationDays = CROP_SCHEDULES[calendarKey].durationDays;
  // A stage's day minus how far away it is = today's day number.
  const rawDay = stages[0].day - stages[0].daysFromToday;
  const notSownYet = rawDay < 1;
  const dayN = notSownYet ? 0 : rawDay;

  let stageIndex = -1;
  stages.forEach((stage) => {
    if (stage.day <= dayN) stageIndex = stage.index;
  });

  const dueSoon = notSownYet
    ? []
    : stages
        .filter((s) => !s.done && s.daysFromToday >= -DUE_SOON_DAYS && s.daysFromToday <= DUE_SOON_DAYS)
        .sort((a, b) => a.daysFromToday - b.daysFromToday || a.index - b.index);

  return {
    calendarKey,
    dayN,
    durationDays,
    stageIndex,
    stages,
    dueSoon,
    progress: Math.min(1, Math.max(0, dayN / durationDays)),
    finished: dayN > durationDays,
    notSownYet,
    daysToSowing: notSownYet ? 1 - rawDay : 0,
  };
}

/** The ticked stages with one stage ticked (`done`) or un-ticked: integers 0..29, unique, sorted. */
export function withStageDone(completed: number[] | undefined, stageIndex: number, done: boolean): number[] {
  const set = new Set(cleanCompletedStages(completed) ?? []);
  if (done) set.add(stageIndex);
  else set.delete(stageIndex);
  return cleanCompletedStages([...set]) ?? [];
}

/**
 * What the Home crop calendar shows (Phase 13: one source for the season).
 * - `season`: the active season has a calendar crop and a sowing date; its stages drive the list.
 * - `ask-sowing`: the active season has a calendar crop but no sowing date; ask for it and save it on the season.
 * - `nothing`: there is an active season but its crop has no calendar.
 * - `device-plan`: no active season; the older device crop plan applies.
 */
export type HomeCalendarMode = 'season' | 'ask-sowing' | 'nothing' | 'device-plan';

export function homeCalendarMode(season: SeasonStageInput | null | undefined, todayStr: string): HomeCalendarMode {
  if (!season) return 'device-plan';
  if (!calendarKeyForCrop(season.crop ?? '')) return 'nothing';
  if (!season.sowingDate) return 'ask-sowing';
  // A stored date that is not a real day: ask again rather than guess.
  return seasonStageView(season, todayStr) ? 'season' : 'ask-sowing';
}
