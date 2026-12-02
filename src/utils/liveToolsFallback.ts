/**
 * Phase 12: one silent retry without tools when a live session cannot start.
 *
 * The server locks the tool list into the Live token, and Gemini can accept
 * such a token when it is minted but refuse the lock when the WebSocket is
 * opened (the socket closes or errors before the model says anything). A farmer
 * must not lose the whole live feature because of that, so the FIRST connect of
 * a session gets one more try with a new token that asks for `tools: false`
 * (docs/PHASE12_LIVE_TOOLS_SPEC.md, "Tool-lock safety"). The session then works
 * as it did before Phase 12; the cards just never appear.
 *
 * What counts as "the first connect was refused":
 *  - the socket OPENED (`onopen` ran, see `markOpened`), and then
 *  - it errored or closed before the server had sent ANY message (the first
 *    one, `setupComplete`, follows the setup right away). That is how Gemini
 *    refuses a setup it does not like.
 * It is NOT a refusal when `connect()` throws or the network fails before the
 * socket opened (offline, DNS, a blocked WebSocket): another token would fail
 * the same way and only spend the retry. Once any server message has arrived the
 * configuration was accepted, and a later drop is the reconnector's business
 * (utils/liveSession.ts), not this one.
 *
 * The retry's token request is flagged `retry: true` (the server mints it
 * without charging a live session, and allows 2 a day), see services/ai.ts.
 *
 * The component keeps the camera, microphone and timers it already started
 * (the same way a resume does); this file only decides when to retry and opens
 * the second connection with the same timeouts a resume has. The SDK's
 * `connect()` never rejects when the socket closes before it opens, so the
 * retry's own `onclose` / `onerror` are fed back through `handleDrop`, which
 * fails the try.
 */

import { RESUME_CONNECT_TIMEOUT_MS, RESUME_TOKEN_TIMEOUT_MS } from './liveSession';

export interface ToolsFallbackDeps<C, S> {
  /** The first connection's token carries tools (false: the server minted none, so there is nothing to take away). */
  toolsOn: boolean;
  /** False once the farmer stopped the session or the component moved on. */
  isCurrent: () => boolean;
  /** Drop the failed socket so its late callbacks are ignored. Safe to call twice. */
  closeOld: () => void;
  /** A new token that asks for `tools: false` (also remember the setting: resumes must ask for the same). */
  getFreshClient: () => Promise<C>;
  /** Open the connection with `client` (new callbacks, new connection number). */
  connect: (client: C) => Promise<S>;
  /** The retry is open: use it for audio and video from now on. */
  onConnected: (session: S) => void;
  /** The retry failed too: tell the farmer and stop cleanly. */
  onFailed: (error: unknown) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export interface ToolsFallback {
  /** The socket of a connection opened (`onopen`). Only a drop after this can be a refusal of the setup. */
  markOpened: () => void;
  /** Any message from the server arrived: the configuration was accepted, no retry any more. */
  markServerMessage: () => void;
  /**
   * The tool setting of the current token, when it changes (the model fallback
   * mints another token). A new token starts a new connection attempt, so the
   * "socket opened" mark of the earlier one is cleared.
   */
  setToolsOn: (on: boolean) => void;
  /**
   * The connection closed or errored. True when this module has taken over (a
   * retry started, or the retry's own failure was recorded): the caller does
   * nothing more. False: handle it as before (a drop before the socket opened
   * is never retried here, and neither is `connect()` throwing).
   */
  handleDrop: () => boolean;
  /** For tests and logs. */
  getState: () => { toolsOn: boolean; retried: boolean; opened: boolean; serverSpoke: boolean; inFlight: boolean };
}

/**
 * The pure part: may a failure now be answered with a retry without tools?
 * Only when the socket opened and the server then said nothing (a refusal).
 */
export const canRetryWithoutTools = (state: {
  toolsOn: boolean;
  retried: boolean;
  opened: boolean;
  serverSpoke: boolean;
}): boolean => state.toolsOn && !state.retried && state.opened && !state.serverSpoke;

export const createToolsFallback = <C, S>(deps: ToolsFallbackDeps<C, S>): ToolsFallback => {
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  const state = { toolsOn: deps.toolsOn, retried: false, opened: false, serverSpoke: false, inFlight: false };
  /** Fails the retry that is waiting for its socket to open. */
  let failPending: ((err: Error) => void) | null = null;

  const timeoutAfter = (ms: number, message: string) => {
    let id: unknown = null;
    const promise = new Promise<never>((_, reject) => {
      id = setTimer(() => reject(new Error(message)), ms);
    });
    promise.catch(() => {});
    return { promise, cancel: () => clearTimer(id) };
  };

  const closeLate = (session: unknown) => {
    try {
      (session as { close?: () => void } | null)?.close?.();
    } catch {
      // Already closed.
    }
  };

  const run = async () => {
    let settled = false;
    const early = new Promise<never>((_, reject) => {
      failPending = (err) => reject(err);
    });
    early.catch(() => {});
    const tokenTimeout = timeoutAfter(RESUME_TOKEN_TIMEOUT_MS, 'tools-off token timeout');
    let connectTimeout: ReturnType<typeof timeoutAfter> | null = null;
    try {
      // The failed socket must stop first, so its late callbacks cannot start a second retry.
      deps.closeOld();
      let client: C;
      try {
        client = await Promise.race([deps.getFreshClient(), tokenTimeout.promise, early]);
      } finally {
        tokenTimeout.cancel();
      }
      if (!deps.isCurrent()) return;
      connectTimeout = timeoutAfter(RESUME_CONNECT_TIMEOUT_MS, 'tools-off connect timeout');
      const connecting = deps.connect(client);
      // A try that was abandoned (timeout, early close) may still open later: close it.
      connecting.then(
        (late) => {
          if (settled) closeLate(late);
        },
        () => {},
      );
      const session = await Promise.race([connecting, connectTimeout.promise, early]);
      connectTimeout.cancel();
      settled = true;
      failPending = null;
      state.inFlight = false;
      if (!deps.isCurrent()) {
        closeLate(session);
        return;
      }
      deps.onConnected(session);
    } catch (error) {
      settled = true;
      failPending = null;
      state.inFlight = false;
      connectTimeout?.cancel();
      if (!deps.isCurrent()) return;
      deps.onFailed(error);
    }
  };

  return {
    markOpened: () => {
      state.opened = true;
    },
    markServerMessage: () => {
      state.serverSpoke = true;
    },
    setToolsOn: (on) => {
      state.toolsOn = on;
      // A new token is a new connection attempt: the earlier socket's "opened" no longer counts.
      state.opened = false;
    },
    handleDrop: () => {
      // The retry's own socket dropped before it opened: fail that try.
      if (state.inFlight) {
        failPending?.(new Error('tools-off connection dropped before open'));
        return true;
      }
      if (!canRetryWithoutTools(state) || !deps.isCurrent()) return false;
      state.retried = true;
      state.toolsOn = false;
      state.inFlight = true;
      void run();
      return true;
    },
    getState: () => ({ ...state }),
  };
};
