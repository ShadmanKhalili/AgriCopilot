import type { Config } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import { adminFetch } from './_shared/service-account.ts';
import { pushConfigured, sendPushToUser } from './_shared/push-send.ts';
import { runReminderPass, type ReminderLog } from './_shared/task-reminder-job.ts';
import { countTasksByOwner, taskReminderQuery, type TaskCounts } from './_shared/task-reminders.ts';

/**
 * Every morning at 7:00 in Dhaka (01:00 UTC): tell each farmer who has farm
 * tasks due today or overdue (not done, up to 14 days past due). One
 * notification per farmer per day, however many tasks, so no task is mentioned
 * more than once a day. Sent in up to six short passes; see
 * `_shared/task-reminder-job.ts`.
 *
 * Tasks live in `users/{uid}/tasks/{taskId}` with `dueDate` ('YYYY-MM-DD',
 * Dhaka day), `status` ('open' | 'done') and `uid`.
 *
 * NEEDS a Firestore collection-group index on `tasks`: `status` ascending,
 * then `dueDate` ascending (declared in firestore.indexes.json; deploy it with
 * `firebase deploy --only firestore:indexes`). The query uses equality on
 * status and a date range on dueDate. Until the index exists the query fails,
 * nothing is sent, and the function ends quietly.
 *
 * Does nothing unless VAPID keys and the service account are set.
 */

/** Today in Dhaka as 'YYYY-MM-DD' (en-CA prints dates that way). */
const dhakaToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Task rows read in one run, at most. */
const MAX_TASK_ROWS = 5000;

/** Open tasks due today or overdue, tallied per farmer. Empty on failure. */
const tasksToRemind = async (today: string): Promise<Map<string, TaskCounts>> => {
  try {
    const response = await adminFetch('/documents:runQuery', {
      method: 'POST',
      body: JSON.stringify({ structuredQuery: taskReminderQuery(today, MAX_TASK_ROWS) }),
    });
    if (!response.ok) {
      console.warn(`[push-daily] task query failed (${response.status}); is the tasks collection-group index created?`);
      return new Map();
    }
    const rows = await response.json();
    if (Array.isArray(rows) && rows.length >= MAX_TASK_ROWS) {
      console.warn(`[push-daily] more than ${MAX_TASK_ROWS} open tasks; farmers after that were not read.`);
    }
    return countTasksByOwner(rows, today);
  } catch {
    console.warn('[push-daily] task query failed.');
    return new Map();
  }
};

/** Who has been told today, in Netlify Blobs. Previews have their own store. */
const reminderStore = () => {
  const context = (globalThis as any).Netlify?.context?.deploy?.context;
  return getStore({ name: context === 'production' ? 'push-daily' : 'push-daily-preview', consistency: 'strong' });
};
const LOG_KEY = 'today';

export default async (): Promise<Response> => {
  if (!pushConfigured()) return new Response('push not configured', { status: 200 });

  const today = dhakaToday();
  const result = await runReminderPass(today, new Date().getUTCMinutes() < 5, {
    now: () => Date.now(),
    tasksDue: tasksToRemind,
    readLog: async () => (await reminderStore().get(LOG_KEY, { type: 'json' })) as ReminderLog | null,
    saveLog: async (log) => void (await reminderStore().setJSON(LOG_KEY, log)),
    send: (uid, message, deadline) => sendPushToUser(uid, message, { deadline }),
  });

  console.log(
    result.skipped
      ? `[push-daily] ${today}: skipped, the record of who was told could not be read.`
      : `[push-daily] ${today}: ${result.farmers} farmers with tasks, ${result.notified} notified, ${result.left} left for the next pass.`
  );
  return new Response(`ok ${result.notified}`, { status: 200 });
};

/** Every 5 minutes from 01:00 to 01:25 UTC = 07:00 to 07:25 in Dhaka: six passes. */
export const config: Config = { schedule: '0-29/5 1 * * *' };
