import { describe, expect, it } from 'vitest';
import { runReminderPass, type ReminderDeps, type ReminderLog } from './task-reminder-job.ts';

const TODAY = '2026-12-24';

/** A world with a clock that moves `perSend` ms for each reminder. */
const world = (uids: string[], options: { perSend?: number; noPhone?: string[]; logBroken?: boolean; saveBroken?: boolean } = {}) => {
  const told: string[] = [];
  let log: ReminderLog | null = null;
  let clock = 0;
  const deps: ReminderDeps = {
    now: () => clock,
    tasksDue: async () => new Map(uids.map((uid) => [uid, { due: 1, overdue: 0 }])),
    readLog: async () => {
      if (options.logBroken) throw new Error('store down');
      return log;
    },
    saveLog: async (next) => {
      if (options.saveBroken) throw new Error('store full');
      log = next;
    },
    send: async (uid) => {
      clock += options.perSend ?? 0;
      if (options.noPhone?.includes(uid)) return 0;
      told.push(uid);
      return 1;
    },
  };
  return { deps, told, newPass: () => (clock = 0) };
};

describe('runReminderPass', () => {
  it('tells nobody twice in one day', async () => {
    const w = world(['a', 'b', 'c']);
    expect(await runReminderPass(TODAY, true, w.deps)).toMatchObject({ farmers: 3, notified: 3, left: 0 });
    expect(await runReminderPass(TODAY, false, w.deps)).toMatchObject({ notified: 0, left: 0 });
    expect(w.told).toEqual(['a', 'b', 'c']);
  });

  it('starts again the next day', async () => {
    const w = world(['a']);
    await runReminderPass(TODAY, true, w.deps);
    await runReminderPass('2026-12-25', true, w.deps);
    expect(w.told).toEqual(['a', 'a']);
  });

  it('stops when time runs out and the next pass finishes the rest', async () => {
    const uids = Array.from({ length: 60 }, (_, i) => `u${i}`);
    const w = world(uids, { perSend: 500 });
    const first = await runReminderPass(TODAY, true, w.deps);
    expect(first.left).toBeGreaterThan(0);
    w.newPass();
    const second = await runReminderPass(TODAY, false, w.deps);
    expect(second.left).toBe(0);
    expect([...w.told].sort()).toEqual([...uids].sort());
  });

  it('tries a phone that did not answer once more, after the others, then leaves it', async () => {
    const w = world(['gone', 'ok'], { noPhone: ['gone'] });
    await runReminderPass(TODAY, true, w.deps);
    await runReminderPass(TODAY, false, w.deps);
    const third = await runReminderPass(TODAY, false, w.deps);
    expect(third).toMatchObject({ notified: 0, left: 0 });
    expect(w.told).toEqual(['ok']);
  });

  it('when the record cannot be written, everybody is told once and not six times', async () => {
    const w = world(['a', 'b'], { saveBroken: true });
    expect(await runReminderPass(TODAY, true, w.deps)).toMatchObject({ notified: 2 });
    for (let pass = 0; pass < 5; pass++) expect(await runReminderPass(TODAY, false, w.deps)).toMatchObject({ skipped: true });
    expect(w.told).toEqual(['a', 'b']);
  });

  it('without the record only the first pass of the day sends', async () => {
    const w = world(['a'], { logBroken: true });
    expect(await runReminderPass(TODAY, false, w.deps)).toMatchObject({ skipped: true });
    expect(w.told).toEqual([]);
    expect(await runReminderPass(TODAY, true, w.deps)).toMatchObject({ notified: 1 });
  });
});
