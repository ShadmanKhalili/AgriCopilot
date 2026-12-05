import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardList, RefreshCw, Check, X, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Language } from '../../utils/translations';
import { toBn } from '../../utils/banglaNum';
import { auth } from '../../firebase';
import { listCorrectionsForAdmin, setCorrectionStatus, type Correction, type CorrectionStatus } from '../../services/recordCorrections';
import { ADMIN_NOTE_MAX, STATUS_LABELS, TOPIC_LABELS, countOpen, sortForAdmin } from '../../utils/recordCorrections';

/**
 * Admin: the farmers' correction requests (Phase 15). Open ones first; the
 * admin edits the record by hand, then resolves or rejects with a note the
 * farmer will see. Loaded only when the admin opens this tab.
 */
export default function CorrectionQueue({ lang }: { lang: Language }) {
  const bn = lang === 'bn';
  const num = (n: number | string) => (bn ? toBn(n) : String(n));
  const [items, setItems] = useState<Correction[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setItems(await listCorrectionsForAdmin());
    } catch {
      setFailed(true);
      setItems((prev) => prev ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (c: Correction, status: CorrectionStatus) => {
    const adminUid = auth.currentUser?.uid;
    if (!adminUid || busyId) return;
    const note = notes[c.id] ?? c.adminNote ?? '';
    if (status === 'rejected' && !note.trim()) {
      toast.error(bn ? 'বাতিল করার কারণ লিখুন; কৃষক এটি দেখবেন।' : 'Write a reason for rejecting; the farmer will see it.');
      return;
    }
    setBusyId(c.id);
    try {
      const update = await setCorrectionStatus(c.id, status, note, adminUid);
      setItems((prev) => sortForAdmin((prev ?? []).map((x) => (x.id === c.id ? { ...x, ...update } : x))));
      toast.success(bn ? 'আবেদন হালনাগাদ হয়েছে।' : 'Request updated.');
    } catch {
      toast.error(bn ? 'হালনাগাদ করা যায়নি।' : 'Could not update the request.');
    } finally {
      setBusyId(null);
    }
  };

  const day = (iso?: string) => (iso ? (bn ? toBn(iso.slice(0, 10)) : iso.slice(0, 10)) : '');
  const open = items ? countOpen(items) : 0;

  return (
    <section
      aria-labelledby="correction-queue-title"
      className="bg-white dark:bg-stone-900 p-4 sm:p-6 rounded-3xl border border-stone-200 dark:border-stone-800 shadow-sm space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="correction-queue-title" className="font-bold text-lg text-stone-900 dark:text-white flex items-center gap-2">
          <ClipboardList className="w-5 h-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          {bn ? 'সংশোধন আবেদন' : 'Correction requests'}
          {items && (
            <span className="text-sm font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
              {bn ? `${num(open)}টি অপেক্ষমাণ` : `${open} open`}
            </span>
          )}
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="min-h-[48px] px-4 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-100 font-bold inline-flex items-center gap-2 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {bn ? 'রিফ্রেশ' : 'Refresh'}
        </button>
      </div>

      <p className="text-sm text-stone-600 dark:text-stone-400">
        {bn
          ? 'রেকর্ড নিজে হাতে ঠিক করুন, তারপর নোটসহ সমাধান বা বাতিল করুন। নোটটি কৃষক দেখবেন।'
          : 'Edit the record by hand, then resolve or reject with a note. The farmer sees the note.'}
      </p>

      {failed && (
        <p role="alert" className="text-base font-bold text-red-700 dark:text-red-300">
          {bn ? 'আবেদন লোড করা যায়নি।' : 'Could not load the requests.'}
        </p>
      )}

      {items === null ? (
        <p className="text-base text-stone-500 dark:text-stone-400">{bn ? 'লোড হচ্ছে…' : 'Loading…'}</p>
      ) : items.length === 0 && !failed ? (
        <p className="text-base text-stone-500 dark:text-stone-400">{bn ? 'কোনো আবেদন নেই।' : 'No requests.'}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((c) => {
            const isOpen = c.status === 'open';
            const busy = busyId === c.id;
            const noteValue = notes[c.id] ?? c.adminNote ?? '';
            return (
              <li
                key={c.id}
                className={`rounded-2xl border p-3 sm:p-4 space-y-2 ${
                  isOpen ? 'border-amber-300 dark:border-amber-500/40' : 'border-stone-200 dark:border-stone-700 opacity-90'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-bold text-stone-800 dark:text-stone-100">
                    {TOPIC_LABELS[c.topic][bn ? 'bn' : 'en']} · {day(c.createdAt)}
                  </span>
                  <span
                    className={`font-bold px-2.5 py-1 rounded-full ${
                      isOpen
                        ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
                        : c.status === 'resolved'
                          ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
                          : 'bg-stone-200 text-stone-800 dark:bg-stone-700 dark:text-stone-100'
                    }`}
                  >
                    {STATUS_LABELS[c.status][bn ? 'bn' : 'en']}
                  </span>
                </div>
                <p className="text-xs font-mono text-stone-500 dark:text-stone-400 break-all">
                  uid: {c.uid}
                  {c.refId ? ` · ref: ${c.refId}` : ''}
                </p>
                <p className="text-base text-stone-900 dark:text-stone-50 whitespace-pre-wrap break-words">{c.message}</p>
                {!isOpen && c.resolvedAt && (
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    {bn ? 'বন্ধ হয়েছে: ' : 'Closed: '}
                    {day(c.resolvedAt)}
                  </p>
                )}
                <label className="block">
                  <span className="sr-only">{bn ? 'কৃষকের জন্য নোট' : 'Note for the farmer'}</span>
                  <textarea
                    value={noteValue}
                    maxLength={ADMIN_NOTE_MAX}
                    rows={2}
                    onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))}
                    placeholder={bn ? 'কৃষকের জন্য নোট' : 'Note for the farmer'}
                    className="w-full rounded-xl border-2 border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-950 px-3 py-2 text-base text-stone-900 dark:text-stone-50 focus:border-emerald-600 focus:outline-none"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  {isOpen ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act(c, 'resolved')}
                        className="min-h-[48px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        <Check className="w-4 h-4" aria-hidden="true" />
                        {bn ? 'সমাধান হয়েছে' : 'Resolve'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void act(c, 'rejected')}
                        className="min-h-[48px] px-4 rounded-xl border-2 border-stone-400 dark:border-stone-500 text-stone-800 dark:text-stone-100 font-bold inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                        {bn ? 'বাতিল' : 'Reject'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act(c, c.status)}
                      className="min-h-[48px] px-4 rounded-xl border-2 border-stone-300 dark:border-stone-600 text-stone-800 dark:text-stone-100 font-bold inline-flex items-center gap-2 disabled:opacity-50"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      {bn ? 'নোট হালনাগাদ' : 'Update note'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
