import { describe, expect, it } from 'vitest';
import { saveQueue } from './saveQueue';

/** Sends that the test finishes by hand. */
const slow = () => {
  const sent: string[] = [];
  const finish: Array<(ok: boolean) => void> = [];
  const send = (job: string) => {
    sent.push(job);
    return new Promise<boolean>((resolve) => finish.push(resolve));
  };
  return { sent, finish, send };
};

describe('saveQueue', () => {
  it('has nothing to wait for when nothing changed', async () => {
    expect(await saveQueue<string>(async () => true, () => true).flush()).toBe(true);
  });

  it('waits for a send that is still on its way', async () => {
    const s = slow();
    const q = saveQueue(s.send, () => true);
    q.put('a');
    void q.flush();
    let answer: boolean | null = null;
    const second = q.flush().then((ok) => { answer = ok; });
    await Promise.resolve();
    expect(answer).toBeNull();
    s.finish[0](false);
    await second;
    expect(answer).toBe(false);
  });

  it('keeps a change that could not be sent, and sends it next time', async () => {
    let ok = false;
    const sent: string[] = [];
    const q = saveQueue<string>(async (job) => (sent.push(job), ok), () => true);
    q.put('a');
    expect(await q.flush()).toBe(false);
    expect(q.waiting()).toBe('a');
    ok = true;
    expect(await q.flush()).toBe(true);
    expect(sent).toEqual(['a', 'a']);
    expect(q.waiting()).toBeNull();
  });

  it('sends a newer change after the one on its way, never the old one again', async () => {
    const s = slow();
    const q = saveQueue(s.send, () => true);
    q.put('old');
    void q.flush();
    q.put('new');
    const all = q.flush();
    expect(s.sent).toEqual(['old']);
    s.finish[0](false);
    await new Promise((r) => setTimeout(r));
    expect(s.sent).toEqual(['old', 'new']);
    s.finish[1](true);
    expect(await all).toBe(true);
    expect(q.waiting()).toBeNull();
  });

  it('says when a send is on its way, so a change undone meanwhile is queued too', async () => {
    const s = slow();
    const q = saveQueue(s.send, () => true);
    expect(q.sending()).toBe(false);
    q.put('ticked');
    void q.flush();
    expect(q.sending()).toBe(true);
    q.put('unticked');
    const all = q.flush();
    s.finish[0](true);
    await new Promise((r) => setTimeout(r));
    expect(s.sent).toEqual(['ticked', 'unticked']);
    s.finish[1](true);
    expect(await all).toBe(true);
    expect(q.sending()).toBe(false);
  });

  it('without internet says so and keeps the change', async () => {
    const q = saveQueue<string>(async () => true, () => false);
    q.put('a');
    expect(await q.flush()).toBe(false);
    expect(q.waiting()).toBe('a');
    q.drop();
    expect(await q.flush()).toBe(true);
  });
});
