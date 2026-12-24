import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile, linkWithPopup, signInAnonymously, sendEmailVerification,
  sendPasswordResetEmail, signInWithCredential, linkWithCredential, EmailAuthProvider } from 'firebase/auth';
import type { User } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import { initAppCheck } from './appCheck';
import { isAccountTaken, isSignInCancelled } from './utils/authErrors';

// NOTE: Firestore is deliberately NOT imported in this module. Keeping it auth-only
// lets Vite code-split the Firestore SDK (~94 KB gzip) so it is only downloaded when
// a feature actually needs it, instead of blocking first paint for every visitor.
// The Firestore instance lives in `src/firestore.ts`.
const app = initializeApp(firebaseConfig);

// App Check is off unless VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is set; its SDK is
// loaded on demand, so this import adds only a few hundred bytes up front.
initAppCheck(app);

export { app };
export { getAppCheckHeader } from './appCheck';
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let isSigningIn = false;

/** Asks the guest, and stops their phone alerts on a yes. Runs while the guest is still signed in. */
type LeaveGuest = () => boolean | Promise<boolean>;

/**
 * Google sign-in. A guest is never signed out for it: Google is added to the
 * guest account, so the record, chats and requests stay. Only when that Google
 * account has a record of its own is `leaveGuest` asked, and the guest account
 * is left behind only on a yes. True when the farmer is signed in with Google.
 */
