/**
 * Phase 12: the pure parts of the cards on the live screens (no React, no
 * Firebase calls): how a card's end is told to the session, and the line it
 * writes into the Krishi Sathi conversation.
 */

import type { LiveCard, LiveCardOutcome } from '../../hooks/liveToolsController';
import { lateFailureMessage, proposalToolCall, resultMessage } from '../../services/assistantActions';
import { cardOutcome, type ProposalCardState, type ViewLang } from '../assistant/assistantView';
import type { CardEnd } from '../assistant/proposalFlow';

/** The cards the overlay draws: the first three of `cards` (the hook already keeps three). */
export const visibleLiveCards = (cards: readonly LiveCard[] | null | undefined, max = 3): LiveCard[] =>
  Array.isArray(cards) ? cards.slice(0, Math.max(0, max)) : [];

/**
 * How a card ended, as the session summary knows it: 'done' (saved), 'declined'
 * ("no"), 'failed'. Null while the card is still waiting or saving.
 */
export const liveOutcomeOf = (state: ProposalCardState): LiveCardOutcome | null => {
  const outcome = cardOutcome(state);
  if (outcome === null) return null;
  return outcome === 'done' || outcome === 'declined' ? outcome : 'failed';
};

/**
 * The assistant line for a card that ended, written into the conversation
 * exactly as the assistant screen writes it (same words, same tool call
 * record), or null when the end is not to be written (a repeated failure).
 */
export const liveCardEndEntry = (
  end: Pick<CardEnd<unknown>, 'proposal' | 'state' | 'record' | 'late'>,
  lang: ViewLang,
): { text: string; toolCalls: { name: string; status: string }[] } | null => {
  if (!end.record) return null;
  const outcome = cardOutcome(end.state);
  if (!outcome) return null;
  const queued = end.state.status === 'saved' && end.state.queued === true;
  return {
    text: end.late ? lateFailureMessage(end.proposal, lang) : resultMessage(end.proposal, outcome, lang, queued),
    toolCalls: [proposalToolCall(end.proposal, outcome, queued)],
  };
};

/** Words on the overlay. */
export const liveCardsLabels = (lang: ViewLang) =>
  lang === 'bn'
    ? { region: 'লাইভ কার্ড', dismiss: 'কার্ডটি বন্ধ করুন', screenHeading: 'এই স্ক্রিনটি খুলতে পারেন' }
    : { region: 'Live cards', dismiss: 'Close this card', screenHeading: 'You can open this screen' };
