import React from 'react';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { OpenScreen } from '../../constants/assistant';
import type { LiveCard, LiveCardOutcome } from '../../hooks/liveToolsController';
import { lateFailureMessage } from '../../services/assistantActions';
import { appendLiveAssistantMessage } from '../../services/liveSummary';
import { AnswerExtras } from '../assistant/AnswerExtras';
import type { ViewLang } from '../assistant/assistantView';
import { useProposalFlow, type CardEnd } from '../assistant/useProposalFlow';
import { liveCardEndEntry, liveCardsLabels, liveOutcomeOf, visibleLiveCards } from './liveCardsView';

export interface LiveActionCardsProps {
  /** The signed-in farmer. A card saves into this account. */
  uid: string | null;
  lang: ViewLang;
  /** `useLiveTools().cards`. */
  cards: readonly LiveCard[];
  /** `useLiveTools().dismissCard`. */
  onDismiss: (id: string) => void;
  /** `useLiveTools().recordOutcome`: told when a card ended (saved, "no", failed), for the session summary. */
  onCardEnd?: (proposalId: string, outcome: LiveCardOutcome) => void;
  /**
   * `useLiveTools().trackSave`: told when the farmer taps "yes" and the save starts,
   * with the promise of that tap, so a session that ends right after can wait a
   * moment for it before its summary says "saved" or "only offered".
   */
  onCardSaving?: (proposalId: string, saved: Promise<unknown>) => void;
  /**
   * The farmer tapped a button that opens a screen (including "open profit" on a
   * card with no open season). The parent ends the live session first, then navigates.
   */
  onOpenScreen: (screen: OpenScreen) => void;
  /**
   * Where the cards sit. Replaces the default (`absolute inset-x-0 top-16 z-40 px-3`):
   * give it the position classes, for example `absolute inset-x-0 bottom-28 z-40 px-3`.
   * The wrapper itself never takes a tap (`pointer-events-none`); only the cards do, so the
   * video and a stop button next to them stay usable.
   */
  className?: string;
}

const DEFAULT_PLACEMENT = 'absolute inset-x-0 top-16 z-40 px-3';

/** What a tap carries to the end of the card: whose account it saved into. */
interface TapContext {
  uid: string | null;
}

/**
 * The overlay of a live video or voice call: a yes/no card for each thing the
 * assistant offers to save, and a button for each screen it offers to open.
 *
 * It is the same card as in the Krishi Sathi conversation (ProposalCard, with
 * useProposalFlow and executeProposal), so it behaves identically: nothing is
 * saved without the tap on "হ্যাঁ, সেভ করুন", a card is answered once, and after
 * the tap a line ("✓ সেভ হয়েছে: …" / "বাদ দেওয়া হলো") is written into the
 * conversation. Each card sits on a solid background so it reads over video,
 * has a 48 px close button, and the list scrolls when it is taller than the screen.
 */
export function LiveActionCards({ uid, lang, cards, onDismiss, onCardEnd, onCardSaving, onOpenScreen, className }: LiveActionCardsProps) {
  const labels = liveCardsLabels(lang);

  const onEnd = (end: CardEnd<TapContext>) => {
    const outcome = liveOutcomeOf(end.state);
    if (outcome) onCardEnd?.(end.proposal.id, outcome);
    // A save kept on the phone was refused in the end: the card may be gone by now, so say it.
    if (end.late) toast.error(lateFailureMessage(end.proposal, lang));
    const entry = liveCardEndEntry(end, lang);
    if (entry && end.ctx.uid) void appendLiveAssistantMessage(end.ctx.uid, lang, entry);
  };
  const flow = useProposalFlow<TapContext>(uid, onEnd);

  const shown = visibleLiveCards(cards);
  if (shown.length === 0) return null;

  return (
    <div
      role="region"
      aria-label={labels.region}
      aria-live="polite"
      className={`pointer-events-none ${className ?? DEFAULT_PLACEMENT}`}
    >
      <div className="pointer-events-auto mx-auto w-full max-w-md max-h-[60dvh] overflow-y-auto overscroll-contain space-y-3">
        {shown.map((card) => (
          <div
            key={card.id}
            data-live-card={card.kind}
            className="relative rounded-2xl bg-white dark:bg-[#0a1a11] shadow-2xl ring-1 ring-black/10 dark:ring-white/15 [&_h3]:pr-12"
          >
            {card.kind === 'proposal' ? (
              <AnswerExtras
                uid={uid}
                proposals={[card.proposal]}
                openScreens={[]}
                lang={lang}
                stateOf={flow.stateOf}
                onAnswer={(proposal, yes) => {
                  const answered = flow.answer(proposal, yes, { uid });
                  if (yes) onCardSaving?.(proposal.id, answered);
                }}
                onOpenScreen={onOpenScreen}
              />
            ) : (
              <div className="flex flex-col gap-2 p-3 pr-14">
                <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">{labels.screenHeading}</p>
                <AnswerExtras
                  uid={uid}
                  proposals={[]}
                  openScreens={[card.screen]}
                  lang={lang}
                  stateOf={flow.stateOf}
                  onAnswer={() => undefined}
                  onOpenScreen={onOpenScreen}
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => onDismiss(card.id)}
              aria-label={labels.dismiss}
              className="absolute top-0 right-0 inline-flex h-12 w-12 items-center justify-center rounded-2xl text-stone-700 dark:text-stone-200 active:scale-95 transition-transform"
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default LiveActionCards;
