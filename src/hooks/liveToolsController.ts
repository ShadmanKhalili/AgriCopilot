/**
 * Phase 12: what happens when Gemini Live asks for a tool (React-free, so it
 * is tested without a browser; useLiveTools wraps it).
 *
 *  - A `toolCall` message: every call is run in parallel on the server
 *    (callTool), then ONE `session.sendToolResponse` answers the whole batch.
 *  - A `propose_*` result becomes a card (yes/no), an `open_screen` result a
 *    button. At most 3 cards are visible, newest first.
 *  - A `toolCallCancellation` (the farmer interrupted): a cancelled call that
 *    has not been answered yet is skipped, no response is sent for it.
 *  - At most MAX_LIVE_TOOL_CALLS calls per session; the rest are answered with
 *    `{ error: 'too_many_tool_calls' }` and no request.
 *  - `reset()` (the session ended, or a new one starts) forgets everything:
 *    results still on their way are ignored and cards are gone.
 *  - `closeSession()` is `reset()` for a session that ends: it forgets
 *    everything at once but hands back the actions for the summary, after
 *    waiting a moment (at most 2 s) for a "yes" whose save is still in flight,
 *    so a farmer who taps and stops right away is not told "only offered".
 *  - `failPending(session)` (a reconnect is starting): the calls still waiting
 *    for their answer are answered `{ error: 'tool_unavailable' }` on the old
 *    session, in a try/catch. They are NOT sent on the new one: a resumed session
 *    starts from the last resumable handle, which is never inside a function call
 *    (utils/liveSession.ts nextHandle), so Gemini does not expect those ids there
 *    and might refuse them. The farmer still gets the card they asked for.
 *  - Nothing here throws into the caller. A tool that fails never ends or
 *    blocks the session.
 *
 * "Saved" is only ever the farmer's tap on a card, which is done by the card
 * component (components/live/LiveActionCards.tsx). This file only learns how
 * the card ended (`recordOutcome`) so the session summary can say it.
 */

import type { AssistantLang, AssistantProposal, AssistantToday, OpenScreen } from '../constants/assistant';
import { cleanOpenScreen, cleanProposal } from '../utils/assistantProposal';
import {
  MAX_LIVE_TOOL_CALLS,
  TOO_MANY_TOOL_CALLS_RESPONSE,
  TOOL_UNAVAILABLE_RESPONSE,
  buildLiveToolRequest,
  failedToolResponse,
  isToolMessage,
  planToolCalls,
  readCancelledIds,
  readToolCalls,
  recentFarmerTexts,
  requestPosition,
  toFunctionResponses,
  type LiveFunctionResponse,
  type LiveToolCall,
  type LiveToolRequest,
  type LiveToolResponse,
  type LiveTurn,
} from '../utils/liveToolCalls';

export { MAX_LIVE_TOOL_CALLS };

/** Cards on the screen at once; a new one pushes the oldest out. */
export const MAX_VISIBLE_LIVE_CARDS = 3;
/** Actions kept for the summary (the summary endpoint takes 10). */
export const MAX_LIVE_ACTIONS = 10;
/** An answered card ("saved" / "no") stays this long so the farmer can read it, then goes. */
export const SETTLED_CARD_LINGER_MS = 5000;
/**
 * A `propose_*` call waits this long before it is sent, so the last words of
 * the farmer's sentence (the live transcription runs a little behind the
 * model) are in the text the amount check reads.
 */
export const PROPOSE_SETTLE_MS = 400;
/** The weather reading may take this long to read before a call goes without it. */
export const TODAY_READ_TIMEOUT_MS = 1500;
/** `closeSession()` waits this long for a card save that is still in flight. */
export const SAVE_WAIT_MS = 2000;
/** Cancelled ids remembered (a bound, not a limit anyone reaches). */
const MAX_CANCELLED_IDS = 200;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One thing on the live screen: a yes/no card, or a button that opens a screen. */
export type LiveCard =
  | { id: string; kind: 'proposal'; proposal: AssistantProposal }
  | { id: string; kind: 'screen'; screen: OpenScreen };

/** 'proposed' until the farmer taps; then how the card ended. */
export type LiveActionStatus = 'proposed' | 'done' | 'declined' | 'failed';
export type LiveCardOutcome = Exclude<LiveActionStatus, 'proposed'>;

