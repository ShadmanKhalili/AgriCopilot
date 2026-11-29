import { describe, expect, it, vi } from 'vitest';
import type { AssistantProposal } from '../../constants/assistant';
import type { ProposalResult } from '../../services/assistantActions';
import { createProposalFlow, type CardEnd } from './proposalFlow';

const cost: AssistantProposal = {
  id: 'prop_cost01',
  kind: 'log_cost',
  seasonId: 's1',
  crop: 'potato',
  category: 'fertilizer',
  amount: 900,
  date: '2026-11-29',
};

const setup = (execute: (uid: string | null, p: AssistantProposal) => Promise<ProposalResult>) => {
  const ends: CardEnd<{ n: number }>[] = [];
  const uid: string | null = 'u1';
  const flow = createProposalFlow<{ n: number }>(() => ({
    execute,
    getUid: () => uid,
    onEnd: (end) => ends.push(end),
    onChange: () => undefined,
  }));
  return { flow, ends };
};

describe('createProposalFlow', () => {
  it('saves on yes and tells the caller once', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, savedId: 'x' });
    const { flow, ends } = setup(execute);
    await flow.answer(cost, true, { n: 1 });
    expect(execute).toHaveBeenCalledWith('u1', cost);
    expect(flow.stateOf(cost.id)).toEqual({ status: 'saved' });
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ state: { status: 'saved' }, record: true, ctx: { n: 1 } });
    // Answered once.
    await flow.answer(cost, true, { n: 1 });
    await flow.answer(cost, false, { n: 1 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(ends).toHaveLength(1);
  });

  it('saves nothing on no', async () => {
    const execute = vi.fn();
    const { flow, ends } = setup(execute);
    await flow.answer(cost, false, { n: 1 });
    expect(execute).not.toHaveBeenCalled();
    expect(flow.stateOf(cost.id)).toEqual({ status: 'declined' });
    expect(ends[0].record).toBe(true);
  });

  it('lets a failed card be dismissed, and records the failure line only once', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: false, reason: 'invalid' });
    const { flow, ends } = setup(execute);
    await flow.answer(cost, true, { n: 1 });
    expect(flow.stateOf(cost.id)).toEqual({ status: 'failed', reason: 'invalid' });
    await flow.answer(cost, true, { n: 1 });
    expect(ends.map((e) => e.record)).toEqual([true, false]);
    await flow.answer(cost, false, { n: 1 });
    expect(flow.stateOf(cost.id)).toEqual({ status: 'declined' });
  });

  it('turns a queued save that is refused later back into a failure and says so (late)', async () => {
    let settle: (v: 'saved' | 'failed') => void = () => undefined;
    const settled = new Promise<'saved' | 'failed'>((resolve) => (settle = resolve));
    const execute = vi.fn().mockResolvedValue({ ok: true, savedId: 'x', queued: true, settled });
    const { flow, ends } = setup(execute);
    await flow.answer(cost, true, { n: 7 });
    expect(flow.stateOf(cost.id)).toEqual({ status: 'saved', queued: true });
    expect(ends).toHaveLength(1);

    settle('failed');
    await settled;
    await Promise.resolve();
    expect(flow.stateOf(cost.id)).toEqual({ status: 'failed', reason: 'error' });
    expect(ends).toHaveLength(2);
    expect(ends[1]).toMatchObject({ late: true, record: true, ctx: { n: 7 }, state: { status: 'failed' } });
    // The card can be answered again now.
    execute.mockResolvedValueOnce({ ok: true, savedId: 'y' });
    await flow.answer(cost, true, { n: 7 });
    expect(flow.stateOf(cost.id)).toEqual({ status: 'saved' });
  });

  it('keeps a queued save that the server accepts later as saved, with no extra line', async () => {
    const settled = Promise.resolve('saved' as const);
    const { flow, ends } = setup(vi.fn().mockResolvedValue({ ok: true, savedId: 'x', queued: true, settled }));
    await flow.answer(cost, true, { n: 1 });
    await settled;
    await Promise.resolve();
    expect(flow.stateOf(cost.id)).toEqual({ status: 'saved', queued: true });
    expect(ends).toHaveLength(1);
  });

  it('forgets every card when the farmer changes, and ignores an answer still on its way', async () => {
    let finish: (r: ProposalResult) => void = () => undefined;
    const execute = vi.fn().mockReturnValue(new Promise<ProposalResult>((resolve) => (finish = resolve)));
    const { flow, ends } = setup(execute);
    const pending = flow.answer(cost, true, { n: 1 });
    expect(flow.stateOf(cost.id)).toEqual({ status: 'saving' });
    flow.accountChanged();
    expect(flow.stateOf(cost.id)).toEqual({ status: 'idle' });
    finish({ ok: true, savedId: 'x' });
    await pending;
    expect(flow.stateOf(cost.id)).toEqual({ status: 'idle' });
    expect(ends).toHaveLength(0);
  });

  it('ignores a late refusal for the earlier farmer', async () => {
    let settle: (v: 'saved' | 'failed') => void = () => undefined;
    const settled = new Promise<'saved' | 'failed'>((resolve) => (settle = resolve));
    const { flow, ends } = setup(vi.fn().mockResolvedValue({ ok: true, savedId: 'x', queued: true, settled }));
    await flow.answer(cost, true, { n: 1 });
    flow.accountChanged();
    settle('failed');
    await settled;
    await Promise.resolve();
    expect(ends).toHaveLength(1);
    expect(flow.stateOf(cost.id)).toEqual({ status: 'idle' });
  });
});
