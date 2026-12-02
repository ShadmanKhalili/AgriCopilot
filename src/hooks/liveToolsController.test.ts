import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_VISIBLE_LIVE_CARDS,
  SETTLED_CARD_LINGER_MS,
  createLiveToolsController,
  isSameProposal,
  type LiveToolsControllerDeps,
} from './liveToolsController';
import type { LiveToolRequest, LiveToolResponse } from '../utils/liveToolCalls';

const cost = (over: Record<string, unknown> = {}) =>
  ({ id: 'cost001', kind: 'log_cost', seasonId: 's1', crop: 'potato', category: 'fertilizer', amount: 900, date: '2026-11-29', ...over }) as any;
const reminder = (over: Record<string, unknown> = {}) =>
  ({ id: 'rem0001', kind: 'add_reminder', title: 'আবার দেখুন', dueDate: '2026-12-04', ...over }) as any;

const done = (extra: Partial<LiveToolResponse> = {}): LiveToolResponse => ({ status: 'done', response: { ok: true }, sources: [], ...extra });

const message = (...calls: { id: string; name: string; args?: Record<string, unknown> }[]) => ({
  toolCall: { functionCalls: calls.map((c) => ({ args: {}, ...c })) },
});

/** Let every promise that can run, run. Timers are real except where a test fakes them. */
const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

interface Rig {
  session: { sendToolResponse: ReturnType<typeof vi.fn> };
  callTool: ReturnType<typeof vi.fn>;
  controller: ReturnType<typeof createLiveToolsController>;
  turns: { role: string; text: string }[];
  setSession: (s: Rig['session'] | null) => void;
  deps: LiveToolsControllerDeps;
}

