import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookHeart, Check, Loader2, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import Card from '../ui/Card';
import { useAuth } from '../AuthProvider';
import { ASSISTANT_NAME } from '../../constants/assistant';
import {
  MEMORY_CATEGORIES,
  MEMORY_FACT_LIMIT,
  addFact,
  deleteFact,
  listFacts,
  updateFact,
  type MemoryCategory,
  type MemoryFact,
} from '../../services/assistantMemory';
import { toBn } from '../../utils/banglaNum';
import {
  canAddFact,
  categoryLabel,
  checkFactText,
  countText,
  groupFacts,
  memoryErrorMessage,
  memoryLoadErrorMessage,
  textCounter,
  factTextMessage,
  activeFacts,
} from './memoryView';

interface Props {
  lang: 'bn' | 'en';
  /**
   * True while the Profile tab is the one on screen. The tab stays mounted when
   * it is hidden, so the list is read again each time it comes back: a fact the
   * assistant saved from a card meanwhile shows up without reloading the app.
   */
  active?: boolean;
}

type LoadState = 'loading' | 'ready' | 'error';

const buttonBase =
  'min-h-[48px] rounded-2xl px-4 py-2 inline-flex items-center justify-center gap-2 text-base font-bold transition-colors active:scale-[0.98] disabled:opacity-60';
const iconButton =
  'min-h-[48px] min-w-[48px] rounded-2xl inline-flex items-center justify-center transition-colors active:scale-[0.98] disabled:opacity-60';
const fieldBase =
  'w-full rounded-2xl border border-stone-300 dark:border-emerald-900/60 bg-white dark:bg-[#07140d] px-3 py-3 text-base text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-600';

/**
 * "What the assistant remembers": every fact it keeps about the farmer, in the
 * farmer's own hands. Edit the words, delete, or add one by hand. Guests can
 * use it too (their anonymous account has its own private list).
 */
