/**
 * Phase 12: the transcript of a live voice call, kept in the order it was
 * said (src/components/LiveExpertCall.tsx has no transcript of its own; the
 * live tools and the session summary read this one).
 *
 * Gemini Live sends the transcription in small pieces. A piece of the same
 * speaker is added to that speaker's turn as it came (the pieces carry their
 * own spaces, so joining them as they are keeps the words right); a piece of
 * the other speaker starts a new turn. `role: 'user'` is the farmer, `'model'`
 * the assistant.
 */

export interface LiveCallTurn {
  role: 'user' | 'model';
  text: string;
}

/** Turns kept. Past this the oldest after the opening ones go (the summary reads the first 8 and the last 32). */
export const MAX_CALL_TURNS = 200;
const KEPT_OPENING_TURNS = 8;
/** One turn is cut to its last characters past this (a long monologue). */
export const MAX_CALL_TURN_CHARS = 6000;

/** Add one piece of transcription to `turns` (changed in place). Pieces with nothing in them start nothing. */
export const appendTranscriptChunk = (turns: LiveCallTurn[], role: LiveCallTurn['role'], chunk: unknown): void => {
  if (typeof chunk !== 'string' || chunk.length === 0) return;
  const last = turns[turns.length - 1];
  if (last && last.role === role) {
    last.text += chunk;
    if (last.text.length > MAX_CALL_TURN_CHARS) last.text = last.text.slice(-MAX_CALL_TURN_CHARS);
    return;
  }
  // A new turn needs a word in it; a lone space between speakers is not one.
  if (chunk.trim().length === 0) return;
  turns.push({ role, text: chunk.replace(/^\s+/, '') });
  if (turns.length > MAX_CALL_TURNS) turns.splice(KEPT_OPENING_TURNS, 1);
};