const makeRig = (over: Partial<LiveToolsControllerDeps> = {}): Rig => {
  const session = { sendToolResponse: vi.fn() };
  let current: Rig['session'] | null = session;
  const callTool = vi.fn(async (_req: LiveToolRequest, _signal?: AbortSignal) => done());
  const turns = [{ role: 'user', text: 'আজ ৯০০ টাকার সার কিনলাম' }];
  const deps: LiveToolsControllerDeps = {
    getSession: () => current,
    getLang: () => 'bn',
    getFarmerTurns: () => turns,
    getLocation: () => ({ latitude: 21.456, longitude: 91.97 }),
    getToday: () => ({ readingAt: '2026-11-29T05:00:00.000Z', temp: 27 }),
    callTool,
    sleep: async () => undefined,
    ...over,
  };
  const controller = createLiveToolsController(deps);
  return { session, callTool, controller, turns, setSession: (s) => (current = s), deps };
};

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('handleMessage', () => {
  it('returns false for a message that is not about tools, and true for one that is', () => {
    const { controller } = makeRig();
    expect(controller.handleMessage({ serverContent: { turnComplete: true } })).toBe(false);
    expect(controller.handleMessage(null)).toBe(false);
    expect(controller.handleMessage('x')).toBe(false);
    expect(controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }))).toBe(true);
    expect(controller.handleMessage({ toolCallCancellation: { ids: ['c1'] } })).toBe(true);
    expect(controller.handleMessage({ toolCall: {} })).toBe(true);
  });

  it('runs the calls on the server and sends ONE response for the batch', async () => {
    const rig = makeRig();
    rig.callTool.mockImplementation(async (req) => done({ response: { tool: req.name } }));
    rig.controller.handleMessage(
      message({ id: 'c1', name: 'get_today_farm_actions' }, { id: 'c2', name: 'get_open_tasks' }, { id: 'c3', name: 'get_my_money' }),
    );
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(3);
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
    expect(rig.session.sendToolResponse).toHaveBeenCalledWith({
      functionResponses: [
        { id: 'c1', name: 'get_today_farm_actions', response: { tool: 'get_today_farm_actions' } },
        { id: 'c2', name: 'get_open_tasks', response: { tool: 'get_open_tasks' } },
        { id: 'c3', name: 'get_my_money', response: { tool: 'get_my_money' } },
      ],
    });
  });

  it('runs the calls in parallel', async () => {
    const rig = makeRig();
    const releases: (() => void)[] = [];
    rig.callTool.mockImplementation(
      (req: LiveToolRequest) =>
        new Promise<LiveToolResponse>((resolve) => {
          releases.push(() => resolve(done({ response: { tool: req.name } })));
        }),
    );
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }, { id: 'c2', name: 'get_my_money' }));
    await flush();
    // Both are on their way before either has answered.
    expect(releases).toHaveLength(2);
    expect(rig.session.sendToolResponse).not.toHaveBeenCalled();
    releases.forEach((release) => release());
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
  });

  it('sends what the server needs: the farmer\'s words, language, position and today', async () => {
    const rig = makeRig();
    rig.turns.push({ role: 'model', text: 'ঠিক আছে' }, { role: 'user', text: 'হ্যাঁ' });
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost', args: { amount: 900, category: 'fertilizer' } }));
    await flush();
    const [req, signal] = rig.callTool.mock.calls[0];
    expect(req).toEqual({
      name: 'propose_log_cost',
      args: { amount: 900, category: 'fertilizer' },
      lang: 'bn',
      farmerTexts: ['আজ ৯০০ টাকার সার কিনলাম', 'হ্যাঁ'],
      location: { lat: 21.46, lon: 91.97 },
      today: { readingAt: '2026-11-29T05:00:00.000Z', temp: 27 },
    });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it('waits for the last words of the farmer before a propose call is sent, but not for a read call', async () => {
    const order: string[] = [];
    const rig = makeRig({
      sleep: async () => {
        order.push('sleep');
      },
      settleMs: 400,
    });
    rig.callTool.mockImplementation(async (req: LiveToolRequest) => {
      order.push(`call:${req.name}:${req.farmerTexts.join('|')}`);
      return done();
    });
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    // The rest of the sentence arrives while the call waits.
    rig.turns.push({ role: 'user', text: 'ইউরিয়া' });
    await flush();
    expect(order.filter((o) => o.startsWith('call:propose_log_cost'))[0]).toBe('call:propose_log_cost:আজ ৯০০ টাকার সার কিনলাম ইউরিয়া');

    order.length = 0;
    rig.controller.handleMessage(message({ id: 'c2', name: 'get_open_tasks' }));
    await flush();
    // The only sleep is the one that caps the weather reading, never one before the call.
    expect(order.indexOf('sleep')).toBeGreaterThan(-1);
    expect(order.findIndex((o) => o.startsWith('call:get_open_tasks'))).toBeGreaterThan(-1);
  });

  it('a failed tool is answered to the model, never thrown, and never blocks the next one', async () => {
    const rig = makeRig();
    rig.callTool.mockRejectedValueOnce(new Error('boom'));
    expect(() => rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }))).not.toThrow();
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenLastCalledWith({
      functionResponses: [{ id: 'c1', name: 'get_open_tasks', response: { error: 'tool_unavailable' } }],
    });
    rig.controller.handleMessage(message({ id: 'c2', name: 'get_my_money' }));
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(2);
  });

  it('a session that throws on send does not throw into the caller', async () => {
    const rig = makeRig();
    rig.session.sendToolResponse.mockImplementation(() => {
      throw new Error('socket closed');
    });
    expect(() => rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }))).not.toThrow();
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
  });

  it('a call with arguments that are too large is answered as invalid, without a request', async () => {
    const rig = makeRig();
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_remember_fact', args: { text: 'ক'.repeat(5000) } }));
    await flush();
    expect(rig.callTool).not.toHaveBeenCalled();
    expect(rig.session.sendToolResponse).toHaveBeenCalledWith({
      functionResponses: [{ id: 'c1', name: 'propose_remember_fact', response: { error: 'invalid_arguments', reason: 'arguments_too_large' } }],
    });
  });
});

