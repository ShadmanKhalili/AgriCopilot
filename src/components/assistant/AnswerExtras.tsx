import React, { useCallback, useEffect, useState } from 'react';
import type { AssistantProposal, OpenScreen } from '../../constants/assistant';
import { describeProposal, previousSowingDate, previousSowingLine } from '../../services/assistantActions';
import { OpenScreenButton } from './OpenScreenButton';
import { ProposalCard } from './ProposalCard';
import { localiseView, type ProposalCardState, type ViewLang } from './assistantView';

interface Props {
  /** The signed-in farmer: a sowing-date card reads their season to show the date it would replace. */
  uid?: string | null;
  proposals: readonly AssistantProposal[];
  openScreens: readonly OpenScreen[];
  lang: ViewLang;
  stateOf: (id: string) => ProposalCardState;
  /** The farmer tapped "yes" (true) or "no" (false) on a card. */
  onAnswer: (proposal: AssistantProposal, yes: boolean) => void;
  onOpenScreen: (screen: OpenScreen) => void;
}

/** The profit screen, for the crop a card is about. */
const profitFor = (proposal: AssistantProposal): OpenScreen => {
  const crop = 'crop' in proposal && typeof proposal.crop === 'string' && proposal.crop ? proposal.crop : undefined;
  return crop ? { screen: 'profit', crop } : { screen: 'profit' };
};

type Previous = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; date: string | null };

/**
 * For a set_sowing_date card still waiting for a tap: the sowing date the season
 * has now, so the farmer sees it before replacing it. "Yes" waits for this.
 */
function usePreviousSowing(uid: string | null | undefined, proposal: AssistantProposal, waiting: boolean) {
  const needed = waiting && proposal.kind === 'set_sowing_date' && !!proposal.seasonId;
  const [previous, setPrevious] = useState<Previous>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!needed) return;
    let cancelled = false;
    setPrevious({ status: 'loading' });
    previousSowingDate(uid, proposal).then(
      (date) => {
        if (!cancelled) setPrevious({ status: 'ready', date });
      },
      (error) => {
        console.warn('Could not read the season for the sowing date card:', error);
        if (!cancelled) setPrevious({ status: 'failed' });
      },
    );
    return () => {
      cancelled = true;
    };
    // The card is the same while its id is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needed, uid, proposal.id, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { needed, previous, retry };
}

interface CardProps extends Pick<Props, 'uid' | 'lang' | 'stateOf' | 'onAnswer' | 'onOpenScreen'> {
  proposal: AssistantProposal;
}

/** One card; a sowing-date card also shows the date it would replace. */
function CardWithContext({ uid, proposal, lang, stateOf, onAnswer, onOpenScreen }: CardProps) {
  const state = stateOf(proposal.id);
  const waiting = state.status === 'idle' || state.status === 'failed';
  const { needed, previous, retry } = usePreviousSowing(uid, proposal, waiting);
  const view = localiseView(describeProposal(proposal, lang), lang);
  if (needed && previous.status === 'ready' && previous.date) {
    view.lines.push(localiseView({ title: '', lines: [previousSowingLine(previous.date, lang)] }, lang).lines[0]);
  }
  const hold = needed && previous.status !== 'ready' ? { kind: previous.status, onRetry: retry } : undefined;
  return (
    <ProposalCard
      proposal={proposal}
      view={view}
      lang={lang}
      state={state}
      hold={hold}
      onYes={() => onAnswer(proposal, true)}
      onNo={() => onAnswer(proposal, false)}
      onOpenProfit={() => onOpenScreen(profitFor(proposal))}
    />
  );
}

/**
 * What sits under an assistant answer: a yes/no card for each thing it offers
 * to save, then a button for each screen it offers to open. Both the assistant
 * screen and the crop doctor's follow-up chat show it.
 */
export function AnswerExtras({ uid, proposals, openScreens, lang, stateOf, onAnswer, onOpenScreen }: Props) {
  if (proposals.length === 0 && openScreens.length === 0) return null;
  return (
    <div className="w-full space-y-3">
      {proposals.length > 0 && (
        <div className="space-y-3">
          {proposals.map((proposal) => (
            <CardWithContext
              key={proposal.id}
              uid={uid}
              proposal={proposal}
              lang={lang}
              stateOf={stateOf}
              onAnswer={onAnswer}
              onOpenScreen={onOpenScreen}
            />
          ))}
        </div>
      )}
      {openScreens.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {openScreens.map((screen) => (
            <OpenScreenButton key={screen.screen} screen={screen} lang={lang} onOpen={onOpenScreen} />
          ))}
        </div>
      )}
    </div>
  );
}