export const signInWithGoogle = async (leaveGuest: LeaveGuest): Promise<boolean> => {
  if (isSigningIn) {
    console.warn("Sign-in already in progress.");
    return false;
  }

  isSigningIn = true;
  try {
    const current = auth.currentUser;
    if (!isGuestUser(current)) {
      await signInWithPopup(auth, googleProvider);
      return true;
    }
    try {
      await linkWithPopup(current as User, googleProvider);
      return true;
    } catch (error: any) {
      if (!isAccountTaken(error)) throw error;
      const credential = GoogleAuthProvider.credentialFromError(error);
      if (!credential) throw error;
      if (!(await leaveGuest())) return false;
      await signInWithCredential(auth, credential);
      return true;
    }
  } catch (error: any) {
    if (isSignInCancelled(error)) return false;
    console.error("Error signing in with Google", error?.code || error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

/** Firebase writes its emails, and the page they open, in the language of the app when it has it. */
const mailInPageLanguage = () => {
  auth.languageCode = document.documentElement.lang === 'en' ? 'en' : 'bn';
};

/** Says whether the "confirm your address" email went out: on a weak line the account can exist without it. */
export const signUpWithEmail = async (email: string, password: string, name: string): Promise<{ mailSent: boolean }> => {
  try {
    // A guest keeps their record: the email is added to the same account.
    const current = auth.currentUser;
    const userCredential = isGuestUser(current)
      ? await linkWithCredential(current as User, EmailAuthProvider.credential(email, password))
      : await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(userCredential.user, { displayName: name });
    // Until the address is verified the account has the guest AI allowance.
    let mailSent = false;
    try {
      mailInPageLanguage();
      await sendEmailVerification(userCredential.user);
      mailSent = true;
    } catch (error) {
      console.warn('Could not send the verification email', error);
    }
    return { mailSent };
  } catch (error) {
    console.error("Error signing up with email", error);
    throw error;
  }
};

export const loginWithEmail = async (email: string, password: string, leaveGuest: LeaveGuest) => {
  try {
    // This account exists already, so a guest record cannot move into it.
    if (isGuestUser(auth.currentUser) && !(await leaveGuest())) return null;
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    return userCredential.user;
  } catch (error) {
    console.error("Error logging in with email", error);
    throw error;
  }
};

/**
 * Guest-first entry: one tap, no email, password or Google account.
 *
 * Preferred path is a Firebase anonymous account. When the Anonymous provider
 * is not enabled in the Firebase project, we fall back to a throwaway
 * email/password account with 128 bits of random entropy. The credentials are
 * never shown or stored; Firebase's own session persistence keeps the guest
 * signed in on this device. Both paths produce a real uid, so Firestore rules
 * and the expert consultation flow work unchanged.
 */
export const signInAsGuest = async () => {
  if (isSigningIn) {
    console.warn("Sign-in already in progress.");
    return;
  }
  isSigningIn = true;
  try {
    try {
      const credential = await signInAnonymously(auth);
      return credential.user;
    } catch (error: any) {
      const code = String(error?.code || '');
      const providerDisabled =
        code.includes('operation-not-allowed') || code.includes('admin-restricted-operation');
      if (!providerDisabled) throw error;
      console.warn('Anonymous auth is disabled — using a throwaway password guest account.');
      return await createPasswordGuest();
    }
  } catch (error) {
    console.error("Error starting guest session", error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

/**
 * Make sure there is a signed-in account, and return a fresh ID token for it.
 *
 * The AI proxy requires a valid Firebase ID token: an open endpoint would let
 * anyone on the internet spend the project's paid Gemini key. A farmer who
 * has never signed in still gets a working session — a throwaway guest
 * account is created for them the first time they use an AI feature, which is
 * exactly the account model the app already uses for guests.
 */
export const ensureAiSession = async (): Promise<string> => {
  if (auth.currentUser) {
    return await auth.currentUser.getIdToken();
  }

  await signInAsGuest();

  // `signInAsGuest` returns early when a sign-in is already in flight, so the
  // session may not be ready yet. Give it a moment to land.
  for (let attempt = 0; attempt < 20 && !auth.currentUser; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!auth.currentUser) {
    throw new Error('Could not start an AI session on this device.');
  }
  return await auth.currentUser.getIdToken();
};

/**
 * A guest account is either a true Firebase anonymous user or a throwaway
 * password account created by the fallback above. Once Google is linked, the
 * account is considered saved even if the local guest email remains.
 */
export const isGuestUser = (user: User | null): boolean => {
  if (!user) return false;
  // Google linked means the account is saved — check this first, because the
  // `isAnonymous` flag is not cleared consistently across SDK versions when a
  // provider is linked onto an anonymous account.
  const hasGoogle = user.providerData.some((p) => p.providerId === 'google.com');
  if (hasGoogle) return false;
  // The same for an email address of the farmer's own added to a guest account.
  if (user.providerData.some((p) => p.providerId === 'password' && !isGuestEmail(p.email))) return false;
  if (user.isAnonymous) return true;
  return isGuestEmail(user.email);
};

/**
 * Whether the AI proxy gives this account the smaller guest allowance. Mirrors
 * `isGuestAccount` on the server: guests, and email accounts whose address
 * hasn't been verified, because both can be created in bulk.
 */
export const hasGuestAllowance = (user: User | null): boolean => {
  if (!user) return true;
  const providers = user.providerData.map((p) => p.providerId);
  if (providers.includes('google.com') || providers.includes('phone') || user.phoneNumber) return false;
  if (isGuestUser(user)) return true;
  return !user.emailVerified;
};

/** An email account that still needs to confirm its address. */
export const needsEmailVerification = (user: User | null): boolean =>
  !!user && !isGuestUser(user) && hasGuestAllowance(user) && !!user.email;

/** Firebase sends the link itself. It never tells whether the address has an account. */
export const sendPasswordReset = async (email: string): Promise<void> => {
  mailInPageLanguage();
  await sendPasswordResetEmail(auth, email);
};

export const resendVerificationEmail = async (): Promise<void> => {
  if (!auth.currentUser) throw new Error('Not signed in.');
  mailInPageLanguage();
  await sendEmailVerification(auth.currentUser);
};

const isGuestEmail = (email?: string | null): boolean =>
  !!email && email.endsWith('@agri.local');

const guestDisplayName = (uid: string): string =>
  `অতিথি কৃষক #${uid.slice(0, 4).toUpperCase()}`;

const createPasswordGuest = async () => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const entropy = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const email = `guest-${entropy}@agri.local`;
  const password = `G!${entropy}${entropy.split('').reverse().join('')}`;
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  try {
    await updateProfile(credential.user, { displayName: guestDisplayName(credential.user.uid) });
  } catch (error) {
    // Display name is cosmetic; the AuthProvider also derives one from the uid.
    console.warn('Could not set guest display name', error);
  }
  return credential.user;
};

/**
 * Preserve a guest's requests by converting the guest account in place.
 * `linkWithPopup` keeps the same uid, so consultation docs stay attached.
 */
export const linkGuestWithGoogle = async () => {
  const current = auth.currentUser;
  if (!isGuestUser(current)) {
    throw new Error('No guest session to save.');
  }
  return linkWithPopup(current as User, googleProvider);
};

export const logout = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Error signing out", error);
    throw error;
  }
};

// Connectivity self-test. Firestore is dynamically imported so this check never
// pulls the Firestore SDK into the initial bundle for guests.
async function testConnection() {
  if (!import.meta.env.DEV) return;
  try {
    // Use the app's one Firestore instance: creating a second one here first
    // would stop `src/firestore.ts` from turning on offline storage.
    const [{ doc, getDocFromServer }, { db }] = await Promise.all([
      import('firebase/firestore'),
      import('./firestore'),
    ]);
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();