describe('the cap of 20 calls per session', () => {
  it('answers the calls over it with too_many_tool_calls and no request', async () => {
    const rig = makeRig();
    const batch = (from: number, n: number) => message(...Array.from({ length: n }, (_, i) => ({ id: `c${from + i}`, name: 'get_open_tasks' })));
    rig.controller.handleMessage(batch(0, 18));
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(18);

    rig.controller.handleMessage(batch(18, 5));
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(20);
    const last = rig.session.sendToolResponse.mock.calls[1][0].functionResponses;
    expect(last).toHaveLength(5);
    expect(last.slice(0, 3).every((r: any) => r.response.error === 'too_many_tool_calls')).toBe(true);
    expect(last.slice(3).every((r: any) => r.response.ok === true)).toBe(true);

    rig.controller.handleMessage(batch(40, 1));
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(20);
    expect(rig.session.sendToolResponse.mock.calls[2][0].functionResponses[0].response).toEqual({ error: 'too_many_tool_calls' });
  });

  it('starts again after reset()', async () => {
    const rig = makeRig();
    rig.controller.handleMessage(message(...Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: 'get_open_tasks' }))));
    await flush();
    rig.controller.reset();
    rig.controller.handleMessage(message({ id: 'n1', name: 'get_open_tasks' }));
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(21);
  });
});

describe('cancellation', () => {
  it('skips a cancelled call: no request, no response for that id', async () => {
    const rig = makeRig();
    // The cancellation reaches the controller before the call is run (the message order is not guaranteed).
    rig.controller.handleMessage({ toolCallCancellation: { ids: ['c1'] } });
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }, { id: 'c2', name: 'get_my_money' }));
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(1);
    expect(rig.session.sendToolResponse).toHaveBeenCalledWith({
      functionResponses: [{ id: 'c2', name: 'get_my_money', response: { ok: true } }],
    });
  });

  it('a call cancelled while it is on its way is not answered and shows no card', async () => {
    const rig = makeRig();
    let release: () => void = () => undefined;
    rig.callTool.mockImplementation(
      () =>
        new Promise<LiveToolResponse>((resolve) => {
          release = () => resolve(done({ proposal: cost() }));
        }),
    );
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    rig.controller.handleMessage({ toolCallCancellation: { ids: ['c1'] } });
    release();
    await flush();
    expect(rig.session.sendToolResponse).not.toHaveBeenCalled();
    expect(rig.controller.getSnapshot().cards).toEqual([]);
    expect(rig.controller.getActions()).toEqual([]);
    expect(rig.controller.getSnapshot().busy).toBe(false);
  });
});