/** What the summary endpoint is told: the tool name and how it ended. */
export interface LiveAction {
  name: string;
  status: LiveActionStatus;
}

/** The part of the SDK's live session this file uses. */
export interface LiveSessionLike {
  sendToolResponse(params: { functionResponses: LiveFunctionResponse[] }): void;
}

export interface LiveToolsSnapshot {
  /** Newest first, at most 3. */
  cards: LiveCard[];
  actions: LiveAction[];
  /** A tool call is waiting for its answer (show the "analyzing" state). */
  busy: boolean;
}

export interface LiveToolsControllerDeps {
  /** The session that is connected right now (null while a reconnect is in progress). */
  getSession: () => LiveSessionLike | null | undefined;
  getLang: () => AssistantLang;
  /** The whole transcript so far: the farmer's turns have role 'user'. */
  getFarmerTurns: () => readonly LiveTurn[];
  /** {lat, lon} or {latitude, longitude}; anything else is left out. */
  getLocation?: () => unknown;
  /** The weather reading Home shows, as the assistant sends it. May be a promise. */
  getToday?: () => AssistantToday | undefined | null | Promise<AssistantToday | undefined | null>;
  /** services/liveTools.ts callLiveTool. */
  callTool: (req: LiveToolRequest, signal?: AbortSignal) => Promise<LiveToolResponse>;
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
  settleMs?: number;
  lingerMs?: number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The same proposal: every field but the id is equal. */
export const isSameProposal = (a: AssistantProposal, b: AssistantProposal): boolean => {
  const strip = (p: AssistantProposal) => {
    const { id: _id, ...rest } = p as AssistantProposal & Record<string, unknown>;
    return JSON.stringify(Object.keys(rest).sort().map((key) => [key, (rest as Record<string, unknown>)[key]]));
  };
  return a.kind === b.kind && strip(a) === strip(b);
};

/** The tool name recorded for a proposal's action ('propose_log_cost' ...). */
export const proposalActionName = (proposal: AssistantProposal): string => `propose_${proposal.kind}`;

const screenCardId = (screen: OpenScreen): string => `screen_${screen.screen}`;

// ---------------------------------------------------------------------------
// The controller
// ---------------------------------------------------------------------------

export function createLiveToolsController(deps: LiveToolsControllerDeps) {
  const sleep = deps.sleep ?? defaultSleep;
  const settleMs = deps.settleMs ?? PROPOSE_SETTLE_MS;
  const lingerMs = deps.lingerMs ?? SETTLED_CARD_LINGER_MS;

  /** Moves on at every reset: work started before it is ignored when it ends. */
  let generation = 0;
  let used = 0;
  let inFlight = 0;
  let cards: LiveCard[] = [];
  type Entry = { proposalId: string; name: string; status: LiveActionStatus };
  let entries: Entry[] = [];
  /**
   * Entries of a session that is closing while a save is in flight: the card
   * outcome can still reach them, but they are no longer the session's actions.
   */
  const retiring = new Map<string, Entry>();
  /** A "yes" being saved: the card id and a promise that never rejects. */
  const saving = new Map<string, Promise<void>>();
  /** Calls handed to the model's session and not answered yet. `failed`: told "unavailable" already. */
  const pendingCalls = new Map<LiveToolCall, { failed: boolean }>();
  /** Cards the farmer answered ("saved" or "no"): the first to go when a new card needs room. */
  const answered = new Set<string>();
  const lingerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const cancelled = new Set<string>();
  let abort = new AbortController();
  const listeners = new Set<() => void>();

  const actionsList = (): LiveAction[] => entries.slice(-MAX_LIVE_ACTIONS).map(({ name, status }) => ({ name, status }));
  let snapshot: LiveToolsSnapshot = { cards, actions: [], busy: false };

  const emit = () => {
    snapshot = { cards, actions: actionsList(), busy: inFlight > 0 };
    listeners.forEach((listener) => {
      try {
        listener();
      } catch (error) {
        console.warn('A live tools listener failed:', error);
      }
    });
  };

  const clearLinger = (id: string) => {
    const timer = lingerTimers.get(id);
    if (timer !== undefined) clearTimeout(timer);
    lingerTimers.delete(id);
  };

  const removeCard = (id: string): boolean => {
    clearLinger(id);
    answered.delete(id);
    const next = cards.filter((card) => card.id !== id);
    if (next.length === cards.length) return false;
    cards = next;
    return true;
  };

  /** Add a card (newest first). Returns false when the same thing is already on the screen. */
  const addCard = (card: LiveCard): boolean => {
    if (cards.some((existing) => existing.id === card.id)) return false;
    if (card.kind === 'proposal') {
      // The model asked twice for the same thing while the first card is still waiting.
      const twin = cards.find(
        (existing) => existing.kind === 'proposal' && !answered.has(existing.id) && isSameProposal(existing.proposal, card.proposal),
      );
      if (twin) return false;
    }
    cards = [card, ...cards];
    while (cards.length > MAX_VISIBLE_LIVE_CARDS) {
      // Oldest answered card first; else the oldest card.
      let drop = -1;
      for (let i = cards.length - 1; i >= 0; i -= 1) {
        if (answered.has(cards[i].id)) {
          drop = i;
          break;
        }
      }
      if (drop < 0) drop = cards.length - 1;
      removeCard(cards[drop].id);
    }
    return true;
  };

  const addProposal = (proposal: AssistantProposal) => {
    // The same screen or proposal twice is shown once, but the action is recorded for the first only.
    if (addCard({ id: proposal.id, kind: 'proposal', proposal })) {
      entries = [...entries, { proposalId: proposal.id, name: proposalActionName(proposal), status: 'proposed' }];
    }
  };

  const addScreen = (screen: OpenScreen) => {
    // A screen already on the screen is replaced (same button, maybe a newer product / crop).
    const id = screenCardId(screen);
    if (cards.some((card) => card.id === id)) removeCard(id);
    addCard({ id, kind: 'screen', screen });
  };

  // ---- the farmer acts ------------------------------------------------------

  const dismissCard = (id: string): void => {
    if (removeCard(id)) emit();
  };

  /**
   * A card ended: the farmer saved it ('done'), said no ('declined'), or it
   * failed ('failed'). Ignored for a card this session does not know (a reset
   * happened in between). An answered card goes away after a few seconds.
   */
  const recordOutcome = (proposalId: string, outcome: LiveCardOutcome): void => {
    const entry = entries.find((e) => e.proposalId === proposalId) ?? retiring.get(proposalId);
    if (!entry) return;
    entry.status = outcome;
    // A session that is closing: only its record is updated, the cards are gone.
    if (!entries.includes(entry)) return;
    if (outcome === 'failed') {
      // A failure can be tried again, so the card stays and is not first to be pushed out.
      answered.delete(proposalId);
      clearLinger(proposalId);
    } else if (cards.some((card) => card.id === proposalId)) {
      answered.add(proposalId);
      clearLinger(proposalId);
      if (lingerMs > 0) {
        const mine = generation;
        lingerTimers.set(
          proposalId,
          setTimeout(() => {
            if (mine === generation) dismissCard(proposalId);
          }, lingerMs),
        );
      }
    }
    emit();
  };

  /**
   * The farmer tapped "yes" on a card and the save is on its way (`saved` is the
   * promise of that tap). `closeSession()` waits a moment for it. Never throws.
   */
  const trackSave = (proposalId: string, saved: Promise<unknown>): void => {
    const settled = Promise.resolve(saved).then(
      () => undefined,
      () => undefined,
    );
    // A second tap on a card that is still saving ends at once; it must not hide the first save.
    const earlier = saving.get(proposalId);
    const combined = earlier ? Promise.all([earlier, settled]).then(() => undefined) : settled;
    saving.set(proposalId, combined);
    void combined.then(() => {
      if (saving.get(proposalId) === combined) saving.delete(proposalId);
    });
  };

  // ---- one call -------------------------------------------------------------

  const safe = <T,>(read: () => T, fallback: T): T => {
    try {
      return read();
    } catch {
      return fallback;
    }
  };

  const readToday = async (): Promise<AssistantToday | undefined> => {
    if (!deps.getToday) return undefined;
    try {
      const reading = await Promise.race([
        Promise.resolve(deps.getToday()),
        sleep(TODAY_READ_TIMEOUT_MS).then(() => undefined),
      ]);
      return reading ?? undefined;
    } catch {
      return undefined;
    }
  };

  const isCancelled = (call: LiveToolCall): boolean => !!call.id && cancelled.has(call.id);

  /** Turn the server's answer into a card or button, and into what the model is told. */
  const applyResult = (call: LiveToolCall, result: LiveToolResponse): { id: string; name: string; response: Record<string, unknown> } => {
    let response = result.response;
    if (result.status === 'done') {
      if (result.proposal) {
        const proposal = cleanProposal(result.proposal);
        if (proposal) addProposal(proposal);
        else response = { error: 'proposal_unavailable' };
      }
      if (result.openScreen) {
        const screen = cleanOpenScreen(result.openScreen);
        if (screen) addScreen(screen);
        else response = { error: 'screen_unavailable' };
      }
    }
    return { id: call.id, name: call.name, response };
  };

  const execute = async (
    call: LiveToolCall,
    mine: number,
    today: Promise<AssistantToday | undefined>,
  ): Promise<{ id: string; name: string; response: Record<string, unknown> } | null> => {
    if (isCancelled(call)) return null;
    if (call.name.startsWith('propose_') && settleMs > 0) await sleep(settleMs);
    if (mine !== generation || isCancelled(call)) return null;

    const request = buildLiveToolRequest({
      call,
      lang: safe(deps.getLang, 'bn'),
      farmerTexts: recentFarmerTexts(safe(deps.getFarmerTurns, [])),
      location: requestPosition(safe(() => deps.getLocation?.(), undefined)),
      today: await today,
    });
    if (!request) {
      return { id: call.id, name: call.name, response: { error: 'invalid_arguments', reason: 'arguments_too_large' } };
    }

    let result: LiveToolResponse;
    try {
      result = await deps.callTool(request, abort.signal);
    } catch {
      result = failedToolResponse();
    }
    // The session was reset, or the farmer interrupted: the answer is not wanted.
    if (mine !== generation || isCancelled(call)) return null;
    return applyResult(call, result);
  };

  const deliver = (responses: LiveFunctionResponse[], origin: LiveSessionLike | null): void => {
    if (responses.length === 0) return;
    const session = safe(deps.getSession, null);
    // A reconnect in between: the call belongs to the old connection, which no longer waits for it.
    if (!session || (origin && session !== origin)) return;
    try {
      session.sendToolResponse({ functionResponses: responses });
    } catch (error) {
      console.warn('Could not send the tool response to the live session:', error);
    }
  };

  const run = async (calls: LiveToolCall[], mine: number, origin: LiveSessionLike | null): Promise<void> => {
    const plan = planToolCalls(calls, used);
    used = plan.used;
    if (plan.run.length > 0) {
      inFlight += 1;
      emit();
    }
    for (const call of calls) pendingCalls.set(call, { failed: false });
    try {
      const today = plan.run.length > 0 ? readToday() : Promise.resolve(undefined);
      const finished = await Promise.all(
        plan.run.map((call) =>
          execute(call, mine, today).catch((error) => {
            console.warn('A live tool call failed:', error);
            return { id: call.id, name: call.name, response: { ...TOOL_UNAVAILABLE_RESPONSE } };
          }),
        ),
      );
      if (mine !== generation) return;
      const over = plan.rejected.map((call) => ({ id: call.id, name: call.name, response: { ...TOO_MANY_TOOL_CALLS_RESPONSE } }));
      // A call that a reconnect already answered as unavailable is not answered twice.
      const alreadyAnswered = new Set(calls.filter((call) => pendingCalls.get(call)?.failed).map((call) => call.id || `#${call.name}`));
      const answers = [...over, ...finished].filter(
        (answer): answer is { id: string; name: string; response: Record<string, unknown> } =>
          !!answer && !(answer.id && cancelled.has(answer.id)) && !alreadyAnswered.has(answer.id || `#${answer.name}`),
      );
      deliver(toFunctionResponses(answers), origin);
    } catch (error) {
      console.warn('Live tool calls failed:', error);
    } finally {
      for (const call of calls) pendingCalls.delete(call);
      if (mine === generation && plan.run.length > 0) {
        inFlight = Math.max(0, inFlight - 1);
        emit();
      }
    }
  };

  // ---- public ---------------------------------------------------------------

  /**
   * Look at one message from Gemini Live. Returns true when it was a tool message
   * (a call or a cancellation): it carries no audio or text, so the caller can
   * stop there. Never throws.
   */
  const handleMessage = (message: unknown): boolean => {
    try {
      if (!isToolMessage(message)) return false;
      for (const id of readCancelledIds(message)) {
        if (cancelled.size >= MAX_CANCELLED_IDS) cancelled.clear();
        cancelled.add(id);
      }
      const calls = readToolCalls(message);
      if (calls.length > 0) {
        const origin = safe(deps.getSession, null) ?? null;
        void run(calls, generation, origin).catch((error) => console.warn('Live tool calls failed:', error));
      }
      return true;
    } catch (error) {
      console.warn('Could not read a live tool message:', error);
      return false;
    }
  };

  /**
   * A reconnect is starting: answer the calls still waiting as
   * `{ error: 'tool_unavailable' }` on `session` (the connection that is being
   * dropped; the current one when not given), once. A dead socket throws; that is
   * caught. Nothing is sent on a later session, see the header. A cancelled call
   * is not answered (the server does not wait for it). Never throws.
   */
  const failPending = (session?: LiveSessionLike | null): void => {
    try {
      const target = session ?? safe(deps.getSession, null);
      const answers: { id: string; name: string; response: Record<string, unknown> }[] = [];
      for (const [call, info] of pendingCalls) {
        if (info.failed) continue;
        info.failed = true;
        if (isCancelled(call)) continue;
        answers.push({ id: call.id, name: call.name, response: { ...TOOL_UNAVAILABLE_RESPONSE } });
      }
      if (!target || answers.length === 0) return;
      try {
        target.sendToolResponse({ functionResponses: toFunctionResponses(answers) });
      } catch (error) {
        console.warn('Could not answer the waiting tool calls before the reconnect:', error);
      }
    } catch (error) {
      console.warn('Could not answer the waiting tool calls:', error);
    }
  };

  /** The session ended (or a new one starts): forget every call, card and action. */
  const reset = (): void => {
    generation += 1;
    used = 0;
    inFlight = 0;
    entries = [];
    pendingCalls.clear();
    saving.clear();
    cards = [];
    answered.clear();
    cancelled.clear();
    lingerTimers.forEach((timer) => clearTimeout(timer));
    lingerTimers.clear();
    abort.abort();
    abort = new AbortController();
    emit();
  };

  /**
   * The session ended: forget everything now (as `reset()`), and resolve with the
   * actions for the summary. When a "yes" is still being saved, wait for it, but
   * never longer than `maxWaitMs` (2 s): a card whose save has not finished by
   * then is still 'proposed'. Never rejects.
   */
  const closeSession = (maxWaitMs: number = SAVE_WAIT_MS): Promise<LiveAction[]> => {
    const closing = entries;
    const waiting = [...saving.values()];
    const read = (): LiveAction[] => closing.slice(-MAX_LIVE_ACTIONS).map(({ name, status }) => ({ name, status }));
    if (waiting.length > 0) closing.forEach((entry) => retiring.set(entry.proposalId, entry));
    reset();
    if (waiting.length === 0) return Promise.resolve(read());
    return new Promise<LiveAction[]>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        closing.forEach((entry) => {
          if (retiring.get(entry.proposalId) === entry) retiring.delete(entry.proposalId);
        });
        resolve(read());
      };
      const timer = setTimeout(finish, Math.max(0, maxWaitMs));
      void Promise.all(waiting).then(finish);
    });
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    handleMessage,
    dismissCard,
    recordOutcome,
    trackSave,
    failPending,
    reset,
    closeSession,
    subscribe,
    getSnapshot: (): LiveToolsSnapshot => snapshot,
    /** The actions right now (for a closure that outlives a render, like the live session's callbacks). */
    getActions: (): LiveAction[] => actionsList(),
  };
}

export type LiveToolsController = ReturnType<typeof createLiveToolsController>;
