import React, { useRef, useState } from 'react';
import { Leaf, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Language } from '../../utils/translations';
import type { Tab } from '../../nav/tabs';
import type { ExpertRequestSeed } from '../../utils/expertTypes';
import type { FarmTask } from '../../services/farmTasks';
import { dhakaDateString } from '../../utils/farmTaskDates';
import {
  FOLLOW_UP_ANSWERS,
  expertSeedForWorse,
  offersExpert,
  offersReminder,
  recoveryInputFor,
  type FollowUpAnswerId,
} from './followUpView';

interface Props {
  lang: Language;
  uid: string;
  task: FarmTask;
  onNavigate: (tab: Tab) => void;
  /** Opens the expert request with a seed; without it the Expert Hub tab opens. */
  onRequestExpert?: (seed: ExpertRequestSeed) => void;
  /** The follow-up is finished: Home takes it off the list. */
  onResolved: (taskId: string) => void;
  /** Saving the answer failed: Home puts the follow-up back. */
  onRestore: (task: FarmTask) => void;
  /** A new 3-day reminder was saved. */
  onReminderAdded: (task: FarmTask) => void;
}

const BUTTON = 'min-h-[52px] rounded-xl text-base font-bold active:scale-[0.98] transition-transform disabled:opacity-60';
const PRIMARY = `${BUTTON} bg-emerald-700 text-white`;
const OUTLINE = `${BUTTON} border-2 border-stone-300 dark:border-emerald-900/60 text-stone-800 dark:text-stone-100`;

/**
 * "How is the crop now?" for a follow-up that is due. One tap on an answer
 * writes it to that diagnosis's recovery log and closes the follow-up. When the
 * crop is not getting better it then offers a fresh 3-day reminder (and, if it
 * is getting worse, an expert).
 */
export default function FollowUpCheck({ lang, uid, task, onNavigate, onRequestExpert, onResolved, onRestore, onReminderAdded }: Props) {
  const bn = lang === 'bn';
  const L = bn ? 'bn' : 'en';
  const [phase, setPhase] = useState<'ask' | 'saving' | 'after'>('ask');
  const [answer, setAnswer] = useState<FollowUpAnswerId | null>(null);
  const [busy, setBusy] = useState(false);
  // A retry after a failed save must not write the log (or close the task) twice.
  const logged = useRef(false);
  const closed = useRef(false);

  const answerNow = (id: FollowUpAnswerId) => {
    if (phase === 'saving') return;
    const keepOpen = offersReminder(id);
    setAnswer(id);
    setPhase('saving');

    const jobs: Promise<unknown>[] = [];
    const input = logged.current ? null : recoveryInputFor(task, id, dhakaDateString(), L);
    if (input) {
      jobs.push(
        import('../../services/recoveryLog')
          .then(({ addRecoveryLog }) => addRecoveryLog(uid, input).saved)
          .then(() => { logged.current = true; }),
      );
    }
    if (!closed.current) {
      jobs.push(
        import('../../services/farmTasks')
          .then(({ markTaskDone }) => markTaskDone(uid, task.id))
          .then(() => { closed.current = true; }),
      );
    }

    // Optimistic: "better" closes at once; the others show their next step.
    if (keepOpen) setPhase('after');
    else onResolved(task.id);

    Promise.all(jobs).catch((error) => {
      console.warn('Could not save the follow-up answer:', error);
      setPhase('ask');
      setAnswer(null);
      if (!keepOpen) onRestore(task);
      toast.error(bn ? 'উত্তরটি রাখা যায়নি। আবার চেষ্টা করুন।' : 'Could not save your answer. Please try again.');
    });
  };

  const remindAgain = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { addFollowUpTask, dhakaDateString: todayStr, addDaysToDateString } = await import('../../services/farmTasks');
      const id = await addFollowUpTask(uid, {
        title: task.title,
        inDays: 3,
        ...(task.diagnosisId ? { diagnosisId: task.diagnosisId } : {}),
        ...(task.crop ? { crop: task.crop } : {}),
      });
      onReminderAdded({
        id,
        uid,
        kind: 'follow_up',
        title: task.title,
        dueDate: addDaysToDateString(todayStr(), 3),
        status: 'open',
        createdAt: new Date().toISOString(),
        ...(task.diagnosisId ? { diagnosisId: task.diagnosisId } : {}),
        ...(task.crop ? { crop: task.crop } : {}),
      });
      toast.success(bn ? '৩ দিন পর মনে করিয়ে দেব।' : 'We will remind you in 3 days.');
      onResolved(task.id);
    } catch (error) {
      console.warn('Could not set the reminder:', error);
      toast.error(bn ? 'মনে করিয়ে দেওয়া ঠিক করা যায়নি। আবার চেষ্টা করুন।' : 'Could not set the reminder. Please try again.');
      setBusy(false);
    }
  };

  const askExpert = () => {
    const seed = expertSeedForWorse(task, L);
    onResolved(task.id);
    if (onRequestExpert) onRequestExpert(seed);
    else onNavigate('expert-hub');
  };

  return (
    <section
      aria-label={bn ? 'ফসলের খোঁজ' : 'Crop check'}
      className="rounded-3xl border-2 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4"
    >
      <h2 className="flex items-center gap-2 text-xl font-bold text-stone-900 dark:text-white">
        <Leaf className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
        <span>{bn ? 'পাতা এখন কেমন?' : 'How do the leaves look now?'}</span>
      </h2>
      <p className="mt-1 text-base text-stone-800 dark:text-stone-200 leading-snug">{task.title}</p>

      {phase !== 'after' ? (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {FOLLOW_UP_ANSWERS.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={phase === 'saving'}
                onClick={() => answerNow(a.id)}
                className={`${a.id === 'better' ? PRIMARY : OUTLINE} px-1 leading-tight flex items-center justify-center`}
              >
                {phase === 'saving' && answer === a.id ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : a.label[L]}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => onNavigate('agri-copilot')} className={`${OUTLINE} w-full`}>
            {bn ? 'ফসল দেখান' : 'Check crop'}
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <p className="text-base font-bold text-stone-900 dark:text-white" role="status">
            {bn ? 'লিখে রাখলাম। এখন কী করবেন?' : 'Noted. What next?'}
          </p>
          {answer && offersExpert(answer) && (
            <button type="button" onClick={askExpert} className={`${PRIMARY} w-full`}>
              {bn ? 'বিশেষজ্ঞকে জিজ্ঞাসা করুন' : 'Ask an expert'}
            </button>
          )}
          <button type="button" disabled={busy} onClick={remindAgain} className={`${OUTLINE} w-full flex items-center justify-center`}>
            {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : bn ? '৩ দিন পর আবার মনে করান' : 'Remind me again in 3 days'}
          </button>
          <button type="button" disabled={busy} onClick={() => onResolved(task.id)} className={`${OUTLINE} w-full`}>
            {bn ? 'ঠিক আছে' : 'OK'}
          </button>
        </div>
      )}
    </section>
  );
}
