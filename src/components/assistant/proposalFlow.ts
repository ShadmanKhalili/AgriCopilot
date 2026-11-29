import type { AssistantProposal } from '../../constants/assistant';
import type { ProposalResult } from '../../services/assistantActions';
import { IDLE_CARD, cardStateFromResult, isCardClosed, shouldRecordCardEnd, type ProposalCardState } from './assistantView';

/** A card has ended: the farmer said no, the save worked, or it failed. */
export interface CardEnd<C> {
  proposal: AssistantProposal;
  /** 'saved', 'declined' or 'failed'. */
  state: ProposalCardState;
  /** Whether this end is to be written into the conversation (a repeated failure is not). */
  record: boolean;
  /** What the caller handed over with the tap (for example which conversation it was). */
  ctx: C;
  /**
   * True when a save that was kept on the phone ("saved", queued) was refused
   * later: the card is back to a failure, and the caller should say so.
   */
  late?: boolean;
}

export interface ProposalFlowDeps<C> {
  execute: (uid: string | null, proposal: AssistantProposal) => Promise<ProposalResult>;
  /** The signed-in farmer's id right now. */
  getUid: () => string | null;
  /** Told once per end. */
  onEnd: (end: CardEnd<C>) => void;
  /** Told whenever a card changes state (the screen draws again). */
  onChange: () => void;
}

/**
 * The state of every card on a screen, and what a tap does (React-free, so it can
 * be tested; useProposalFlow wraps it).
 *
 *  - "No" saves nothing. "Yes" saves through executeProposal, which checks the
 *    proposal again and writes through the existing services (so the Firestore
 *    rules check the write).
 *  - A card is answered once. While it is saving, and after a save or a "no",
 *    another tap does nothing. After a failure that can be tried again, "yes"
 *    tries again.
 *  - `onEnd` is told once per end, so the caller can write the line into the
 *    conversation. `ctx` is passed back unchanged: the caller keeps the number
 *    of the conversation there, so a card answered after "new chat" writes nothing.
 *  - A save that is only queued on the phone (offline) is watched: if the server
 *    refuses it later, the card goes back to a failure and `onEnd` gets `late: true`.
 *  - When the signed-in farmer changes (`accountChanged`), every card state is
 *    dropped, and an answer still on its way for the earlier farmer is ignored.
 *
 * The save itself is never cancelled: the farmer tapped yes, so it is made even
 * if the screen has moved on.
 */
export function createProposalFlow<C>(deps: () => ProposalFlowDeps<C>) {
  let states: Record<string, ProposalCardState> = {};
  const failureRecorded = new Set<string>();
  /** Moves on when the farmer changes. */
  let account = 0;

  const put = (id: string, next: ProposalCardState) => {
    states = { ...states, [id]: next };
    deps().onChange();
  };

  const stateOf = (id: string): ProposalCardState => states[id] ?? IDLE_CARD;

  const answer = async (proposal: AssistantProposal, yes: boolean, ctx: C): Promise<void> => {
    const id = proposal.id;
    const current = states[id] ?? IDLE_CARD;
    if (current.status === 'saving' || isCardClosed(current)) return;

    const finish = (next: ProposalCardState) => {
      put(id, next);
      const record = shouldRecordCardEnd(next, failureRecorded.has(id));
      if (next.status === 'failed') failureRecorded.add(id);
      deps().onEnd({ proposal, state: next, record, ctx });
    };

    if (!yes) {
      finish({ status: 'declined' });
      return;
    }

    put(id, { status: 'saving' });
    const started = account;
    try {
      const result = await deps().execute(deps().getUid(), proposal);
      // Another farmer signed in meanwhile: this card is gone.
      if (started !== account) return;
      finish(cardStateFromResult(result));
      if (result.ok && result.queued && result.settled) {
        void result.settled.then((outcome) => {
          if (outcome !== 'failed' || started !== account) return;
          if (states[id]?.status !== 'saved') return;
          const failed: ProposalCardState = { status: 'failed', reason: 'error' };
          put(id, failed);
          failureRecorded.add(id);
          deps().onEnd({ proposal, state: failed, record: true, ctx, late: true });
        });
      }
    } catch (error) {
      // executeProposal does not throw; this is only a last guard so a card never stays on "saving".
      console.warn('Could not save the assistant proposal:', error);
      if (started === account) finish({ status: 'failed', reason: 'error' });
    }
  };

  const accountChanged = () => {
    account += 1;
    states = {};
    failureRecorded.clear();
    deps().onChange();
  };

  return { stateOf, answer, accountChanged };
}
