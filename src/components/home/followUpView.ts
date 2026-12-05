/**
 * Pure rules for the Home "how is the crop now?" check (Phase 13 section C).
 * No Firebase here: the component does the saving.
 */

import type { FarmTaskDoc } from '../../services/farmTasks';
import { isTaskDue } from '../../utils/farmTaskDates';

export type FollowUpAnswerId = 'better' | 'same' | 'worse';

export interface FollowUpAnswer {
  id: FollowUpAnswerId;
  label: { bn: string; en: string };
  /** The text written to the recovery log as "what changed". */
  change: { bn: string; en: string };
}

export const FOLLOW_UP_ANSWERS: readonly FollowUpAnswer[] = [
  { id: 'better', label: { bn: 'ভালো হচ্ছে', en: 'Getting better' }, change: { bn: 'ভালো হচ্ছে', en: 'Getting better' } },
  { id: 'same', label: { bn: 'একই রকম', en: 'About the same' }, change: { bn: 'একই রকম আছে', en: 'About the same' } },
  { id: 'worse', label: { bn: 'খারাপ হচ্ছে', en: 'Getting worse' }, change: { bn: 'খারাপ হচ্ছে', en: 'Getting worse' } },
];

/** Shown in the expert request when the crop got worse after treatment. */
export const WORSE_AFTER_TREATMENT = { bn: 'চিকিৎসার পরও খারাপ হচ্ছে', en: 'Getting worse even after treatment' };

type TaskLike = Pick<FarmTaskDoc, 'kind' | 'status' | 'dueDate' | 'diagnosisId' | 'crop'>;

/** Open crop follow-ups due today or overdue, in the order given (reminders are not follow-ups). */
export function dueFollowUps<T extends TaskLike>(tasks: readonly T[], todayStr: string): T[] {
  return tasks.filter((task) => task.kind === 'follow_up' && isTaskDue(task, todayStr));
}

/** The recovery-log entry for an answer, or null when the task has no diagnosis to attach it to. */
export function recoveryInputFor(
  task: Pick<FarmTaskDoc, 'diagnosisId'>,
  answerId: FollowUpAnswerId,
  todayStr: string,
  lang: 'bn' | 'en',
): { diagnosisId: string; date: string; action: string; change: string } | null {
  const diagnosisId = task.diagnosisId?.trim();
  if (!diagnosisId) return null;
  const answer = FOLLOW_UP_ANSWERS.find((a) => a.id === answerId);
  if (!answer) return null;
  return { diagnosisId, date: todayStr, action: '', change: answer.change[lang] };
}

/** "Still not better" answers offer a fresh 3-day reminder; "better" closes the follow-up. */
export const offersReminder = (answerId: FollowUpAnswerId): boolean => answerId !== 'better';

/** "Getting worse" offers the expert. */
export const offersExpert = (answerId: FollowUpAnswerId): boolean => answerId === 'worse';

/** The expert request seed for a crop that got worse. */
export function expertSeedForWorse(
  task: Pick<FarmTaskDoc, 'crop'>,
  lang: 'bn' | 'en',
): { category: string; crop?: string; diagnosisSummary: string } {
  const crop = task.crop?.trim();
  return {
    category: 'crop_disease',
    ...(crop ? { crop } : {}),
    diagnosisSummary: WORSE_AFTER_TREATMENT[lang],
  };
}