describe('cards', () => {
  it('a propose_* result becomes a card and an action "proposed"; the model hears the server\'s answer', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ response: { shown: true }, proposal: cost() }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    const snap = rig.controller.getSnapshot();
    expect(snap.cards).toHaveLength(1);
    expect(snap.cards[0]).toMatchObject({ id: 'cost001', kind: 'proposal' });
    expect(snap.actions).toEqual([{ name: 'propose_log_cost', status: 'proposed' }]);
    expect(rig.session.sendToolResponse).toHaveBeenCalledWith({
      functionResponses: [{ id: 'c1', name: 'propose_log_cost', response: { shown: true } }],
    });
  });

  it('an open_screen result becomes a button, shown once', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ openScreen: { screen: 'weather' } }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'open_screen' }));
    await flush();
    rig.controller.handleMessage(message({ id: 'c2', name: 'open_screen' }));
    await flush();
    const cards = rig.controller.getSnapshot().cards;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toEqual({ id: 'screen_weather', kind: 'screen', screen: { screen: 'weather' } });
    // A screen is not something the farmer saves: it is not an action of the summary.
    expect(rig.controller.getActions()).toEqual([]);
  });

  it('a malformed proposal never reaches the screen, and the model is told so', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ proposal: cost({ amount: 'lots' }) }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    expect(rig.controller.getSnapshot().cards).toEqual([]);
    expect(rig.session.sendToolResponse.mock.calls[0][0].functionResponses[0].response).toEqual({ error: 'proposal_unavailable' });
  });

  it('a failed result adds no card', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue({ status: 'failed', response: { error: 'invalid_arguments', reason: 'amount_not_in_message' }, sources: [] });
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    expect(rig.controller.getSnapshot().cards).toEqual([]);
    expect(rig.controller.getActions()).toEqual([]);
  });

  it('the same proposal asked for twice is shown once', async () => {
    const rig = makeRig();
    let n = 0;
    rig.callTool.mockImplementation(async () => done({ proposal: cost({ id: `cost00${(n += 1)}` }) }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    rig.controller.handleMessage(message({ id: 'c2', name: 'propose_log_cost' }));
    await flush();
    expect(rig.controller.getSnapshot().cards).toHaveLength(1);
    expect(rig.controller.getActions()).toHaveLength(1);
    expect(isSameProposal(cost({ id: 'a1b2c3' }), cost({ id: 'z9y8x7' }))).toBe(true);
    expect(isSameProposal(cost(), cost({ amount: 901 }))).toBe(false);
    expect(isSameProposal(cost(), reminder())).toBe(false);
  });

  it('shows at most 3 cards, newest first; the oldest goes when a 4th arrives', async () => {
    const rig = makeRig();
    const queue = ['aaaa01', 'bbbb02', 'cccc03', 'dddd04'].map((id, i) => cost({ id, amount: 100 + i }));
    rig.callTool.mockImplementation(async () => done({ proposal: queue.shift() }));
    for (let i = 0; i < 4; i += 1) {
      rig.controller.handleMessage(message({ id: `c${i}`, name: 'propose_log_cost' }));
      await flush();
    }
    expect(MAX_VISIBLE_LIVE_CARDS).toBe(3);
    expect(rig.controller.getSnapshot().cards.map((c) => c.id)).toEqual(['dddd04', 'cccc03', 'bbbb02']);
  });

  it('when a 4th card arrives, an answered card goes before an unanswered one', async () => {
    const rig = makeRig();
    const queue = ['aaaa01', 'bbbb02', 'cccc03', 'dddd04'].map((id, i) => cost({ id, amount: 100 + i }));
    rig.callTool.mockImplementation(async () => done({ proposal: queue.shift() }));
    for (let i = 0; i < 3; i += 1) {
      rig.controller.handleMessage(message({ id: `c${i}`, name: 'propose_log_cost' }));
      await flush();
    }
    // The farmer answered the middle one (the card stays a few seconds).
    rig.controller.recordOutcome('bbbb02', 'done');
    rig.controller.handleMessage(message({ id: 'c3', name: 'propose_log_cost' }));
    await flush();
    expect(rig.controller.getSnapshot().cards.map((c) => c.id)).toEqual(['dddd04', 'cccc03', 'aaaa01']);
  });

  it('dismissCard removes a card, and tells the listeners', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ proposal: cost() }));
    const listener = vi.fn();
    rig.controller.subscribe(listener);
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    listener.mockClear();
    rig.controller.dismissCard('cost001');
    expect(rig.controller.getSnapshot().cards).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    // A card the farmer closed was offered, not answered.
    expect(rig.controller.getActions()).toEqual([{ name: 'propose_log_cost', status: 'proposed' }]);
    listener.mockClear();
    rig.controller.dismissCard('nothing');
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the snapshot the same object until something changes (useSyncExternalStore needs that)', async () => {
    const rig = makeRig();
    const a = rig.controller.getSnapshot();
    expect(rig.controller.getSnapshot()).toBe(a);
    rig.callTool.mockResolvedValue(done({ proposal: cost() }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    expect(rig.controller.getSnapshot()).not.toBe(a);
  });

  it('unsubscribe stops the notices', () => {
    const rig = makeRig();
    const listener = vi.fn();
    const off = rig.controller.subscribe(listener);
    rig.controller.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    rig.controller.reset();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('busy', () => {
  it('is true while a call is on its way, false when the answer is sent', async () => {
    const rig = makeRig();
    let release: () => void = () => undefined;
    rig.callTool.mockImplementation(
      () =>
        new Promise<LiveToolResponse>((resolve) => {
          release = () => resolve(done());
        }),
    );
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    expect(rig.controller.getSnapshot().busy).toBe(true);
    release();
    await flush();
    expect(rig.controller.getSnapshot().busy).toBe(false);
  });
});

describe('how a card ended (recordOutcome)', () => {
  it('records done, declined and failed on the action', async () => {
    const rig = makeRig();
    const queue = [cost({ id: 'aaaa01' }), reminder({ id: 'bbbb02' }), cost({ id: 'cccc03', amount: 50 })];
    rig.callTool.mockImplementation(async () => done({ proposal: queue.shift() }));
    for (let i = 0; i < 3; i += 1) {
      rig.controller.handleMessage(message({ id: `c${i}`, name: 'propose_x' }));
      await flush();
    }
    rig.controller.recordOutcome('aaaa01', 'done');
    rig.controller.recordOutcome('bbbb02', 'declined');
    rig.controller.recordOutcome('cccc03', 'failed');
    expect(rig.controller.getActions()).toEqual([
      { name: 'propose_log_cost', status: 'done' },
      { name: 'propose_add_reminder', status: 'declined' },
      { name: 'propose_log_cost', status: 'failed' },
    ]);
    expect(rig.controller.getSnapshot().actions).toEqual(rig.controller.getActions());
  });

  it('a failed save that is tried again can end as done', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ proposal: cost() }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    rig.controller.recordOutcome('cost001', 'failed');
    expect(rig.controller.getActions()[0].status).toBe('failed');
    rig.controller.recordOutcome('cost001', 'done');
    expect(rig.controller.getActions()[0].status).toBe('done');
  });

  it('ignores a card it does not know', () => {
    const rig = makeRig();
    const listener = vi.fn();
    rig.controller.subscribe(listener);
    rig.controller.recordOutcome('ghost01', 'done');
    expect(listener).not.toHaveBeenCalled();
    expect(rig.controller.getActions()).toEqual([]);
  });

  it('an answered card goes away after a few seconds; a failed one stays', async () => {
    const rig = makeRig({ lingerMs: SETTLED_CARD_LINGER_MS });
    const queue = [cost({ id: 'aaaa01' }), cost({ id: 'bbbb02', amount: 70 })];
    rig.callTool.mockImplementation(async () => done({ proposal: queue.shift() }));
    for (let i = 0; i < 2; i += 1) {
      rig.controller.handleMessage(message({ id: `c${i}`, name: 'propose_log_cost' }));
      await flush();
    }
    vi.useFakeTimers();
    rig.controller.recordOutcome('aaaa01', 'done');
    rig.controller.recordOutcome('bbbb02', 'failed');
    expect(rig.controller.getSnapshot().cards).toHaveLength(2);
    vi.advanceTimersByTime(SETTLED_CARD_LINGER_MS - 1);
    expect(rig.controller.getSnapshot().cards).toHaveLength(2);
    vi.advanceTimersByTime(2);
    expect(rig.controller.getSnapshot().cards.map((c) => c.id)).toEqual(['bbbb02']);
    // The action is still on record for the summary.
    expect(rig.controller.getActions()).toEqual([
      { name: 'propose_log_cost', status: 'done' },
      { name: 'propose_log_cost', status: 'failed' },
    ]);
  });

  it('a card that failed after it was saved (a queued save refused later) stays and counts as failed', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ proposal: cost() }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    vi.useFakeTimers();
    rig.controller.recordOutcome('cost001', 'done');
    rig.controller.recordOutcome('cost001', 'failed');
    vi.advanceTimersByTime(SETTLED_CARD_LINGER_MS * 2);
    expect(rig.controller.getSnapshot().cards).toHaveLength(1);
    expect(rig.controller.getActions()[0].status).toBe('failed');
  });

  it('keeps at most the latest 10 actions', async () => {
    const rig = makeRig();
    let n = 0;
    rig.callTool.mockImplementation(async () => done({ proposal: cost({ id: `cost${String(n).padStart(3, '0')}`, amount: (n += 1) }) }));
    for (let i = 0; i < 12; i += 1) {
      rig.controller.handleMessage(message({ id: `c${i}`, name: 'propose_log_cost' }));
      await flush();
    }
    expect(rig.controller.getActions()).toHaveLength(10);
  });
});

