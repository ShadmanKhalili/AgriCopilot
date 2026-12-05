/**
 * Phase 15: after a farmer sends a request to an expert, ask the server to
 * tell that expert by phone notification (POST /api/expert-alert).
 *
 * Fire-and-forget: `alertExpertsOfRequest` never throws, never waits on the
 * farmer, and every failure (offline, no token, App Check, a refusal, a
 * timeout) is silently ignored. The request itself is already saved; the
 * expert still sees it in their inbox.
 */

import { auth, getAppCheckHeader } from '../firebase';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';

export const EXPERT_ALERT_TIMEOUT_MS = 10_000;

export async function alertExpertsOfRequest(requestId: string): Promise<void> {
  try {
    if (!requestId || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const user = auth.currentUser;
    if (!user) return;
    const idToken = await user.getIdToken();
    const response = await fetchWithTimeout('/api/expert-alert', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        ...(await getAppCheckHeader()),
      },
      body: JSON.stringify({ requestId }),
      timeoutMs: EXPERT_ALERT_TIMEOUT_MS,
      retries: 0,
    });
    // Nothing to read: let go of the body.
    await response.body?.cancel().catch(() => undefined);
  } catch {
    // A notification is a courtesy; the request is already in the expert's inbox.
  }
}
