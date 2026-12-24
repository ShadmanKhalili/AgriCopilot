/**
 * One pass of the 07:00 farm-task reminder (push-daily.ts). A pass stops before
 * Netlify's 30 seconds; the next one, five minutes later, goes on with whoever
 * is left. Who has been told today is kept in one small record, so nobody is
 * told twice. Everything it touches is passed in, so it can be tested.
 */
import type { PushMessage } from './push-send.ts';
import { taskReminderMessage, type TaskCounts } from './task-reminders.ts';

/** No farmer is started after this, and every send must end by the second one. */
export const START_BUDGET_MS = 20_000;
export const END_BUDGET_MS = 26_000;
const SEND_TIMEOUT_MS = 5_000;
const CONCURRENCY = 8;
/** The record is saved after this many farmers, so a crash repeats few of them. */
const SAVE_EVERY = 40;
/** A farmer whose phone did not answer is tried this many times a day. */
const MAX_TRIES = 2;
const DONE = 99;

/** Per farmer: tries so far, or DONE once a phone took the reminder. */
export interface ReminderLog {
  date: string;
  tries: Record<string, number>;
}

export interface ReminderDeps {
  now: () => number;
  tasksDue: (today: string) => Promise<Map<string, TaskCounts>>;
  /** Today's record, or an empty one for a new day. Throws when it cannot be read. */
  readLog: () => Promise<ReminderLog | null>;
  saveLog: (log: ReminderLog) => Promise<void>;
  send: (uid: string, message: PushMessage, deadline: number) => Promise<number>;
}

export interface ReminderResult {
  farmers: number;
  notified: number;
  left: number;
  skipped: boolean;
}

export const runReminderPass = async (today: string, firstPass: boolean, deps: ReminderDeps): Promise<ReminderResult> => {
  const start = deps.now();
  let tries: Record<string, number> = {};
  const nothing: ReminderResult = { farmers: 0, notified: 0, left: 0, skipped: true };
  try {
    const log = await deps.readLog();
    if (log?.date === today) tries = { ...log.tries };
    // Today's record is written before anybody is told. When it is not there,
    // the first pass could not write it, and going on would tell everybody again.
    else if (!firstPass) return nothing;
  } catch {
    if (!firstPass) return nothing;
  }
  if (firstPass) {
    await deps.saveLog({ date: today, tries: { ...tries } }).catch(() => console.warn('[push-daily] the record of who was told could not be started.'));
  }

  const owners = await deps.tasksDue(today);
  // Farmers not tried yet come before a second try.
  const queue = [...owners.entries()]
    .filter(([uid]) => (tries[uid] ?? 0) < MAX_TRIES)
    .sort(([a], [b]) => (tries[a] ?? 0) - (tries[b] ?? 0));

  let next = 0;
  let notified = 0;
  let sinceSave = 0;
  let saving: Promise<void> = Promise.resolve();
  const save = (): Promise<void> => {
    sinceSave = 0;
    const copy = { date: today, tries: { ...tries } };
    saving = saving.then(() => deps.saveLog(copy)).catch(() => console.warn('[push-daily] the record of who was told could not be saved.'));
    return saving;
  };

  const worker = async (): Promise<void> => {
    while (next < queue.length && deps.now() - start < START_BUDGET_MS) {
      const [uid, counts] = queue[next++];
      const deadline = Math.min(deps.now() + SEND_TIMEOUT_MS, start + END_BUDGET_MS);
      const sent = await deps.send(uid, taskReminderMessage(counts, today), deadline).catch(() => 0);
      tries[uid] = sent > 0 ? DONE : (tries[uid] ?? 0) + 1;
      if (sent > 0) notified += 1;
      sinceSave += 1;
      if (sinceSave >= SAVE_EVERY) void save();
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  if (queue.length > 0) await save();
  return { farmers: owners.size, notified, left: queue.length - next, skipped: false };
};