describe('reset', () => {
  it('forgets the cards and actions, and ignores answers still on their way', async () => {
    const rig = makeRig();
    let release: () => void = () => undefined;
    rig.callTool.mockImplementation(
      () =>
        new Promise<LiveToolResponse>((resolve) => {
          release = () => resolve(done({ proposal: cost() }));
        }),
    );
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    expect(rig.controller.getSnapshot().busy).toBe(true);
    rig.controller.reset();
    expect(rig.controller.getSnapshot()).toEqual({ cards: [], actions: [], busy: false });
    release();
    await flush();
    expect(rig.session.sendToolResponse).not.toHaveBeenCalled();
    expect(rig.controller.getSnapshot()).toEqual({ cards: [], actions: [], busy: false });
  });

  it('aborts the requests on their way', async () => {
    const rig = makeRig();
    let seen: AbortSignal | undefined;
    rig.callTool.mockImplementation(async (_req: LiveToolRequest, signal?: AbortSignal) => {
      seen = signal;
      return new Promise<LiveToolResponse>(() => undefined);
    });
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    expect(seen?.aborted).toBe(false);
    rig.controller.reset();
    expect(seen?.aborted).toBe(true);
  });

  it('the answer of a call asked before a reset is not applied after a new session started', async () => {
    const rig = makeRig();
    const releases: (() => void)[] = [];
    rig.callTool.mockImplementation(
      () =>
        new Promise<LiveToolResponse>((resolve) => {
          releases.push(() => resolve(done({ proposal: cost() })));
        }),
    );
    rig.controller.handleMessage(message({ id: 'old', name: 'propose_log_cost' }));
    await flush();
    rig.controller.reset();
    rig.callTool.mockResolvedValue(done({ proposal: reminder() }));
    rig.controller.handleMessage(message({ id: 'new', name: 'propose_add_reminder' }));
    await flush();
    releases[0]();
    await flush();
    expect(rig.controller.getSnapshot().cards.map((c) => c.id)).toEqual(['rem0001']);
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
    expect(rig.session.sendToolResponse.mock.calls[0][0].functionResponses[0].id).toBe('new');
  });

  it('an outcome for a card of the earlier session is ignored', async () => {
    const rig = makeRig();
    rig.callTool.mockResolvedValue(done({ proposal: cost() }));
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    rig.controller.reset();
    rig.controller.recordOutcome('cost001', 'done');
    expect(rig.controller.getActions()).toEqual([]);
  });
});

