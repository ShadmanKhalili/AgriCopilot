/**
 * What the "My season" card on Home shows, worked out from the farmer's saved
 * seasons. Pure: no React and no storage, so it runs in the node tests.
 *
 * The facts (which season is active, what day it is, the next calendar step,
 * the money so far) come from the same data the Profit and Farm record screens
 * use; this file only picks and words them.
 */

import { cropDisplay } from '../../utils/farmRecordView';
import { formatTaka } from '../../utils/profitPlan';
import { calendarKeyForCrop, seasonStageView, type SeasonStageItem } from '../../utils/seasonStage';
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
  /** Calendar stages the farmer ticked "done" (Phase 13). */
  completedStages?: number[];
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
export const calendarKeyFor = calendarKeyForCrop;

export interface NextStep {
  title: { bn: string; en: string };
  /** Negative: overdue. */
  daysFromToday: number;
}

/**
 * The next calendar step not yet done: the soonest one that is at most a week
 * overdue or within the next 45 days. Stages the farmer ticked off
 * (`completedStages` on the season) are skipped.
 */
export function nextStep(
  season: Pick<ActiveSeasonLike, 'crop' | 'sowingDate' | 'completedStages'>,
  today: string
): NextStep | null {
  const view = seasonStageView(season, today);
  if (!view) return null;
  const [first] = view.stages
    .filter((s) => !s.done && s.daysFromToday >= -7 && s.daysFromToday <= 45)
    .sort((a, b) => a.daysFromToday - b.daysFromToday || a.index - b.index);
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

/** For a stage on a to-do list: "আজ" / "৩ দিন পর" / "২ দিন আগে করার কথা ছিল". */
export function dueWhenText(daysFromToday: number, lang: Lang): string {
  if (daysFromToday >= 0) return whenText(daysFromToday, lang);
  const n = Math.abs(daysFromToday);
  return lang === 'bn' ? `${toBn(n)} দিন আগে করার কথা ছিল` : `Was due ${n} day${n === 1 ? '' : 's'} ago`;
}

/**
 * "১ম", "২য়", "৩য়", "৪র্থ", "৫ম", "৬ষ্ঠ", "৭তম" ... "১০ম" ... "১১তম" (Bangla
 * ordinals). English: "1", the number alone (callers say "Day N").
 */
export function banglaOrdinal(n: number): string {
  const special: Record<number, string> = { 1: 'ম', 2: 'য়', 3: 'য়', 4: 'র্থ', 5: 'ম', 6: 'ষ্ঠ', 10: 'ম' };
  return `${toBn(n)}${special[n] ?? 'তম'}`;
}

/** The slim progress line under the day: how far through the calendar, and what stage it is. */
export interface SeasonProgressView {
  /** 0..1 */
  fraction: number;
  /** "এখন: কুশি গজানো" / "লাগানো ৩ দিন পর" / "ক্যালেন্ডারের সময় শেষ". */
  caption: string;
  /** For screen readers: "১২০ দিনের মধ্যে ২৫তম দিন". */
  valueText: string;
  finished: boolean;
  notSownYet: boolean;
}

/** The stage due now (or within a week either side) that the farmer can tick off. */
export interface DueStageView {
  /** The stage index saved in `completedStages`. */
  index: number;
  title: string;
  detail: string;
  /** "আজ" / "৩ দিন পর" / "২ দিন আগে করার কথা ছিল". */
  when: string;
  overdue: boolean;
}

export interface MySeasonView {
  crop: string;
  emoji: string;
  /** "৪৫তম দিন" (proper ordinals: ১ম, ২য়, ৩য়, ৪র্থ, ৫ম, ৬ষ্ঠ, ৭তম ...) / "Day 45"; null without a usable sowing date. */
  dayLabel: string | null;
  /** Null when the crop has no calendar or there is no usable sowing date. */
  progress: SeasonProgressView | null;
  /** The soonest stage due within a week, with its tick. Null when nothing is due or it is not sown yet. */
  due: DueStageView | null;
  /** The next step when nothing is due yet (no tick): up to 45 days ahead. */
  nextStep: { title: string; when: string } | null;
  /** "৳১২,০০০", or null when no cost is noted yet. */
  costs: string | null;
  /** "৳২০,০০০", or null when nothing is sold yet. */
  sales: string | null;
}

const dueStageView = (stage: SeasonStageItem, lang: Lang): DueStageView => ({
  index: stage.index,
  title: stage.title[lang],
  detail: stage.detail[lang],
  when: dueWhenText(stage.daysFromToday, lang),
  overdue: stage.daysFromToday < 0,
});

export function buildMySeasonView(input: {
  season: ActiveSeasonLike;
  totals: Pick<SeasonTotals, 'costTotal' | 'costCount' | 'soldMon' | 'revenue'>;
  today: string;
  lang: Lang;
}): MySeasonView {
  const { season, totals, today, lang } = input;
  const bn = lang === 'bn';
  const crop = cropDisplay(season.crop, lang);
  const day = seasonDay(season.sowingDate, today);
  const stageView = seasonStageView(season, today);
  const step = nextStep(season, today);

  let progress: SeasonProgressView | null = null;
  if (stageView) {
    const current = stageView.stageIndex >= 0 ? stageView.stages[stageView.stageIndex] : null;
    const caption = stageView.notSownYet
      ? bn
        ? `লাগানো ${whenText(stageView.daysToSowing, lang)}`
        : `Planting ${whenText(stageView.daysToSowing, lang)}`
      : stageView.finished
        ? bn
          ? 'ক্যালেন্ডারের সময় শেষ'
          : 'The calendar period is over'
        : current
          ? `${bn ? 'এখন: ' : 'Now: '}${current.title[lang]}`
          : '';
    progress = {
      fraction: stageView.progress,
      caption,
      valueText: stageView.notSownYet
        ? caption
        : bn
          ? `${toBn(stageView.durationDays)} দিনের মধ্যে ${banglaOrdinal(stageView.dayN)} দিন`
          : `Day ${stageView.dayN} of ${stageView.durationDays}`,
      finished: stageView.finished,
      notSownYet: stageView.notSownYet,
    };
  }

  const due = stageView?.dueSoon[0] ?? null;
  return {
    crop: crop.name,
    emoji: crop.emoji,
    dayLabel: day === null ? null : bn ? `${banglaOrdinal(day)} দিন` : `Day ${day}`,
    progress,
    due: due ? dueStageView(due, lang) : null,
    nextStep: !due && step ? { title: step.title[lang], when: whenText(step.daysFromToday, lang) } : null,
    costs: totals.costCount > 0 ? formatTaka(totals.costTotal, lang) : null,
    sales: totals.soldMon > 0 || totals.revenue > 0 ? formatTaka(totals.revenue, lang) : null,
  };
}

/** What the Listen button says for the card. */
export function mySeasonSpeech(view: MySeasonView, lang: Lang): string {
  const bn = lang === 'bn';
  const stop = bn ? '।' : '.';
  return [
    bn ? `আমার মৌসুম: ${view.crop}` : `My season: ${view.crop}`,
    view.dayLabel ?? '',
    view.progress?.caption ?? '',
    view.nextStep ? `${bn ? 'পরের কাজ' : 'Next'}: ${view.nextStep.title}, ${view.nextStep.when}` : '',
    view.costs ? `${bn ? 'খরচ এ পর্যন্ত' : 'Costs so far'} ${view.costs}` : bn ? 'এখনো কোনো খরচ লেখা হয়নি' : 'No costs noted yet',
    view.sales ? `${bn ? 'বিক্রি এ পর্যন্ত' : 'Sales so far'} ${view.sales}` : '',
  ].filter(Boolean).map((part) => `${part}${stop}`).join(' ');
}
