/** Sign-in problems in plain words. The raw Firebase message is English and is never shown. */

type Lang = 'bn' | 'en';

export type SignInWay = 'google' | 'guest' | 'email';

/** The language on the page, for code that has no settings context around it. */
export const pageLang = (): Lang =>
  typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'bn';

const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? '');

/** The farmer closed the Google window: nothing to report. */
export const isSignInCancelled = (error: unknown): boolean =>
  /popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(codeOf(error));

/** The Google or email account already belongs to someone (usually this same farmer, earlier). */
export const isAccountTaken = (error: unknown): boolean =>
  /credential-already-in-use|email-already-in-use|account-exists-with-different-credential/.test(codeOf(error));

const TEXT: Array<[RegExp, { bn: string; en: string }]> = [
  [/network-request-failed|timeout/, { bn: 'ইন্টারনেট পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।', en: 'No internet connection. Please try again.' }],
  [/popup-blocked|web-storage-unsupported/, { bn: 'ফোন গুগলের পাতাটি খুলতে দেয়নি। ব্রাউজারে পপ-আপ চালু করে আবার চাপুন।', en: 'Your browser blocked the Google window. Allow pop-ups and try again.' }],
  [/invalid-credential|wrong-password|user-not-found|invalid-login/, { bn: 'ইমেইল বা পাসওয়ার্ড ঠিক নেই।', en: 'The email or password is not right.' }],
  [/invalid-email|missing-email/, { bn: 'ইমেইল ঠিকানাটি ঠিক নেই।', en: 'That email address is not valid.' }],
  [/weak-password|missing-password|password-does-not-meet/, { bn: 'পাসওয়ার্ড আরও বড় দিন, কমপক্ষে ৬টি অক্ষর।', en: 'Use a longer password, at least 6 characters.' }],
  [/too-many-requests/, { bn: 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।', en: 'Too many tries. Please wait a little and try again.' }],
  [/user-disabled/, { bn: 'এই অ্যাকাউন্ট বন্ধ আছে।', en: 'This account is switched off.' }],
];

export const signInErrorText = (error: unknown, lang: Lang, way: SignInWay = 'google'): string => {
  const bn = lang === 'bn';
  const code = codeOf(error);
  if (/operation-not-allowed|admin-restricted-operation/.test(code)) {
    return bn ? 'এভাবে এখন ঢোকা যাচ্ছে না। গুগল দিয়ে ঢুকুন।' : 'This way in is not available right now. Please use Google.';
  }
  if (isAccountTaken(error)) {
    return way === 'email'
      ? bn ? 'এই ইমেইলে আগে থেকেই অ্যাকাউন্ট আছে। সেটি দিয়ে ঢুকুন।' : 'There is already an account with this email. Sign in with it.'
      : bn ? 'এই গুগল অ্যাকাউন্টে আগে থেকেই একটি খাতা আছে।' : 'This Google account already has a record.';
  }
  const known = TEXT.find(([pattern]) => pattern.test(code));
  if (known) return known[1][lang];
  if (way === 'guest') return bn ? 'অতিথি হিসেবে শুরু করা যায়নি। আবার চেষ্টা করুন।' : 'Could not start as a guest. Please try again.';
  return bn ? 'ঢোকা যায়নি। আবার চেষ্টা করুন।' : 'Could not sign you in. Please try again.';
};

/** Asked before a guest moves to an account that exists already: the guest record cannot come along. */
export const leaveGuestQuestion = (lang: Lang, hasSheets = false): string =>
  lang === 'bn'
    ? `এই অ্যাকাউন্টে আগে থেকেই একটি খাতা আছে।\n\nসেখানে ঢুকলে এখন অতিথি হিসেবে লেখা খরচ, বিক্রি, কথা ও অনুরোধ আর দেখতে পাবেন না।${hasSheets ? ' ফোনে রাখা পরামর্শপত্রও মুছে যাবে।' : ''}\n\nতবুও ঢুকবেন?`
    : `This account already has its own record.\n\nIf you sign in to it, you will no longer see the costs, sales, chats and requests you wrote as a guest.${hasSheets ? ' The advice sheets kept on this phone are removed too.' : ''}\n\nSign in anyway?`;

/** Asked before a guest signs out: a guest account cannot be opened again. */
export const guestSignOutQuestion = (lang: Lang): string =>
  lang === 'bn'
    ? 'আপনি অতিথি হিসেবে আছেন।\n\nবের হলে এই ফোনের খাতা, কথা ও বিশেষজ্ঞের অনুরোধ আর ফিরে পাবেন না। রাখতে চাইলে আগে গুগল দিয়ে অ্যাকাউন্ট করুন।\n\nতবুও বের হবেন?'
    : 'You are using the app as a guest.\n\nIf you leave, the record, chats and expert requests on this phone cannot be opened again. To keep them, add a Google account first.\n\nLeave anyway?';

/** Asked when advice sheets are kept on this phone: they are nowhere else. */
export const savedSheetsQuestion = (lang: Lang): string =>
  lang === 'bn'
    ? 'এই ফোনে আপনার রাখা পরামর্শপত্র আছে। বের হলে সেগুলো ফোন থেকে মুছে যাবে।\n\nদরকার হলে আগে ফসলের ডাক্তার থেকে খুলে কাউকে পাঠিয়ে রাখুন।\n\nতবুও বের হবেন?'
    : 'You kept advice sheets on this phone. They are removed from it when you sign out.\n\nIf you need them, open them in Crop Doctor and share them first.\n\nSign out anyway?';

/** Asked when some records have not reached the account yet. */
export const unsentSignOutQuestion = (lang: Lang): string =>
  lang === 'bn'
    ? 'কিছু লেখা এখনো আপনার অ্যাকাউন্টে পৌঁছায়নি। ইন্টারনেট চালু করে একটু পরে বের হওয়া ভালো।\n\nএখন বের হলে সেগুলো হারিয়ে যেতে পারে। তবুও বের হবেন?'
    : 'Some of what you wrote has not reached your account yet. It is better to turn the internet on and sign out a little later.\n\nIf you leave now it may be lost. Leave anyway?';
