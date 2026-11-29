import { useCallback, useEffect, useRef, useState } from 'react';
import { executeProposal } from '../../services/assistantActions';
import { createProposalFlow, type CardEnd } from './proposalFlow';

export type { CardEnd } from './proposalFlow';

/**
 * The state of every card on the screen, and what a tap does (see
 * createProposalFlow for the rules). `onEnd` is called once per end with the
 * `ctx` the caller handed over with the tap.
 */
export function useProposalFlow<C>(uid: string | null, onEnd: (end: CardEnd<C>) => void) {
  const [, redraw] = useState(0);
  const latest = useRef({ uid, onEnd });
  latest.current = { uid, onEnd };
  const onChange = useCallback(() => redraw((n) => n + 1), []);

  const flowRef = useRef<ReturnType<typeof createProposalFlow<C>> | null>(null);
  if (!flowRef.current) {
    flowRef.current = createProposalFlow<C>(() => ({
      execute: executeProposal,
      getUid: () => latest.current.uid,
      onEnd: (end) => latest.current.onEnd(end),
      onChange,
    }));
  }
  const flow = flowRef.current;

  const lastUid = useRef(uid);
  useEffect(() => {
    if (lastUid.current === uid) return;
    lastUid.current = uid;
    flow.accountChanged();
  }, [uid, flow]);

  return { stateOf: flow.stateOf, answer: flow.answer };
}