describe('a reconnect while calls are waiting (failPending)', () => {
  const waiting = (rig: Rig) => {
    const releases: (() => void)[] = [];
    rig.callTool.mockImplementation(
      (req: LiveToolRequest) =>
        new Promise<LiveToolResponse>((resolve) => {
          releases.push(() => resolve(done({ response: { tool: req.name }, ...(req.name === 'propose_log_cost' ? { proposal: cost() } : {}) })));
        }),
    );
    return releases;
  };

  it('answers the waiting calls as tool_unavailable on the old session, and does not answer them again', async () => {
    const rig = makeRig();
    const releases = waiting(rig);
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }, { id: 'c2', name: 'propose_log_cost' }));
    await flush();
    rig.controller.failPending(rig.session);
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
    expect(rig.session.sendToolResponse).toHaveBeenCalledWith({
      functionResponses: [
        { id: 'c1', name: 'get_open_tasks', response: { error: 'tool_unavailable' } },
        { id: 'c2', name: 'propose_log_cost', response: { error: 'tool_unavailable' } },
      ],
    });
    // The server's answers arrive later: nothing is sent again, but the farmer still gets the card.
    releases.forEach((release) => release());
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
    expect(rig.controller.getSnapshot().cards.map((c) => c.id)).toEqual(['cost001']);
    expect(rig.controller.getSnapshot().busy).toBe(false);
  });

  it('never sends anything on the NEW session (a resume starts before the call, Gemini would not know the ids)', async () => {
    const rig = makeRig();
    const releases = waiting(rig);
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    // The old socket is already dead: the send throws and is swallowed.
    rig.session.sendToolResponse.mockImplementation(() => {
      throw new Error('CLOSED');
    });
    const fresh = { sendToolResponse: vi.fn() };
    expect(() => rig.controller.failPending(rig.session)).not.toThrow();
    rig.setSession(fresh);
    releases[0]();
    await flush();
    expect(fresh.sendToolResponse).not.toHaveBeenCalled();
    // Calls the model makes on the new session are answered there as usual.
    rig.callTool.mockResolvedValue(done());
    rig.controller.handleMessage(message({ id: 'n1', name: 'get_open_tasks' }));
    await flush();
    expect(fresh.sendToolResponse).toHaveBeenCalledTimes(1);
  });

  it('does not answer a cancelled call, and never answers one twice', async () => {
    const rig = makeRig();
    const releases = waiting(rig);
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }, { id: 'c2', name: 'get_my_money' }));
    await flush();
    rig.controller.handleMessage({ toolCallCancellation: { ids: ['c1'] } });
    rig.controller.failPending(rig.session);
    expect(rig.session.sendToolResponse.mock.calls[0][0].functionResponses).toEqual([
      { id: 'c2', name: 'get_my_money', response: { error: 'tool_unavailable' } },
    ]);
    releases.forEach((release) => release());
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
    rig.controller.failPending(rig.session);
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
  });

  it('with nothing waiting it sends nothing', async () => {
    const rig = makeRig();
    rig.controller.failPending(rig.session);
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
    rig.controller.failPending(rig.session);
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
  });

  it('uses the current session when none is given, and survives having none', async () => {
    const rig = makeRig();
    waiting(rig);
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    rig.setSession(null);
    expect(() => rig.controller.failPending()).not.toThrow();
    expect(rig.session.sendToolResponse).not.toHaveBeenCalled();
  });
});

