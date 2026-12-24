import React, { useState } from 'react';
import { ArrowRight, Loader2, Mail, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import toast from 'react-hot-toast';
import { Language } from '../utils/translations';
import { signInErrorText } from '../utils/authErrors';
import { useAuth } from './AuthProvider';
import { sendPasswordReset } from '../firebase';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
}

const FIELD =
  'mt-1 w-full min-h-[52px] rounded-2xl border-2 border-stone-300 bg-white px-4 text-base text-stone-900 outline-none focus:border-emerald-700 dark:border-stone-600 dark:bg-stone-800 dark:text-white';
const LABEL = 'block text-base font-bold text-stone-800 dark:text-stone-100';

/** Two big ways in (guest, Google). Email and password stay behind a third, quieter button. */
export default function AuthModal({ isOpen, onClose, lang }: AuthModalProps) {
  const { signIn, signInAsGuest, signUpWithEmail, loginWithEmail } = useAuth();
  const bn = lang === 'bn';
  const [withEmail, setWithEmail] = useState(false);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);

  const startAsGuest = async () => {
    setLoading(true);
    try {
      await signInAsGuest();
      onClose();
    } catch (error: any) {
      console.error('Guest sign-in failed:', error?.code || error);
      toast.error(signInErrorText(error, lang, 'guest'), { duration: 6000 });
    } finally {
      setLoading(false);
    }
  };

  const useGoogle = async () => {
    setLoading(true);
    try {
      if (await signIn()) onClose(); // it shows its own message when it fails
    } finally {
      setLoading(false);
    }
  };

  const submitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === 'signup') {
        const { mailSent } = await signUpWithEmail(email.trim(), password, name.trim());
        toast.success(
          !mailSent
            ? bn
              ? 'অ্যাকাউন্ট হয়েছে, কিন্তু ইমেইল পাঠানো যায়নি। নেট ভালো হলে প্রোফাইলে গিয়ে "যাচাইয়ের ইমেইল পাঠান" চাপুন।'
              : 'Account created, but the email could not be sent. When the internet is better, tap "Send verification email" in Profile.'
            : bn
              ? 'অ্যাকাউন্ট হয়েছে। এখন ইমেইল খুলে আমাদের পাঠানো লিংকে চাপ দিন, তাহলে দিনে ১০০ বার এআই পাবেন।'
              : 'Account created. Now open your email and tap the link we sent, to get 100 AI answers a day.',
          { duration: 10000 }
        );
      } else if (!(await loginWithEmail(email.trim(), password))) {
        return;
      }
      onClose();
    } catch (error) {
      toast.error(signInErrorText(error, lang, 'email'), { duration: 6000 });
    } finally {
      setLoading(false);
    }
  };

  const forgotPassword = async () => {
    const address = email.trim();
    if (!address.includes('@')) {
      toast.error(bn ? 'আগে উপরে আপনার ইমেইল লিখুন।' : 'First write your email above.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordReset(address);
    } catch (error: any) {
      // "No such account" is not told apart: it would show strangers who has one.
      if (error?.code !== 'auth/user-not-found') {
        toast.error(signInErrorText(error, lang, 'email'), { duration: 6000 });
        return;
      }
    } finally {
      setLoading(false);
    }
    toast.success(
      bn
        ? 'এই ইমেইলে অ্যাকাউন্ট থাকলে একটি লিংক যাবে। ইমেইল খুলে সেই লিংকে চাপ দিয়ে নতুন পাসওয়ার্ড দিন। ইমেইলটি ইংরেজিতেও আসতে পারে।'
        : 'If this email has an account, a link is on its way. Open it to choose a new password.',
      { duration: 10000 }
    );
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60"
          />
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 16 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 16 }}
            className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl dark:bg-stone-900"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="auth-title" className="text-2xl font-bold text-stone-900 dark:text-white">
                {bn ? 'প্রবেশ করুন' : 'Sign in'}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={bn ? 'বন্ধ করুন' : 'Close'}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800"
              >
                <X className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <button
                type="button"
                onClick={startAsGuest}
                disabled={loading}
                className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl bg-emerald-700 px-4 py-3 text-left text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <span>
                  <span className="block text-lg font-bold">{bn ? 'অতিথি হিসেবে শুরু করুন' : 'Start as a guest'}</span>
                  <span className="block text-base">{bn ? 'ইমেইল বা পাসওয়ার্ড লাগবে না' : 'No email or password needed'}</span>
                </span>
                <ArrowRight className="h-6 w-6 shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={useGoogle}
                disabled={loading}
                className="min-h-[56px] w-full rounded-2xl border-2 border-emerald-700 px-4 text-lg font-bold text-emerald-800 disabled:opacity-60 dark:text-emerald-300"
              >
                {bn ? 'গুগল দিয়ে প্রবেশ করুন' : 'Sign in with Google'}
              </button>
              <p className="text-base text-stone-700 dark:text-stone-300">
                {bn
                  ? 'গুগল দিয়ে ঢুকলে ফোন বদলালেও আপনার খাতা থেকে যাবে।'
                  : 'With Google, your record stays even if you change phones.'}
              </p>

              {!withEmail ? (
                <button
                  type="button"
                  onClick={() => setWithEmail(true)}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 text-base font-bold text-stone-700 underline underline-offset-4 dark:text-stone-300"
                >
                  <Mail className="h-5 w-5" aria-hidden="true" />
                  {bn ? 'ইমেইল দিয়ে' : 'Use email'}
                </button>
              ) : (
                <form onSubmit={submitEmail} className="space-y-3 border-t border-stone-200 pt-3 dark:border-stone-700">
                  {mode === 'signup' && (
                    <label className={LABEL}>
                      {bn ? 'আপনার নাম' : 'Your name'}
                      <input type="text" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
                    </label>
                  )}
                  <label className={LABEL}>
                    {bn ? 'ইমেইল' : 'Email'}
                    <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} />
                  </label>
                  <label className={LABEL}>
                    {bn ? 'পাসওয়ার্ড' : 'Password'}
                    <input
                      type="password"
                      required
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={FIELD}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex min-h-[56px] w-full items-center justify-center rounded-2xl bg-emerald-700 text-lg font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {loading ? (
                      <Loader2 className="h-6 w-6 animate-spin" aria-label={bn ? 'অপেক্ষা করুন' : 'Please wait'} />
                    ) : mode === 'login' ? (bn ? 'প্রবেশ করুন' : 'Sign in') : (bn ? 'অ্যাকাউন্ট খুলুন' : 'Create account')}
                  </button>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={forgotPassword}
                      disabled={loading}
                      className="min-h-[48px] w-full text-base font-bold text-emerald-800 underline underline-offset-4 disabled:opacity-60 dark:text-emerald-300"
                    >
                      {bn ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot your password?'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
                    className="min-h-[48px] w-full text-base font-bold text-emerald-800 underline underline-offset-4 dark:text-emerald-300"
                  >
                    {mode === 'login'
                      ? bn ? 'অ্যাকাউন্ট নেই? নতুন খুলুন' : 'No account? Create one'
                      : bn ? 'অ্যাকাউন্ট আছে? প্রবেশ করুন' : 'Have an account? Sign in'}
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
