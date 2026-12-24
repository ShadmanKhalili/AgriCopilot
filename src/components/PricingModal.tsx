import React, { useEffect } from 'react';
import { PhoneCall, X } from 'lucide-react';
import type { Language } from '../utils/translations';
import { toBn } from '../utils/banglaNum';
import { hasGuestAllowance, needsEmailVerification } from '../firebase';
import { useAuth } from './AuthProvider';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  onOpenAuth?: () => void;
}

/**
 * How much AI each kind of account may use in a day. Only what the server really
 * does (netlify/functions/_shared/usage-quota.ts): nothing here is for sale, and
 * nothing that is not built is promised.
 */
export default function PricingModal({ isOpen, onClose, lang, onOpenAuth }: Props) {
  const { user, userProfile } = useAuth();
  const bn = lang === 'bn';

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const n = (value: number) => (bn ? toBn(value) : String(value));
  const large = userProfile?.tier === 'premium';
  // An email account that is not confirmed gets a guest's number until it is.
  const confirmFirst = !large && needsEmailVerification(user);
  const mine = large ? 'large' : confirmFirst ? 'own' : hasGuestAllowance(user) ? 'guest' : 'own';
  const plans = [
    {
      id: 'guest',
      name: bn ? 'অতিথি' : 'Guest',
      lines: bn ? [`দিনে ${n(10)} বার এআই`, `দিনে ${n(1)} বার লাইভ কথা বা ভিডিও`] : ['AI 10 times a day', '1 live voice or video session a day'],
    },
    {
      id: 'own',
      name: bn ? 'নিজের অ্যাকাউন্ট' : 'Your own account',
      lines: bn
        ? [`দিনে ${n(100)} বার এআই`, `দিনে ${n(20)} বার লাইভ কথা বা ভিডিও`, 'ফোন বদলালেও খাতা থাকে']
        : ['AI 100 times a day', '20 live voice or video sessions a day', 'Your record stays when you change phones'],
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="limits-title"
      className="fixed inset-0 z-[100] bg-black/70 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-stone-900 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id="limits-title" className="text-xl font-bold text-stone-900 dark:text-stone-50">
            {bn ? 'দিনে কতবার ব্যবহার করা যায়' : 'How much you can use each day'}
          </h2>
          <button type="button" onClick={onClose} aria-label={bn ? 'বন্ধ করুন' : 'Close'} className="w-12 h-12 shrink-0 flex items-center justify-center rounded-xl text-stone-700 dark:text-stone-200">
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>

        {plans.map((plan) => (
          <section key={plan.id} className={`rounded-2xl border p-4 ${plan.id === mine ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40' : 'border-stone-300 dark:border-stone-700'}`}>
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-50">
              {plan.name}
              {plan.id === mine && <span className="ml-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">{bn ? '(এখন আপনার)' : '(yours now)'}</span>}
            </h3>
            <ul className="mt-1 list-disc pl-5 text-base text-stone-800 dark:text-stone-200 space-y-1">
              {plan.lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
            {plan.id === 'own' && confirmFirst && (
              <p className="mt-2 rounded-xl bg-amber-100 dark:bg-amber-950 p-3 text-base font-bold text-amber-950 dark:text-amber-100">
                {bn
                  ? `ইমেইল নিশ্চিত না করা পর্যন্ত দিনে ${n(10)} বার পাবেন। ইমেইল খুলে আমাদের পাঠানো লিংকে চাপ দিন, তারপর প্রোফাইলে "যাচাই করেছি" চাপুন।`
                  : 'Until you confirm your email you get 10 a day. Open the link we emailed you, then tap "I\'ve verified" in Profile.'}
              </p>
            )}
          </section>
        ))}

        <p className="text-base text-stone-700 dark:text-stone-300">
          {bn ? 'দুটিতেই কোনো টাকা লাগে না। আবহাওয়া, বাজার দর ও খাতার কোনো সীমা নেই।' : 'Both are free. Weather, market prices and your record have no limit.'}
        </p>

        {mine === 'guest' && onOpenAuth && (
          <button
            type="button"
            onClick={() => { onClose(); onOpenAuth(); }}
            className="w-full min-h-[52px] rounded-2xl bg-emerald-800 text-white text-lg font-bold"
          >
            {bn ? 'নিজের অ্যাকাউন্ট করুন' : 'Get your own account'}
          </button>
        )}

        <a href="tel:01410456453" className="w-full min-h-[48px] rounded-2xl border border-stone-300 dark:border-stone-700 px-4 flex items-center justify-center gap-2 text-base font-bold text-stone-800 dark:text-stone-100">
          <PhoneCall className="w-5 h-5 shrink-0" aria-hidden="true" />
          {bn ? 'সংগঠনের জন্য বেশি লাগলে ফোন করুন' : 'Need more for an organisation? Call us'}
        </a>
      </div>
    </div>
  );
}
