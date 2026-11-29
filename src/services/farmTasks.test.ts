import { describe, expect, it, vi } from 'vitest';
import {
  addDaysToDateString,
  dhakaDateString,
  isTaskDue,
  restoreTask,
  sortTasksForHome,
} from '../utils/farmTaskDates';

const task = (id: string, dueDate: string, status: 'open' | 'done' = 'open') => ({ id, dueDate, status });

describe('dhakaDateString', () => {
  it('uses the Dhaka calendar day (UTC+6)', () => {
    expect(dhakaDateString(new Date('2026-03-10T17:59:00Z'))).toBe('2026-03-10');
    expect(dhakaDateString(new Date('2026-03-10T18:00:00Z'))).toBe('2026-03-11');
  });
});

describe('addDaysToDateString', () => {
  it('adds days across month and year ends', () => {
    expect(addDaysToDateString('2026-01-30', 3)).toBe('2026-02-02');
    expect(addDaysToDateString('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateString('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('handles zero and negative days', () => {
    expect(addDaysToDateString('2026-03-01', 0)).toBe('2026-03-01');
    expect(addDaysToDateString('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('isTaskDue', () => {
  it('is due when open and due today or earlier', () => {
    expect(isTaskDue(task('a', '2026-03-10'), '2026-03-10')).toBe(true);
    expect(isTaskDue(task('a', '2026-03-09'), '2026-03-10')).toBe(true);
    expect(isTaskDue(task('a', '2026-03-11'), '2026-03-10')).toBe(false);
  });
  it('is never due once done', () => {
    expect(isTaskDue(task('a', '2026-03-01', 'done'), '2026-03-10')).toBe(false);
  });
});

describe('sortTasksForHome', () => {
  it('drops done tasks and puts due/overdue before upcoming, by date', () => {
    const out = sortTasksForHome(
      [
        task('later', '2026-03-20'),
        task('done', '2026-03-01', 'done'),
        task('soon', '2026-03-12'),
        task('old', '2026-03-05'),
        task('today', '2026-03-10'),
      ],
      '2026-03-10',
    );
    expect(out.map((t) => t.id)).toEqual(['old', 'today', 'soon', 'later']);
  });
});

describe('restoreTask', () => {
  it('puts a task back in order after a failed save', () => {
    const list = [task('b', '2026-03-12'), task('c', '2026-03-15')];
    const back = restoreTask(list, task('a', '2026-03-09'), '2026-03-10');
    expect(back.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('does not duplicate a task that is already in the list', () => {
    const list = [task('a', '2026-03-09')];
    expect(restoreTask(list, task('a', '2026-03-09'), '2026-03-10')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// addReminderTask (Firestore mocked)
// ---------------------------------------------------------------------------


const written: Array<{ path: string; data: any }> = [];
let failWith: Error | null = null;

vi.mock('../firestore', () => ({ db: { fake: true } }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  doc: (parent: any) => ({ path: `${parent.path}/task1`, id: 'task1' }),
  query: () => ({}),
  where: () => ({}),
  limit: () => ({}),
  getDocs: async () => ({ docs: [] }),
  addDoc: async () => ({ id: 'x' }),
  updateDoc: async () => undefined,
  setDoc: async (ref: any, data: any) => {
    if (failWith) throw failWith;
    written.push({ path: ref.path, data });
  },
}));

import { addReminderTask } from './farmTasks';

describe('addReminderTask', () => {
  it('writes a kind "reminder" task with exactly the keys the rules accept', async () => {
    written.length = 0;
    failWith = null;
    const { id, saved } = addReminderTask('u1', { title: '  সেচ দিন  ', dueDate: '2026-12-02', crop: ' potato ' });
    await saved;
    expect(id).toBe('task1');
    expect(written).toHaveLength(1);
    expect(written[0].path).toBe('users/u1/tasks/task1');
    const data = written[0].data;
    expect(Object.keys(data).sort()).toEqual(['createdAt', 'crop', 'dueDate', 'kind', 'status', 'title', 'uid']);
    expect(data).toMatchObject({ uid: 'u1', kind: 'reminder', title: 'সেচ দিন', dueDate: '2026-12-02', status: 'open', crop: 'potato' });
    expect(Number.isNaN(Date.parse(data.createdAt))).toBe(false);
  });

  it('leaves out an empty crop and cuts long text to the rule limits', async () => {
    written.length = 0;
    await addReminderTask('u1', { title: 'x'.repeat(300), dueDate: '2026-12-02', crop: '  ' }).saved;
    expect(written[0].data.title).toHaveLength(200);
    expect(written[0].data).not.toHaveProperty('crop');
    await addReminderTask('u1', { title: 't', dueDate: '2026-12-02', crop: 'c'.repeat(300) }).saved;
    expect(written[1].data.crop).toHaveLength(128);
  });

  it('refuses an empty title or a bad date before writing', () => {
    written.length = 0;
    expect(() => addReminderTask('u1', { title: '   ', dueDate: '2026-12-02' })).toThrow('title');
    expect(() => addReminderTask('u1', { title: 'a', dueDate: '02/12/2026' })).toThrow('YYYY-MM-DD');
    expect(written).toHaveLength(0);
  });

  it('passes a Firestore refusal on through `saved`', async () => {
    failWith = Object.assign(new Error('nope'), { code: 'permission-denied' });
    await expect(addReminderTask('u1', { title: 'a', dueDate: '2026-12-02' }).saved).rejects.toThrow('nope');
    failWith = null;
  });
});
