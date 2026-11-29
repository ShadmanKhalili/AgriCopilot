import React, { useId } from 'react';
import { AlertTriangle, Calculator, Check, Loader2, RotateCcw, X } from 'lucide-react';
import type { AssistantProposal } from '../../constants/assistant';
import ListenButton from '../ui/ListenButton';
import {
  canRetryProposal,
  cardListenText,
  isCardClosed,
  needsDismiss,
  needsSeason,
  proposalFailureText,
  proposalLabels,
  type ProposalCardState,
  type ViewLang,
} from './assistantView';

export interface ProposalCardProps {
  proposal: AssistantProposal;
  /** What will be saved, already written for the farmer (see describeProposal). */
  view: { title: string; lines: readonly string[] };
  lang: ViewLang;
  state: ProposalCardState;
  /** "Yes, save it" (also "try again" after a failure that can be tried again). */
  onYes: () => void;
  onNo: () => void;
  /** Opens the profit screen. Shown on a card that has no open season to save into. */
  onOpenProfit?: () => void;
  /**
   * Something the farmer must see first is not on the card yet (the earlier
   * sowing date that "yes" would replace). While it is, "yes" is off; when it
   * could not be read, `onRetry` tries to read it again.
   */
  hold?: { kind: 'loading' | 'failed'; onRetry?: () => void };
}

const bigButton =
  'inline-flex items-center justify-center gap-2 min-h-[56px] px-3 rounded-2xl text-base font-bold leading-snug active:scale-[0.98] transition-transform disabled:opacity-60 disabled:active:scale-100';
const yesClass = `${bigButton} bg-emerald-700 text-white`;
const noClass = `${bigButton} border-2 border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#07140d] text-stone-800 dark:text-stone-100`;

/**
 * One thing the assistant offers to save, with a big "yes" and a "no".
 * Nothing is saved until the farmer taps "yes". A card is answered once: after a
 * save or a "no" the buttons are gone and only the result is shown. A failed
 * save says why, and offers "try again" when trying again can help.
 */
export function ProposalCard({ proposal, view, lang, state, onYes, onNo, onOpenProfit, hold }: ProposalCardProps) {
  const labels = proposalLabels(lang);
  const titleId = useId();
  const failedReason = state.status === 'failed' ? state.reason : null;
  // No season to save into: either the server found none, or the one it named is gone.
  const noSeason = needsSeason(proposal) || failedReason === 'no_season';
  const saving = state.status === 'saving';
  const closed = isCardClosed(state);
  const held = hold !== undefined;

  const tone =
    state.status === 'saved'
      ? 'border-emerald-500 dark:border-emerald-600'
      : failedReason || noSeason
        ? 'border-amber-400 dark:border-amber-700'
        : 'border-emerald-300 dark:border-emerald-800';

  return (
    <section
      role="group"
      aria-labelledby={titleId}
      data-state={state.status}
      className={`w-full rounded-2xl border-2 ${tone} bg-emerald-50/70 dark:bg-emerald-950/40 p-4 space-y-3`}
    >
      <div className="space-y-1">
        {/* The question is only asked while the card can still be answered. */}
        {!closed && <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">{labels.ask}</p>}
        <h3 id={titleId} className="text-lg font-bold leading-snug text-stone-900 dark:text-white break-words">
          {view.title}
        </h3>
        {view.lines.length > 0 && (
          <ul className="space-y-0.5">
            {view.lines.map((line, index) => (
              <li key={`${index}-${line}`} className="text-base leading-snug text-stone-800 dark:text-stone-200 break-words">
                {line}
              </li>
            ))}
          </ul>
        )}
      </div>

      {state.status === 'saved' && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 px-3 py-2 text-base font-bold text-emerald-900 dark:text-emerald-200">
          <Check className="w-5 h-5 shrink-0" aria-hidden="true" />
          {/* A save the server has not confirmed is kept on the phone: it is not called saved. */}
          <span>{state.queued ? labels.queued : labels.saved}</span>
        </p>
      )}

      {state.status === 'declined' && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-stone-100 dark:bg-stone-800/60 px-3 py-2 text-base font-bold text-stone-800 dark:text-stone-200">
          <X className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{labels.declined}</span>
        </p>
      )}

      {!closed && failedReason && failedReason !== 'no_season' && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 px-3 py-2 text-base font-bold leading-snug text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{proposalFailureText(failedReason, lang)}</span>
        </p>
      )}

      {!closed && noSeason && (
        <div role="alert" className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 px-3 py-2 space-y-1">
          <p className="flex items-start gap-2 text-base font-bold leading-snug text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{proposalFailureText('no_season', lang)}</span>
          </p>
          <p className="text-base leading-snug text-stone-800 dark:text-stone-200">{labels.noSeasonHint}</p>
        </div>
      )}

      {!closed && hold?.kind === 'loading' && (
        <p role="status" className="flex items-center gap-2 text-base font-bold text-stone-800 dark:text-stone-200">
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
          <span>{labels.checkingPrevious}</span>
        </p>
      )}

      {!closed && hold?.kind === 'failed' && (
        <div role="alert" className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 px-3 py-2 space-y-2">
          <p className="flex items-start gap-2 text-base font-bold leading-snug text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{labels.previousFailed}</span>
          </p>
          {hold.onRetry && (
            <button type="button" onClick={hold.onRetry} className={`${noClass} w-full`}>
              <RotateCcw className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{labels.retry}</span>
            </button>
          )}
        </div>
      )}

      {saving && (
        <p role="status" className="flex items-center gap-2 text-base font-bold text-stone-800 dark:text-stone-200">
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
          <span>{labels.saving}</span>
        </p>
      )}

      {/* Waiting for a tap, or saving: the two buttons. */}
      {(state.status === 'idle' || saving) && !noSeason && (
        <div className="grid grid-cols-5 gap-2">
          <button
            type="button"
            onClick={onYes}
            disabled={saving || held}
            aria-label={`${labels.yes}: ${view.title}`}
            className={`${yesClass} col-span-3`}
          >
            <Check className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{labels.yes}</span>
          </button>
          <button
            type="button"
            onClick={onNo}
            disabled={saving}
            aria-label={`${labels.no}: ${view.title}`}
            className={`${noClass} col-span-2`}
          >
            {labels.no}
          </button>
        </div>
      )}

      {/* A failure that trying again can fix. */}
      {failedReason && !closed && canRetryProposal(failedReason) && (
        <div className="grid grid-cols-5 gap-2">
          <button type="button" onClick={onYes} className={`${yesClass} col-span-3`}>
            <RotateCcw className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{labels.retry}</span>
          </button>
          <button type="button" onClick={onNo} className={`${noClass} col-span-2`}>
            {labels.no}
          </button>
        </div>
      )}

      {/* A failure that trying again cannot fix: the farmer can still close the card. */}
      {failedReason && !closed && needsDismiss(failedReason) && (
        <button type="button" onClick={onNo} className={`${noClass} w-full`}>
          <X className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{labels.dismiss}</span>
        </button>
      )}

      {/* No season to save into: go and start one, or leave it. */}
      {!closed && noSeason && !saving && (
        <div className="flex flex-wrap gap-2">
          {onOpenProfit && (
            <button type="button" onClick={onOpenProfit} className={`${yesClass} flex-1 min-w-[10rem]`}>
              <Calculator className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{labels.openProfit}</span>
            </button>
          )}
          <button type="button" onClick={onNo} className={`${noClass} flex-1 min-w-[7rem]`}>
            {labels.leave}
          </button>
        </div>
      )}

      <ListenButton text={cardListenText(view, lang)} lang={lang} />
    </section>
  );
}
