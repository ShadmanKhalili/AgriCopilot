import React, { createContext, useContext, useEffect, useReducer, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { User, onAuthStateChanged } from 'firebase/auth';
import { auth, signInWithGoogle, logout, signUpWithEmail, loginWithEmail, signInAsGuest as startGuestSession, linkGuestWithGoogle, isGuestUser } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrorHandler';
import { clearPersonalDeviceData } from '../utils/deviceData';
import { readSavedAdvice, setAdviceAside, takeAdviceBack } from '../utils/savedAdvice';
import {
  guestSignOutQuestion,
  isAccountTaken,
  isSignInCancelled,
  leaveGuestQuestion,
  savedSheetsQuestion,
  pageLang,
  signInErrorText,
  unsentSignOutQuestion,
} from '../utils/authErrors';

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  role: string;
  tier: 'free' | 'premium';
  usageCount: number;
  lastUsedDate?: string;
  createdAt: string;
  /** Human expert layer (Phase 1): set by the admin approval flow. */
  expertLevel?: 'provisional' | 'verified' | 'senior';
  orgId?: string;
}

interface AuthContextType {
  user: User | null;
  userRole: string | null;
  userProfile: UserProfile | null;
  /**
   * True once Firebase Auth has said who the user is (or that nobody is signed
   * in). This is quick (it reads the saved sign-in), so the app can show Home
   * on it. The profile and role may still be loading.
   */
  isUserKnown: boolean;
  /**
   * True once the profile load has finished (so `userRole` is final). Use this,
   * not `isUserKnown`, before deciding that someone is not an admin or expert.
   */
  isAuthReady: boolean;
  /** True for the platform superadmin role. */
  isAdmin: boolean;
  /** True for verified human experts (expert / org_admin roles). */
  isExpert: boolean;
  /** True while the signed-in user is an anonymous guest (no email/Google yet). */
  isGuest: boolean;
  /**
   * Google sign-in. A guest keeps their record (Google is added to it). Shows its
   * own message when it fails and never throws; true when signed in.
   */
  signIn: () => Promise<boolean>;
  /** One-tap anonymous session — no email, password or Google account. */
  signInAsGuest: () => Promise<void>;
  /** Convert the current guest into a Google account without losing data. Shows its own messages; true when saved. */
  saveGuestAccount: () => Promise<boolean>;
  /** `mailSent` is false when the account was made but the email to confirm it did not go out. */
  signUpWithEmail: (email: string, password: string, name: string) => Promise<{ mailSent: boolean }>;
  /** False when a guest chose to stay with the guest record. */
  loginWithEmail: (email: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userRole: null,
  userProfile: null,
  isUserKnown: false,
  isAuthReady: false,
  isAdmin: false,
  isExpert: false,
  isGuest: false,
  signIn: async () => false,
  signInAsGuest: async () => {},
  saveGuestAccount: async () => false,
  signUpWithEmail: async () => ({ mailSent: false }),
  loginWithEmail: async () => false,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isUserKnown, setIsUserKnown] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  // Adding Google or an email to a guest changes the same user object in place.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** True while this page is signing out, so the page is not reloaded twice. */
  const leavingPhone = useRef(false);

