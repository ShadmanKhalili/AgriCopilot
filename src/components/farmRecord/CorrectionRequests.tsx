import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, X, Send, LogIn } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Language } from '../../utils/translations';
import { toBn } from '../../utils/banglaNum';
import MicButton from '../ui/MicButton';
import Chip, { FIELD_CLASS, LABEL_CLASS } from './Chip';
import { cropDisplay, dayText } from '../../utils/farmRecordView';
import type { FarmRecord } from '../../services/farmRecord';
import { createCorrection, listMyCorrections, type Correction } from '../../services/recordCorrections';
import {
  CORRECTION_TOPICS,
  ERROR_TEXT,
  MESSAGE_MAX,
  OPEN_CORRECTION_LIMIT,
  STATUS_LABELS,
  TOPIC_LABELS,
  countOpen,
  dhakaDay,
  validateCorrectionInput,
  type CorrectionTopic,
} from '../../utils/recordCorrections';

interface Props {
  lang: Language;
  /** The signed-in, non-guest farmer's uid; null for guests and signed-out phones. */
  uid: string | null;
  record: FarmRecord;
  onClose: () => void;
  onSignIn?: () => void;
}

const SAVE_WAIT_MS = 12000;

/**
 * Phase 15: the farmer asks the office to correct something in their farm
 * record, and sees what happened to earlier requests. Loaded only when opened.
 */
