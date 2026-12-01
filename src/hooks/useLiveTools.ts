import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { AssistantLang, AssistantToday } from '../constants/assistant';
import { callLiveTool } from '../services/liveTools';
import type { LiveTurn } from '../utils/liveToolCalls';
import {
  createLiveToolsController,
  type LiveAction,
  type LiveCard,
  type LiveCardOutcome,
  type LiveSessionLike,
} from './liveToolsController';

export type { LiveAction, LiveActionStatus, LiveCard, LiveCardOutcome } from './liveToolsController';

export interface UseLiveToolsOptions {
  lang: AssistantLang;
  /** The signed-in farmer. When it changes (sign-out, another account) everything is reset. */
  uid: string | null | undefined;
  /** The Live session that is connected right now, or null (for example while reconnecting). Read at the moment it is needed. */
  getSession: () => LiveSessionLike | null | undefined;
  /** The transcript so far (both sides; the farmer's turns have role 'user'). Read when a tool call is sent. */
  getFarmerTurns: () => readonly LiveTurn[];
  /** The farmer's position: {lat, lon} or {latitude, longitude}. Optional. */
  location?: unknown;
  /** The weather reading Home shows, in the assistant's `today` shape (see todayForRequest). Optional; may be async. */
  getToday?: () => AssistantToday | undefined | null | Promise<AssistantToday | undefined | null>;
}

export interface UseLiveTools {
  /**
   * Call this first in the Live `onmessage`. True when the message was about tools
   * (a call or a cancellation): it carries no audio, so stop there. Never throws.
   * The function never changes, so it is safe inside a callback made once per connection.
   */
  handleMessage: (message: unknown) => boolean;
  /** The cards and buttons to show, newest first, at most 3. Pass to LiveActionCards. */
  cards: LiveCard[];
  dismissCard: (id: string) => void;
  /** How the cards ended, for the session summary. A copy; see `getActions` for a closure. */
  actions: LiveAction[];
  /** The same as `actions`, read at call time. Use this for a closure that outlives a render, not for the stop handler (see `closeSession`). */
  getActions: () => LiveAction[];
  /** A tool call is waiting for its answer: show the "analyzing" state. */
  busy: boolean;
  /** Pass to LiveActionCards `onCardEnd`: tells which way a card ended. */
  recordOutcome: (proposalId: string, outcome: LiveCardOutcome) => void;
  /** Pass to LiveActionCards `onCardSaving`: a "yes" is being saved (`closeSession` waits a moment for it). */
  trackSave: (proposalId: string, saved: Promise<unknown>) => void;
  /**
   * A reconnect is starting on `session` (the old connection): answer the calls
   * still waiting as `{ error: 'tool_unavailable' }` there. Call it from the
   * function that drops the old socket, before it closes it. Never throws.
   */
  failPending: (session?: LiveSessionLike | null) => void;
  /**
   * The session ended: forget calls, cards and actions at once (as `reset`) and
   * resolve with the actions for the summary. A "yes" whose save is still in flight
   * is waited for, at most 2 s, so the summary does not call it "only offered".
   * Never rejects. Use this in every stop path instead of `getActions()` + `reset()`.
   */
  closeSession: (maxWaitMs?: number) => Promise<LiveAction[]>;
  /** Forget calls, cards and actions (a new session starts, or the screen closes), without a summary. */
  reset: () => void;
}

/**
 * Tools in a live video or voice session (docs/PHASE12_LIVE_TOOLS_SPEC.md). All
 * the rules are in liveToolsController.ts; this hook gives it the screen's
 * current values and re-draws when its cards change.
 *
 * Every function it returns keeps the same identity for the life of the
 * component, and reads the latest `lang`, `getSession` ... when it runs.
 */
export function useLiveTools(options: UseLiveToolsOptions): UseLiveTools {
  const latest = useRef(options);
  latest.current = options;

  const controllerRef = useRef<ReturnType<typeof createLiveToolsController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createLiveToolsController({
      getSession: () => latest.current.getSession(),
      getLang: () => latest.current.lang,
      getFarmerTurns: () => latest.current.getFarmerTurns(),
      getLocation: () => latest.current.location,
      getToday: () => latest.current.getToday?.(),
      callTool: callLiveTool,
    });
  }
  const controller = controllerRef.current;

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  // Another farmer signed in (or out): nothing from the earlier one may stay.
  const lastUid = useRef(options.uid);
  useEffect(() => {
    if (lastUid.current === options.uid) return;
    lastUid.current = options.uid;
    controller.reset();
  }, [options.uid, controller]);

  // The screen closed: stop requests still on their way, and drop timers.
  useEffect(() => () => controller.reset(), [controller]);

  return useMemo(
    () => ({
      handleMessage: controller.handleMessage,
      cards: snapshot.cards,
      dismissCard: controller.dismissCard,
      actions: snapshot.actions,
      getActions: controller.getActions,
      busy: snapshot.busy,
      recordOutcome: controller.recordOutcome,
      trackSave: controller.trackSave,
      failPending: controller.failPending,
      closeSession: controller.closeSession,
      reset: controller.reset,
    }),
    [controller, snapshot],
  );
}
