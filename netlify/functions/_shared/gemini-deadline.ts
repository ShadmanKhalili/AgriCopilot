/**
 * Google refuses a Gemini request that gives it less than 10 seconds:
 * 400 "Manually set deadline 4s is too short. Minimum allowed deadline is 10s."
 * The SDK sends its `httpOptions.timeout` to Google as that deadline.
 */
export const GEMINI_MIN_DEADLINE_MS = 10_000;

/**
 * The time limit to put in `httpOptions.timeout`. When our own limit is
 * shorter, the call's `abortSignal` is what ends it on time.
 */
export const geminiDeadlineMs = (ownLimitMs: number): number =>
  Number.isFinite(ownLimitMs) ? Math.max(GEMINI_MIN_DEADLINE_MS, Math.ceil(ownLimitMs)) : GEMINI_MIN_DEADLINE_MS;