describe('the end of a session (closeSession)', () => {
  const propose = async (rig: Rig, id = 'cost001') => {
    rig.callTool.mockResolvedValue(done({ proposal: cost({ id }) }));
    rig.controller.handleMessage(message({ id: 'c-' + id, name: 'propose_log_cost' }));
    await flush();
  };

  it('resolves with the actions at once when no save is in flight, and resets', async () => {
    const rig = makeRig();
    await propose(rig);
    const actions = await rig.controller.closeSession();
    expect(actions).toEqual([{ name: 'propose_log_cost', status: 'proposed' }]);
    expect(rig.controller.getSnapshot()).toEqual({ cards: [], actions: [], busy: false });
  });

  it('waits for a "yes" that is still being saved, so the action reads done, not proposed', async () => {
    const rig = makeRig();
    await propose(rig);
    let finishSave: () => void = () => undefined;
    rig.controller.trackSave('cost001', new Promise<void>((resolve) => (finishSave = resolve)));
    const closing = rig.controller.closeSession();
    // The session is gone at once: no card, no actions to read, a new session can start.
    expect(rig.controller.getSnapshot().cards).toEqual([]);
    expect(rig.controller.getActions()).toEqual([]);
    // The save ends and tells the card's outcome, after the reset.
    rig.controller.recordOutcome('cost001', 'done');
    finishSave();
    expect(await closing).toEqual([{ name: 'propose_log_cost', status: 'done' }]);
    // The outcome did not leak into the new session.
    expect(rig.controller.getActions()).toEqual([]);
  });

  it('reports a save that failed as failed', async () => {
    const rig = makeRig();
    await propose(rig);
    let finishSave: () => void = () => undefined;
    rig.controller.trackSave('cost001', new Promise<void>((resolve) => (finishSave = resolve)));
    const closing = rig.controller.closeSession();
    rig.controller.recordOutcome('cost001', 'failed');
    finishSave();
    expect(await closing).toEqual([{ name: 'propose_log_cost', status: 'failed' }]);
  });

  it('gives up waiting after the limit: the card is still proposed (we do not know)', async () => {
    const rig = makeRig();
    await propose(rig);
    vi.useFakeTimers();
    rig.controller.trackSave('cost001', new Promise<void>(() => undefined));
    let result: unknown = null;
    void rig.controller.closeSession(2000).then((actions) => (result = actions));
    await vi.advanceTimersByTimeAsync(1999);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(2);
    expect(result).toEqual([{ name: 'propose_log_cost', status: 'proposed' }]);
  });

  it('a save that rejected does not break the wait', async () => {
    const rig = makeRig();
    await propose(rig);
    rig.controller.trackSave('cost001', Promise.reject(new Error('boom')));
    await expect(rig.controller.closeSession()).resolves.toEqual([{ name: 'propose_log_cost', status: 'proposed' }]);
  });

  it('a late outcome after the wait ended changes nothing in the next session', async () => {
    const rig = makeRig();
    await propose(rig);
    vi.useFakeTimers();
    rig.controller.trackSave('cost001', new Promise<void>(() => undefined));
    const closing = rig.controller.closeSession(10);
    await vi.advanceTimersByTimeAsync(11);
    await closing;
    rig.controller.recordOutcome('cost001', 'done');
    expect(rig.controller.getActions()).toEqual([]);
  });

  it('a second tap that ends at once does not hide the save that is still in flight', async () => {
    const rig = makeRig();
    await propose(rig);
    let finishSave: () => void = () => undefined;
    rig.controller.trackSave('cost001', new Promise<void>((resolve) => (finishSave = resolve)));
    rig.controller.trackSave('cost001', Promise.resolve());
    let result: unknown = null;
    void rig.controller.closeSession(5000).then((actions) => (result = actions));
    await flush();
    expect(result).toBeNull();
    rig.controller.recordOutcome('cost001', 'done');
    finishSave();
    await flush();
    expect(result).toEqual([{ name: 'propose_log_cost', status: 'done' }]);
  });

  it('a save that already finished is not waited for', async () => {
    const rig = makeRig();
    await propose(rig);
    rig.controller.trackSave('cost001', Promise.resolve());
    await flush();
    await expect(rig.controller.closeSession()).resolves.toEqual([{ name: 'propose_log_cost', status: 'proposed' }]);
  });
});

