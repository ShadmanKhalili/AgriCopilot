/**
 * Phase 12: run one tool of a live session (POST /api/live-tool).
 *
 * Gemini Live asks for a tool with a `toolCall` message; the app forwards the
 * call here, the server runs it for the signed-in farmer through the same
 * executors as the assistant, and the result goes back to Gemini. See
 * docs/PHASE12_LIVE_TOOLS_SPEC.md.
 *
 * Auth follows askAssistant (services/assistant.ts): a Firebase ID token (a
 * guest session is created when needed) plus the App Check header when it is
 * configured. A live call must never wait in a queue behind a text question,
 * so there is no slot limiter here, and the call has a short deadline (8 s):
 * the farmer is talking to the model, which is waiting for the answer.
 *
 * `callLiveTool` never throws. Every failure is a `failed` result with
 * `{ error: 'tool_unavailable' }`, which the model can say in its own words;
 * a tool that fails never ends or blocks the live session.
 */

import { ensureAiSession, getAppCheckHeader } from '../firebase';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import {
  LIVE_TOOL_BODY_MAX_BYTES,
  failedToolResponse,
  parseLiveToolResponse,
  type LiveToolRequest,
  type LiveToolResponse,
} from '../utils/liveToolCalls';

export type { LiveToolRequest, LiveToolResponse };

/** The whole call, token included. The server itself stops a tool at 6 s. */
export const LIVE_TOOL_TIMEOUT_MS = 8000;

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Rejects when `signal` aborts, so a step that cannot be cancelled (the token) still ends on time. */
const untilAborted = <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });

/**
 * Ask the server to run one tool. Resolves with the server's answer, or with a
 * failed result when anything goes wrong (offline, no token, timeout, an error
 * status, an answer that is not shaped like one, or a cancelled `signal`).
 */
export async function callLiveTool(req: LiveToolRequest, signal?: AbortSignal): Promise<LiveToolResponse> {
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return failedToolResponse();
    signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const deadline = setTimeout(() => controller.abort(), LIVE_TOOL_TIMEOUT_MS);

  try {
    if (isOffline()) return failedToolResponse();

    const body = JSON.stringify(req);
    if (new TextEncoder().encode(body).length > LIVE_TOOL_BODY_MAX_BYTES + 400) return failedToolResponse();

    const idToken = await untilAborted(ensureAiSession(), controller.signal);
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      // {} unless App Check is configured; never throws or waits more than a few seconds.
      ...(await untilAborted(getAppCheckHeader(), controller.signal)),
    };

    const response = await fetchWithTimeout('/api/live-tool', {
      method: 'POST',
      headers,
      body,
      timeoutMs: LIVE_TOOL_TIMEOUT_MS,
      retries: 0,
      signal: controller.signal,
    });
    if (!response.ok) return failedToolResponse();

    const data = await readJsonWithTimeout<unknown>(response, LIVE_TOOL_TIMEOUT_MS);
    return parseLiveToolResponse(data);
  } catch {
    // Offline, aborted, timed out, refused, or not JSON: all the same to the model.
    return failedToolResponse();
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}