  useEffect(() => {
    let unsubSnapshot: (() => void) | null = null;
    // uid the currently loaded profile belongs to, so a profile from a previous
    // account is never shown for a different one.
    let profileUid: string | null = null;
    // Monotonic id of the latest auth-state change. An auth change can arrive
    // while an earlier one is still awaiting Firestore (the profile fetch does
    // one or more network round trips). Only the newest change may install a
    // profile listener — see the guard before `onSnapshot` below.
    let authChangeId = 0;

    let lastUid: string | null = null;
    // The same object the sign-in changes in place, so a guest who has since added
    // an account no longer counts as one.
    let lastUser: User | null = null;

    const handleAuthStateChanged = async (currentUser: User | null) => {
      const changeId = ++authChangeId;

      // Signed out in another tab: start clean here too, so nothing of that
      // person stays on this screen.
      if (lastUid && !currentUser && !leavingPhone.current) {
        const gone = lastUid;
        lastUid = null;
        leavingPhone.current = true;
        // The account may also have been closed from outside (a changed password,
        // a disabled account). Then nobody else tidies this phone. Records that
        // never reached the server stay in the database's own store, and advice
        // sheets wait here for their owner. A guest cannot come back.
        if (!isGuestUser(lastUser)) setAdviceAside(gone);
        await import('../services/leavePhone')
          .then(async (phone) => {
            await phone.stopAlerts();
            await phone.forgetPerson(gone, false);
          })
          .catch(() => clearPersonalDeviceData());
        window.location.replace('/');
        return;
      }
      lastUid = currentUser?.uid ?? null;
      lastUser = currentUser;
      // Coming from a guest, the phone is about to be cleared and the page loaded again: take them back after that.
      if (currentUser && !leftGuest.current) takeAdviceBack(currentUser.uid);

      // Cleanup previous snapshot if it exists
      if (unsubSnapshot) {
        unsubSnapshot();
        unsubSnapshot = null;
      }

      // The signed-in account changed: drop the previous account's profile so
      // its role (e.g. admin) and usage counter are never carried over.
      if (profileUid !== (currentUser?.uid ?? null)) {
        setUserProfile(null);
        setUserRole(null);
        profileUid = null;
      }

      setUser(currentUser);
      // Show the app now; the profile (role, usage) loads in the background below.
      setIsUserKnown(true);
      if (currentUser) {
        try {
          // Firestore is loaded on demand: guests never download the Firestore SDK.
          const [{ doc, getDoc, setDoc, onSnapshot, updateDoc }, { db }] = await Promise.all([
            import('firebase/firestore'),
            import('../firestore'),
          ]);

          // A newer auth change already started while we were loading Firestore.
          // Abandon this one so it cannot write a stale profile or install a
          // listener that the newer change will orphan.
          if (changeId !== authChangeId) return;

          const userDocRef = doc(db, 'users', currentUser.uid);

          // Initial check for profile
          let userDoc;
          try {
            userDoc = await getDoc(userDocRef);
          } catch (error: any) {
            console.warn("Initial getDoc failed:", error.message);
            // If it's a permission or offline error, it might be transient. Retry.
            if (error.message?.includes('insufficient permissions') || error.message?.includes('client is offline')) {
              console.warn("Retrying in 2s...");
              await new Promise(res => setTimeout(res, 2000));
              try {
                userDoc = await getDoc(userDocRef);
              } catch (retryError: any) {
                console.error("Retry failed:", retryError.message);
                throw retryError; // Outer catch performs the single formal error report
              }
            } else {
              throw error; // Outer catch performs the single formal error report
            }
          }
          
          if (userDoc && !userDoc.exists()) {
            // Must match firestore.rules isAdmin(): owner email AND verified email
            const isAdminEmail = currentUser.email === 'sadmankhalili@gmail.com' && currentUser.emailVerified === true;
            const isGuest = isGuestUser(currentUser);
            const guestId = currentUser.uid.slice(0, 6).toLowerCase();
            // firestore.rules requires a 3+ character email string. Anonymous
            // users have no email, so use a clearly-labelled local placeholder
            // that is never used for mail. Real email is added if they link Google.
            const emailForRules =
              currentUser.email || (isGuest ? `guest-${guestId}@agri.local` : '');
            const guestName = `অতিথি কৃষক #${guestId.slice(0, 4).toUpperCase()}`;
            const newProfile: UserProfile = {
              uid: currentUser.uid,
              email: emailForRules,
              name: currentUser.displayName || (isGuest ? guestName : ''),
              role: isAdminEmail ? 'admin' : 'agri-preneur',
              tier: isAdminEmail ? 'premium' : 'free',
              usageCount: 0,
              lastUsedDate: new Date().toISOString().split('T')[0],
              createdAt: new Date().toISOString()
            };
            await setDoc(userDocRef, newProfile);
          } else if (userDoc && userDoc.exists()) {
            // Force administrative privileges for the owner email if not already set
            // (mirrors firestore.rules isAdmin(): email must also be verified)
            const data = userDoc.data() as UserProfile;
            if (currentUser.email === 'sadmankhalili@gmail.com' && currentUser.emailVerified === true && data.role !== 'admin') {
              console.log("Promoting established user to admin...");
              await updateDoc(userDocRef, { role: 'admin', tier: 'premium' });
            }
            // A guest who linked Google should stop appearing as "অতিথি কৃষক"
            // in expert queues. Email is immutable under the rules, but name is
            // an allowed self-service field.
            if (
              !isGuestUser(currentUser) &&
              data.name?.startsWith('অতিথি কৃষক') &&
              currentUser.displayName &&
              currentUser.displayName !== data.name
            ) {
              await updateDoc(userDocRef, {
                name: currentUser.displayName,
                updatedAt: new Date().toISOString(),
              });
            }
          }
          
          // Listen for profile updates
          const listener = onSnapshot(userDocRef, (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data() as UserProfile;
              setUserProfile(data);
              setUserRole(data.role);
            }
          }, (error) => {
            // Only report error if user is still logged in and it's not a transient connection/permission error
            if (auth.currentUser && !error.message?.includes('insufficient permissions') && !error.message?.includes('client is offline')) {
              handleFirestoreError(error, OperationType.GET, `users/${currentUser.uid}`);
            }
          });

          // If a newer auth change started while we were awaiting Firestore,
          // installing this listener would orphan it: it would overwrite
          // `unsubSnapshot` and would never be unsubscribed, so it could keep
          // restoring the previous account's profile after sign-out.
          // Tear it down immediately instead.
          if (changeId !== authChangeId) {
            listener();
            return;
          }

          unsubSnapshot = listener;
          profileUid = currentUser.uid;

        } catch (error: any) {
          if (auth.currentUser) {
            if (error.message?.includes('client is offline')) {
              console.warn("Could not create/fetch profile: Client is offline");
            } else {
              handleFirestoreError(error, OperationType.GET, `users/${currentUser.uid}`);
            }
          }
        } finally {
          setIsAuthReady(true);
        }
      } else {
        setUserRole(null);
        setUserProfile(null);
        profileUid = null;
        setIsAuthReady(true);
      }
    };

    // onAuthStateChanged ignores the promise returned by an async listener, so any
    // rejection would surface as an unhandled promise rejection. Route it through
    // a guarded invocation instead.
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      void handleAuthStateChanged(currentUser).catch((error) => {
        console.warn("Auth state listener error (handled):", error);
      });
    });

    return () => {
      unsubscribe();
      if (unsubSnapshot) unsubSnapshot();
    };
  }, []);

  /** Set while a guest moves to an account that exists already: the phone is tidied once they are in. */
  const leftGuest = useRef<string | null>(null);

  /** Leaving a guest account for one that exists already loses the guest record, so ask. */
  const leaveGuest = async (): Promise<boolean> => {
    if (!window.confirm(leaveGuestQuestion(pageLang(), readSavedAdvice().length > 0))) return false;
    leftGuest.current = auth.currentUser?.uid ?? null;
    return true;
  };

  /** The account's own data comes from the server; the guest's chat, sheets and place must not mix into it. */
  const startCleanAfterGuest = async (signedIn: boolean) => {
    const guest = leftGuest.current;
    leftGuest.current = null;
    if (!guest || !signedIn) return;
    // Only now, so a wrong password does not switch off the guest's alerts.
    await import('../services/leavePhone').then(async (phone) => {
      await phone.stopAlerts();
      await phone.forgetBriefings(guest);
    }).catch(() => undefined);
    clearPersonalDeviceData();
    window.location.replace('/');
  };

  const handleGoogle = async (): Promise<boolean> => {
    try {
      const done = await signInWithGoogle(leaveGuest);
      await startCleanAfterGuest(done);
      redraw();
      return done;
    } catch (error) {
      leftGuest.current = null;
      toast.error(signInErrorText(error, pageLang(), 'google'), { id: 'sign-in-failed', duration: 7000 });
      return false;
    }
  };

  const handleSignUp = async (email: string, password: string, name: string) => {
    const made = await signUpWithEmail(email, password, name);
    redraw();
    return made;
  };

  const handleLogin = async (email: string, password: string): Promise<boolean> => {
    try {
      const done = (await loginWithEmail(email, password, leaveGuest)) !== null;
      await startCleanAfterGuest(done);
      return done;
    } finally {
      leftGuest.current = null; // a wrong password leaves the guest where they were
    }
  };

  const handleSignInAsGuest = async () => {
    await startGuestSession();
  };

  const handleSaveGuest = async (): Promise<boolean> => {
    const bn = pageLang() === 'bn';
    try {
      await linkGuestWithGoogle();
      redraw();
      toast.success(bn ? 'অ্যাকাউন্ট সংরক্ষিত হয়েছে।' : 'Account saved.');
      return true;
    } catch (error) {
      if (isSignInCancelled(error)) return false;
      const text = signInErrorText(error, pageLang(), 'google');
      toast.error(
        isAccountTaken(error) ? `${text} ${bn ? 'অন্য গুগল অ্যাকাউন্ট ব্যবহার করুন।' : 'Use another Google account.'}` : text,
        { duration: 7000 }
      );
      return false;
    }
  };

  const handleSignOut = async () => {
    const leaving = auth.currentUser;
    if (!leaving || leavingPhone.current) return;
    const lang = pageLang();
    // Anonymous accounts are unrecoverable once signed out. Make that explicit
    // so a farmer cannot accidentally destroy open expert requests.
    if (isGuestUser(leaving) && !window.confirm(guestSignOutQuestion(lang))) return;
    if (!isGuestUser(leaving) && readSavedAdvice().length > 0 && !window.confirm(savedSheetsQuestion(lang))) return;

    leavingPhone.current = true;
    const waiting = toast.loading(lang === 'bn' ? 'বের হচ্ছে...' : 'Signing out...');
    try {
      const phone = await import('../services/leavePhone').catch(() => null);
      const allSent = phone ? await phone.sendWhatIsWaiting(leaving.uid) : false;
      if (!allSent && !isGuestUser(leaving) && !window.confirm(unsentSignOutQuestion(lang))) {
        leavingPhone.current = false;
        return;
      }
      await phone?.stopAlerts();
      await logout();
      if (phone) await phone.forgetPerson(leaving.uid, allSent);
      else clearPersonalDeviceData();
      // A fresh page: the photos, chat and answers held in memory go as well.
      window.location.replace('/');
    } catch (error) {
      leavingPhone.current = false;
      console.warn('Sign-out failed', error);
      toast.error(lang === 'bn' ? 'বের হওয়া যায়নি। আবার চেষ্টা করুন।' : 'Could not sign out. Please try again.');
    } finally {
      toast.dismiss(waiting);
    }
  };

  // NOTE: there used to be an `upgradeToPremium()` helper here that PATCHed the
  // caller's own profile to `tier: 'premium'`. The Firestore rules never
  // blocked that write, so every signed-in account could mint itself an
  // unlimited paid tier. Tier changes are now an admin-only operation.

  return (
    <AuthContext.Provider value={{ 
      user, 
      userRole, 
      userProfile, 
      isUserKnown,
      isAuthReady, 
      isAdmin: userRole === 'admin',
      isExpert: userRole === 'expert' || userRole === 'org_admin',
      isGuest: isGuestUser(user),
      signIn: handleGoogle,
      signInAsGuest: handleSignInAsGuest,
      saveGuestAccount: handleSaveGuest,
      signUpWithEmail: handleSignUp,
      loginWithEmail: handleLogin,
      signOut: handleSignOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
};
