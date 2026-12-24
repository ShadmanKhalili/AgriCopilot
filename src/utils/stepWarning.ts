import { stepKinds, verdictStopsStep } from '../../netlify/functions/_shared/step-kinds';
import type { SignalKind, TodaySignal } from './todaySignals';

/** The calendar's own mark for a step. */
export type StepType = 'fertilizer' | 'irrigation' | 'pesticide' | 'harvest' | undefined;

const KIND_OF: Record<string, SignalKind> = { fertilizer: 'fertilise', irrigation: 'irrigate', pesticide: 'spray' };

/**
 * Today's weather warning for a piece of work that is due, or null. It looks at
 * the calendar's mark and at the words, and a "do not" goes before a "wait".
 */
export const stepWarning = (type: StepType, text: string, signals: TodaySignal[]): TodaySignal | null => {
  const kinds = new Set<SignalKind>([...(type && KIND_OF[type] ? [KIND_OF[type]] : []), ...stepKinds(text)]);
  const against = signals.filter((s) => kinds.has(s.kind) && verdictStopsStep(s.kind, s.status));
  return against.find((s) => s.status === 'stop') ?? against[0] ?? null;
};