describe('reconnects', () => {
  it('answers on the session that asked, and not on a new connection', async () => {
    const rig = makeRig();
    let release: () => void = () => undefined;
    rig.callTool.mockImplementation(
      () =>
        new Promise<LiveToolResponse>((resolve) => {
          release = () => resolve(done({ proposal: cost() }));
        }),
    );
    rig.controller.handleMessage(message({ id: 'c1', name: 'propose_log_cost' }));
    await flush();
    // The connection dropped and a new session replaced it.
    const fresh = { sendToolResponse: vi.fn() };
    rig.setSession(fresh);
    release();
    await flush();
    expect(rig.session.sendToolResponse).not.toHaveBeenCalled();
    expect(fresh.sendToolResponse).not.toHaveBeenCalled();
    // The farmer still gets the card they asked for.
    expect(rig.controller.getSnapshot().cards).toHaveLength(1);
  });

  it('sends nothing while there is no session (a reconnect in progress)', async () => {
    const rig = makeRig();
    let release: () => void = () => undefined;
    rig.callTool.mockImplementation(
      () =>
        new Promise<LiveToolResponse>((resolve) => {
          release = () => resolve(done());
        }),
    );
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    rig.setSession(null);
    release();
    await flush();
    expect(rig.session.sendToolResponse).not.toHaveBeenCalled();
    expect(rig.controller.getSnapshot().busy).toBe(false);
  });

  it('keeps working on the new session for later calls', async () => {
    const rig = makeRig();
    const fresh = { sendToolResponse: vi.fn() };
    rig.setSession(fresh);
    rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }));
    await flush();
    expect(fresh.sendToolResponse).toHaveBeenCalledTimes(1);
  });

  it('never throws when the app callbacks throw', async () => {
    const rig = makeRig({
      getFarmerTurns: () => {
        throw new Error('x');
      },
      getLocation: () => {
        throw new Error('x');
      },
      getToday: () => {
        throw new Error('x');
      },
      getLang: () => {
        throw new Error('x');
      },
    });
    expect(() => rig.controller.handleMessage(message({ id: 'c1', name: 'get_open_tasks' }))).not.toThrow();
    await flush();
    expect(rig.callTool).toHaveBeenCalledTimes(1);
    expect(rig.callTool.mock.calls[0][0]).toMatchObject({ lang: 'bn', farmerTexts: [] });
    expect(rig.session.sendToolResponse).toHaveBeenCalledTimes(1);
  });
});