export default function CorrectionRequests({ lang, uid, record, onClose, onSignIn }: Props) {
  const bn = lang === 'bn';
  const num = (n: number | string) => (bn ? toBn(n) : String(n));
  const [items, setItems] = useState<Correction[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [topic, setTopic] = useState<CorrectionTopic | null>(null);
  const [refId, setRefId] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    listMyCorrections(uid)
      .then((rows) => alive && setItems(rows))
      .catch(() => {
        if (!alive) return;
        setItems([]);
        setLoadFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [uid]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The records the farmer can point at for the chosen topic.
  const refOptions = useMemo(() => {
    if (topic === 'plot') return record.plots.map((p) => ({ id: p.id, label: p.name }));
    if (topic === 'season' || topic === 'sale' || topic === 'expense') {
      return record.seasons.map(({ season }) => {
        const crop = cropDisplay(season.crop, lang);
        const day = dayText(season.sowingDate || dhakaDay(season.createdAt), lang, '');
        return { id: season.id, label: `${crop.emoji} ${crop.name}${day ? ` · ${day}` : ''}` };
      });
    }
    return [];
  }, [topic, record, lang]);

  const refLabel = (c: Correction): string => {
    if (!c.refId) return '';
    if (c.topic === 'plot') return record.plots.find((p) => p.id === c.refId)?.name ?? '';
    const s = record.seasons.find(({ season }) => season.id === c.refId)?.season;
    return s ? cropDisplay(s.crop, lang).name : '';
  };

  const openCount = items ? countOpen(items) : 0;
  const atLimit = openCount >= OPEN_CORRECTION_LIMIT;

  const pickTopic = (t: CorrectionTopic) => {
    setTopic(t);
    setRefId('');
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || sending) return;
    const checked = validateCorrectionInput({ topic: topic ?? '', refId, message }, openCount);
    if (checked.ok === false) {
      setError(ERROR_TEXT[checked.error][bn ? 'bn' : 'en']);
      return;
    }
    setError(null);
    setSending(true);
    let created: ReturnType<typeof createCorrection>;
    try {
      created = createCorrection(uid, checked.value, openCount);
    } catch {
      setSending(false);
      setError(bn ? 'আবেদনটি তৈরি করা যায়নি।' : 'The request could not be made.');
      return;
    }
    setItems((prev) => [created.item, ...(prev ?? [])]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<'slow'>((resolve) => {
      timer = setTimeout(() => resolve('slow'), SAVE_WAIT_MS);
    });
    try {
      const outcome = await Promise.race([created.saved.then(() => 'ok' as const), waited]);
      if (outcome === 'slow') {
        toast(bn ? 'নেট দুর্বল। সংযোগ পেলে আবেদন পাঠানো হবে।' : 'Weak connection. The request will be sent when you are online.');
      } else {
        toast.success(bn ? 'আবেদন পাঠানো হয়েছে।' : 'Request sent.');
      }
      setTopic(null);
      setRefId('');
      setMessage('');
    } catch {
      setItems((prev) => (prev ?? []).filter((c) => c.id !== created.item.id));
      setError(bn ? 'আবেদন পাঠানো যায়নি। একটু পরে আবার চেষ্টা করুন।' : 'The request could not be sent. Please try again shortly.');
    } finally {
      if (timer) clearTimeout(timer);
      setSending(false);
    }
  };

  const statusClass = (s: Correction['status']) =>
    s === 'open'
      ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
      : s === 'resolved'
        ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
        : 'bg-stone-200 text-stone-800 dark:bg-stone-700 dark:text-stone-100';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="correction-title"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 id="correction-title" className="font-bold text-lg text-slate-900 dark:text-white">
              {bn ? 'তথ্য সংশোধনের আবেদন' : 'Ask for a correction'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-base text-slate-700 dark:text-slate-300">
          {bn
            ? 'নিজের নাম, জমি বা এলাকা ভুল হলে "তথ্য সম্পাদনা" দিয়ে নিজেই ঠিক করুন। রেকর্ডের অন্য কোনো ভুল এখানে জানান; অফিস দেখে ঠিক করবে।'
            : 'If your own name, land or area is wrong, fix it yourself with "Edit Details". Tell us about any other mistake in your record here; the office will check and correct it.'}
        </p>

        {!uid ? (
          <div className="rounded-2xl border-2 border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-4 space-y-3">
            <p className="text-base font-bold text-amber-900 dark:text-amber-100">
              {bn ? 'আবেদন করতে প্রবেশ করুন' : 'Sign in to send a request'}
            </p>
            <p className="text-sm text-amber-900/80 dark:text-amber-100/80">
              {bn ? 'জরুরি হলে কৃষি কল সেন্টার: ১৬১২৩।' : 'If it is urgent, Krishi call centre: 16123.'}
            </p>
            {onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[48px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-2"
              >
                <LogIn className="w-5 h-5" aria-hidden="true" />
                {bn ? 'প্রবেশ করুন' : 'Sign in'}
              </button>
            )}
          </div>
        ) : (
          <>
            {atLimit ? (
              <p className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 text-base text-amber-900 dark:text-amber-100">
                {ERROR_TEXT.too_many_open[bn ? 'bn' : 'en']}
              </p>
            ) : (
              <form onSubmit={submit} className="space-y-4" noValidate>
                <fieldset>
                  <legend className={LABEL_CLASS}>{bn ? 'কোন বিষয়ে?' : 'What is it about?'}</legend>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {CORRECTION_TOPICS.map((t) => (
                      <Chip key={t} selected={topic === t} onClick={() => pickTopic(t)}>
                        {TOPIC_LABELS[t][bn ? 'bn' : 'en']}
                      </Chip>
                    ))}
                  </div>
                </fieldset>

                {refOptions.length > 0 && (
                  <div>
                    <label htmlFor="correction-ref" className={LABEL_CLASS}>
                      {bn ? 'কোন রেকর্ড? (ঐচ্ছিক)' : 'Which record? (optional)'}
                    </label>
                    <select id="correction-ref" value={refId} onChange={(e) => setRefId(e.target.value)} className={FIELD_CLASS}>
                      <option value="">{bn ? 'বাছাই করা নেই' : 'Not chosen'}</option>
                      {refOptions.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="correction-message" className={LABEL_CLASS}>
                    {bn ? 'কী ভুল হয়েছে?' : 'What is wrong?'}
                  </label>
                  <div className="flex items-start gap-2">
                    <textarea
                      id="correction-message"
                      value={message}
                      maxLength={MESSAGE_MAX}
                      rows={4}
                      onChange={(e) => setMessage(e.target.value)}
                      className="flex-1 min-w-0 rounded-2xl border-2 border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900 px-4 py-3 text-base text-stone-900 dark:text-stone-50 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                      placeholder={bn ? 'যেমন: বোরো ধানের বিক্রির দাম ভুল লেখা হয়েছে' : 'e.g. the price on my boro sale is wrong'}
                    />
                    <MicButton
                      lang={lang}
                      onResult={(t) => setMessage((m) => (m ? `${m} ${t}` : t).slice(0, MESSAGE_MAX))}
                    />
                  </div>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 text-right">
                    {num(message.length)}/{num(MESSAGE_MAX)}
                  </p>
                </div>

                {error && (
                  <p role="alert" className="text-base font-bold text-red-700 dark:text-red-300">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={sending}
                  className="w-full min-h-[52px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-lg font-bold inline-flex items-center justify-center gap-2"
                >
                  <Send className="w-5 h-5" aria-hidden="true" />
                  {sending ? (bn ? 'পাঠানো হচ্ছে…' : 'Sending…') : bn ? 'আবেদন পাঠান' : 'Send request'}
                </button>
              </form>
            )}

            <section aria-labelledby="my-corrections-title" className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <h4 id="my-corrections-title" className="font-bold text-base text-slate-900 dark:text-white">
                {bn ? 'আমার আবেদন' : 'My requests'}
              </h4>
              {items === null ? (
                <p className="text-base text-slate-500 dark:text-slate-400">{bn ? 'লোড হচ্ছে…' : 'Loading…'}</p>
              ) : loadFailed ? (
                <p className="text-base text-slate-500 dark:text-slate-400">
                  {bn ? 'আগের আবেদন দেখা যাচ্ছে না। নেট সংযোগ দেখে আবার খুলুন।' : 'Earlier requests could not be loaded. Check the connection and open again.'}
                </p>
              ) : items.length === 0 ? (
                <p className="text-base text-slate-500 dark:text-slate-400">{bn ? 'এখনো কোনো আবেদন নেই।' : 'No requests yet.'}</p>
              ) : (
                <ul className="space-y-2">
                  {items.map((c) => {
                    const ref = refLabel(c);
                    return (
                      <li key={c.id} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-700 dark:text-slate-200">
                            {TOPIC_LABELS[c.topic][bn ? 'bn' : 'en']}
                            {ref ? ` · ${ref}` : ''} · {dayText(dhakaDay(c.createdAt), lang, '')}
                          </span>
                          <span className={`text-sm font-bold px-2.5 py-1 rounded-full ${statusClass(c.status)}`}>
                            {STATUS_LABELS[c.status][bn ? 'bn' : 'en']}
                          </span>
                        </div>
                        <p className="text-base text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">{c.message}</p>
                        {c.adminNote && (
                          <p className="text-base text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 rounded-xl p-2.5 whitespace-pre-wrap break-words">
                            <span className="font-bold">{bn ? 'অফিসের উত্তর: ' : 'Office reply: '}</span>
                            {c.adminNote}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
