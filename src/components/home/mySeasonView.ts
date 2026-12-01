/**
 * What the "My season" card on Home shows, worked out from the farmer's saved
 * seasons. Pure: no React and no storage, so it runs in the node tests.
 *
 * The facts (which season is active, what day it is, the next calendar step,
 * the money so far) come from the same data the Profit and Farm record screens
 * use; this file only picks and words them.
 */

import { cropDisplay } from '../../utils/farmRecordView';
import { formatTaka, mainCropForBenchmark } from '../../utils/profitPlan';
import { hasCalendar, upcomingCalendarTasks } from '../../utils/cropCalendar';
import toBn from '../../utils/banglaNum';
import { isDay, type SeasonStage, type SeasonTotals } from '../../../netlify/functions/_shared/farm-record-model';

type Lang = 'bn' | 'en';

/** The season fields this card reads. */
export interface ActiveSeasonLike {
  id: string;
  crop: string;
  stage?: SeasonStage;
  sowingDate?: string;
  harvestDate?: string;
  updatedAt: string;
}

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const dayNumber = (value: string | undefined): number | null => {
  if (!value) return null;
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? Math.round(ms / DAY_MS) : null;
};

/** Harvested the way the server decides it: stage 'harvested', or a real harvest day. */
const isHarvested = (s: ActiveSeasonLike): boolean => s.stage === 'harvested' || isDay(s.harvestDate);

/**
 * The season to show: the same one the server's briefing uses
 * (`activeSeasonOnce` in `_shared/farmer-context.ts`). Not harvested, newest
 * `updatedAt` first, then the smaller id. Keep the two rules in step.
 */
export function pickActiveSeason<T extends ActiveSeasonLike>(seasons: T[]): T | null {
  const open = seasons.filter((s) => !isHarvested(s));
  open.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')) || a.id.localeCompare(b.id));
  return open[0] ?? null;
}

/**
 * Day N of the season, counting the sowing day as day 1 (as the crop calendar
 * does). Null with no valid sowing date, or when sowing is still in the future.
 */
export function seasonDay(sowingDate: string | undefined, today: string): number | null {
  const sow = dayNumber(sowingDate);
  const now = dayNumber(today);
  if (sow === null || now === null) return null;
  const n = now - sow + 1;
  return n >= 1 ? n : null;
}

/** The calendar key (`paddy`) for a season crop key (`paddy_boro`), or null when the crop has no calendar. */
export function calendarKeyFor(cropKey: string): string | null {
  const mapped = mainCropForBenchmark(cropKey);
  if (hasCalendar(mapped)) return mapped;
  return hasCalendar(cropKey) ? cropKey : null;
}

export interface NextStep {
  title: { bn: string; en: string };
  /** Negative: overdue. */
  daysFromToday: number;
}

/**
 * The next calendar step not yet done: the soonest one that is at most a week
 * overdue or within the next 45 days. `done` is the stages the farmer ticked
 * off; it is only trusted when it belongs to the same crop and sowing date.
 */
export function nextStep(
  season: Pick<ActiveSeasonLike, 'crop' | 'sowingDate'>,
  today: string,
  saved?: { cropKey: string; sowingDate: string; completedStages: number[] } | null
): NextStep | null {
  const cropKey = calendarKeyFor(season.crop);
  if (!cropKey || !season.sowingDate) return null;
  const done = saved && saved.cropKey === cropKey && saved.sowingDate === season.sowingDate ? saved.completedStages : [];
  const [first] = upcomingCalendarTasks(
    { cropKey, sowingDate: season.sowingDate, completedStages: done },
    today,
    { aheadDays: 45, overdueDays: 7 }
  );
  return first ? { title: first.title, daysFromToday: first.daysFromToday } : null;
}

/** "আজ" / "৩ দিন পর" / "২ দিন আগে" for a step's timing. */
export function whenText(daysFromToday: number, lang: Lang): string {
  const n = Math.abs(daysFromToday);
  const num = lang === 'bn' ? toBn(n) : String(n);
  if (daysFromToday === 0) return lang === 'bn' ? 'আজ' : 'today';
  if (daysFromToday > 0) return lang === 'bn' ? `${num} দিন পর` : `in ${num} day${n === 1 ? '' : 's'}`;
  return lang === 'bn' ? `${num} দিন আগে` : `${num} day${n === 1 ? '' : 's'} ago`;
}

/**
 * "১ম", "২য়", "৩য়", "৪র্থ", "৫ম", "৬ষ্ঠ", "৭তম" ... "১০ম" ... "১১তম" (Bangla
 * ordinals). English: "1", the number alone (callers say "Day N").
 */
export function banglaOrdinal(n: number): string {
  const special: Record<number, string> = { 1: 'ম', 2: 'য়', 3: 'য়', 4: 'র্থ', 5: 'ম', 6: 'ষ্ঠ', 10: 'ম' };
  return `${toBn(n)}${special[n] ?? 'তম'}`;
}

export interface MySeasonView {
  crop: string;
  emoji: string;
  /** "৪৫তম দিন" (proper ordinals: ১ম, ২য়, ৩য়, ৪র্থ, ৫ম, ৬ষ্ঠ, ৭তম ...) / "Day 45"; null without a usable sowing date. */
  dayLabel: string | null;
  nextStep: { title: string; when: string } | null;
  /** "৳১২,০০০", or null when no cost is noted yet. */
  costs: string | null;
  /** "৳২০,০০০", or null when nothing is sold yet. */
  sales: string | null;
}

export function buildMySeasonView(input: {
  season: ActiveSeasonLike;
  totals: Pick<SeasonTotals, 'costTotal' | 'costCount' | 'soldMon' | 'revenue'>;
  today: string;
  lang: Lang;
  saved?: { cropKey: string; sowingDate: string; completedStages: number[] } | null;
}): MySeasonView {
  const { season, totals, today, lang, saved } = input;
  const crop = cropDisplay(season.crop, lang);
  const day = seasonDay(season.sowingDate, today);
  const step = nextStep(season, today, saved);
  return {
    crop: crop.name,
    emoji: crop.emoji,
    dayLabel: day === null ? null : lang === 'bn' ? `${banglaOrdinal(day)} দিন` : `Day ${day}`,
    nextStep: step ? { title: step.title[lang], when: whenText(step.daysFromToday, lang) } : null,
    costs: totals.costCount > 0 ? formatTaka(totals.costTotal, lang) : null,
    sales: totals.soldMon > 0 || totals.revenue > 0 ? formatTaka(totals.revenue, lang) : null,
  };
}