export default function AssistantMemoryCard({ lang, active = true }: Props) {
  const bn = lang === 'bn';
  const { user, signIn } = useAuth();
  const uid = user?.uid ?? null;
  const name = ASSISTANT_NAME[lang];

  const [state, setState] = useState<LoadState>('loading');
  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [draftTouched, setDraftTouched] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [newText, setNewText] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('farm');
  const [newTouched, setNewTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadToken = useRef(0);

  const stateRef = useRef<LoadState>('loading');
  stateRef.current = state;

  // `quiet`: read the list again while it stays on screen (the tab came back);
  // a failed quiet read keeps the list the farmer already sees.
  const load = useCallback(async (quiet = false) => {
    if (!uid) return;
    const token = ++loadToken.current;
    if (!quiet) setState('loading');
    try {
      const list = await listFacts(uid);
      if (token !== loadToken.current) return;
      setFacts(list);
      setState('ready');
    } catch {
      if (token !== loadToken.current) return;
      if (!quiet) setState('error');
    }
  }, [uid]);

  useEffect(() => {
    setFacts([]);
    setEditingId(null);
    setConfirmId(null);
    setAdding(false);
    setNotice(null);
    if (!uid) {
      loadToken.current += 1;
      return;
    }
    void load();
    return () => {
      loadToken.current += 1;
    };
  }, [uid, load]);

  // The Profile tab was hidden and is shown again: read the facts again.
  const wasActiveRef = useRef(active);
  useEffect(() => {
    if (active && !wasActiveRef.current && uid) void load(stateRef.current === 'ready');
    wasActiveRef.current = active;
  }, [active, uid, load]);

  const shown = activeFacts(facts);
  const groups = groupFacts(facts, lang);

  const startEdit = (fact: MemoryFact) => {
    setEditingId(fact.id);
    setDraft(fact.text);
    setDraftTouched(false);
    setConfirmId(null);
    setNotice(null);
  };

  const saveEdit = async (fact: MemoryFact) => {
    if (!uid) return;
    const check = checkFactText(draft);
    setDraftTouched(true);
    if (!check.ok) return;
    if (check.text === fact.text) {
      setEditingId(null);
      return;
    }
    setBusyId(fact.id);
    setNotice(null);
    try {
      await updateFact(uid, fact.id, check.text);
      const now = new Date().toISOString();
      setFacts((current) =>
        current.map((f) => (f.id === fact.id ? { ...f, text: check.text, source: 'farmer_edited', updatedAt: now } : f))
      );
      setEditingId(null);
    } catch (error) {
      setNotice(memoryErrorMessage(error, lang));
    } finally {
      setBusyId(null);
    }
  };

  const removeFact = async (fact: MemoryFact) => {
    if (!uid) return;
    setBusyId(fact.id);
    setNotice(null);
    try {
      await deleteFact(uid, fact.id);
      setFacts((current) => current.filter((f) => f.id !== fact.id));
      setConfirmId(null);
    } catch (error) {
      setNotice(memoryErrorMessage(error, lang));
    } finally {
      setBusyId(null);
    }
  };

  const saveNew = async () => {
    if (!uid) return;
    const check = checkFactText(newText);
    setNewTouched(true);
    if (!check.ok) return;
    setSaving(true);
    setNotice(null);
    try {
      const id = await addFact(uid, check.text, newCategory);
      const now = new Date().toISOString();
      setFacts((current) => [
        { id, text: check.text, category: newCategory, source: 'farmer_said', createdAt: now, updatedAt: now, active: true },
        ...current,
      ]);
      setNewText('');
      setNewTouched(false);
      setAdding(false);
    } catch (error) {
      setNotice(memoryErrorMessage(error, lang));
    } finally {
      setSaving(false);
    }
  };

  const title = bn ? `${name} যা মনে রেখেছে` : `What ${name} remembers`;
  const intro = bn
    ? 'আপনি যা বলেছেন তার মধ্যে যা কাজে লাগবে, শুধু আপনি দেখতে পান; যেকোনো সময় বদলাতে বা মুছতে পারেন'
    : 'Useful things you have told it. Only you can see them, and you can change or delete them at any time.';

  const header = (
    <div className="flex items-start gap-3">
      <div className="bg-emerald-50 dark:bg-emerald-950/50 p-3 rounded-2xl flex-shrink-0 text-emerald-700 dark:text-emerald-400">
        <BookHeart className="w-6 h-6" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <h2 id="assistant-memory-title" className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
          {title}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mt-1">{intro}</p>
      </div>
    </div>
  );

  if (!uid) {
    return (
      <Card role="region" aria-labelledby="assistant-memory-title" className="space-y-4">
        {header}
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {bn ? 'আপনার মনে রাখা কথা দেখতে সাইন ইন করুন।' : 'Sign in to see what is remembered.'}
        </p>
        <button
          type="button"
          onClick={() => void signIn()}
          className={`${buttonBase} w-full bg-emerald-700 hover:bg-emerald-800 text-white`}
        >
          {bn ? 'সাইন ইন করুন' : 'Sign in'}
        </button>
      </Card>
    );
  }

  const newProblem = newTouched ? factTextMessage(newText, lang) : null;
  const draftProblem = draftTouched ? factTextMessage(draft, lang) : null;

  return (
    <Card role="region" aria-labelledby="assistant-memory-title" className="space-y-4">
      {header}

      {state === 'loading' && (
        <div className="flex items-center gap-3 py-3 text-slate-600 dark:text-slate-300" role="status" aria-live="polite">
          <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
          <span className="text-base">{bn ? 'আনা হচ্ছে…' : 'Loading…'}</span>
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 p-3 space-y-3"
        >
          <p className="text-sm text-amber-900 dark:text-amber-100 leading-relaxed">{memoryLoadErrorMessage(lang)}</p>
          <button
            type="button"
            onClick={() => void load(false)}
            className={`${buttonBase} w-full bg-amber-700 hover:bg-amber-800 text-white`}
          >
            <RefreshCw className="w-5 h-5" aria-hidden="true" />
            {bn ? 'আবার চেষ্টা করুন' : 'Try again'}
          </button>
        </div>
      )}

      {notice && (
        <p
          role="alert"
          className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 text-sm text-red-900 dark:text-red-100 leading-relaxed"
        >
          {notice}
        </p>
      )}

      {state === 'ready' && shown.length === 0 && !adding && (
        <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed rounded-2xl bg-stone-50 dark:bg-[#07140d] border border-stone-200 dark:border-emerald-900/50 p-4">
          {bn
            ? `${name} এখনো আপনার সম্পর্কে কিছু মনে রাখেনি। কথা বললে বা নিচে যোগ করলে এখানে দেখা যাবে।`
            : `${name} has not remembered anything yet. It will show here once you tell it something, or add one below.`}
        </p>
      )}

      {state === 'ready' && shown.length > 0 && (
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300" aria-live="polite">
          {countText(shown.length, lang)}
        </p>
      )}

      {state === 'ready' &&
        groups.map((group) => (
          <section key={group.category} aria-label={group.label} className="space-y-2">
            <h3 className="text-sm font-bold text-emerald-800 dark:text-emerald-300">{group.label}</h3>
            <ul className="space-y-2">
              {group.facts.map((fact) => {
                const editing = editingId === fact.id;
                const confirming = confirmId === fact.id;
                const busy = busyId === fact.id;
                return (
                  <li
                    key={fact.id}
                    className="rounded-2xl border border-stone-200 dark:border-emerald-900/50 bg-stone-50 dark:bg-[#07140d] p-3 space-y-2"
                  >
                    {editing ? (
                      <div className="space-y-2">
                        <label htmlFor={`memory-edit-${fact.id}`} className="sr-only">
                          {bn ? 'কথাটি বদলান' : 'Edit this note'}
                        </label>
                        <textarea
                          id={`memory-edit-${fact.id}`}
                          value={draft}
                          rows={3}
                          autoFocus
                          onChange={(e) => {
                            setDraft(e.target.value);
                            setDraftTouched(true);
                          }}
                          aria-invalid={draftProblem ? true : undefined}
                          aria-describedby={`memory-edit-help-${fact.id}`}
                          className={`${fieldBase} min-h-[96px]`}
                        />
                        <div id={`memory-edit-help-${fact.id}`} className="flex items-start justify-between gap-2 text-sm">
                          <span className="min-h-[1.25rem] text-red-700 dark:text-red-300" role={draftProblem ? 'alert' : undefined}>
                            {draftProblem}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{textCounter(draft, lang)}</span>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void saveEdit(fact)}
                            className={`${buttonBase} flex-1 bg-emerald-700 hover:bg-emerald-800 text-white`}
                          >
                            {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Check className="w-5 h-5" aria-hidden="true" />}
                            {bn ? 'সংরক্ষণ' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setEditingId(null)}
                            className={`${buttonBase} flex-1 bg-white dark:bg-[#0c1c13] border border-stone-300 dark:border-emerald-900/60 text-slate-800 dark:text-slate-100`}
                          >
                            <X className="w-5 h-5" aria-hidden="true" />
                            {bn ? 'বাদ দিন' : 'Cancel'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-base text-slate-900 dark:text-slate-100 leading-relaxed break-words">{fact.text}</p>
                        {confirming ? (
                          <div className="space-y-2" role="group" aria-label={bn ? 'মোছার নিশ্চিতকরণ' : 'Confirm delete'}>
                            <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                              {bn ? 'এটি মুছে ফেলবেন? আর ফেরানো যাবে না।' : 'Delete this? It cannot be brought back.'}
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removeFact(fact)}
                                className={`${buttonBase} flex-1 bg-red-700 hover:bg-red-800 text-white`}
                              >
                                {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Trash2 className="w-5 h-5" aria-hidden="true" />}
                                {bn ? 'হ্যাঁ, মুছুন' : 'Yes, delete'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmId(null)}
                                className={`${buttonBase} flex-1 bg-white dark:bg-[#0c1c13] border border-stone-300 dark:border-emerald-900/60 text-slate-800 dark:text-slate-100`}
                              >
                                {bn ? 'না' : 'No'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => startEdit(fact)}
                              aria-label={bn ? `বদলান: ${fact.text}` : `Edit: ${fact.text}`}
                              className={`${iconButton} bg-white dark:bg-[#0c1c13] border border-stone-300 dark:border-emerald-900/60 text-slate-800 dark:text-slate-100`}
                            >
                              <Pencil className="w-5 h-5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmId(fact.id);
                                setEditingId(null);
                                setNotice(null);
                              }}
                              aria-label={bn ? `মুছুন: ${fact.text}` : `Delete: ${fact.text}`}
                              className={`${iconButton} bg-white dark:bg-[#0c1c13] border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300`}
                            >
                              <Trash2 className="w-5 h-5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

      {state === 'ready' &&
        (adding ? (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 p-3 space-y-3">
            <div className="space-y-1">
              <label htmlFor="memory-new-category" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {bn ? 'কিসের কথা' : 'About'}
              </label>
              <select
                id="memory-new-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                className={`${fieldBase} min-h-[48px]`}
              >
                {MEMORY_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {categoryLabel(category, lang)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="memory-new-text" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {bn ? 'যা মনে রাখতে চান' : 'What to remember'}
              </label>
              <textarea
                id="memory-new-text"
                value={newText}
                rows={3}
                onChange={(e) => {
                  setNewText(e.target.value);
                  setNewTouched(true);
                }}
                placeholder={bn ? 'যেমন: আমার জমি প্রতি জুলাইয়ে ডুবে যায়' : 'For example: my land floods every July'}
                aria-invalid={newProblem ? true : undefined}
                aria-describedby="memory-new-help"
                className={`${fieldBase} min-h-[96px]`}
              />
              <div id="memory-new-help" className="flex items-start justify-between gap-2 text-sm">
                <span className="min-h-[1.25rem] text-red-700 dark:text-red-300" role={newProblem ? 'alert' : undefined}>
                  {newProblem}
                </span>
                <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{textCounter(newText, lang)}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveNew()}
                className={`${buttonBase} flex-1 bg-emerald-700 hover:bg-emerald-800 text-white`}
              >
                {saving ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Check className="w-5 h-5" aria-hidden="true" />}
                {bn ? 'সংরক্ষণ' : 'Save'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setAdding(false);
                  setNewText('');
                  setNewTouched(false);
                }}
                className={`${buttonBase} flex-1 bg-white dark:bg-[#0c1c13] border border-stone-300 dark:border-emerald-900/60 text-slate-800 dark:text-slate-100`}
              >
                <X className="w-5 h-5" aria-hidden="true" />
                {bn ? 'বাদ দিন' : 'Cancel'}
              </button>
            </div>
          </div>
        ) : canAddFact(facts) ? (
          <button
            type="button"
            onClick={() => {
              setAdding(true);
              setEditingId(null);
              setConfirmId(null);
              setNotice(null);
            }}
            className={`${buttonBase} w-full bg-emerald-700 hover:bg-emerald-800 text-white`}
          >
            <Plus className="w-5 h-5" aria-hidden="true" />
            {bn ? 'নিজে একটি কথা যোগ করুন' : 'Add a note yourself'}
          </button>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {bn ? `${toBn(MEMORY_FACT_LIMIT)}টির সীমা পূর্ণ। আগে কিছু মুছুন।` : 'The list is full. Delete one first.'}
          </p>
        ))}
    </Card>
  );
}
