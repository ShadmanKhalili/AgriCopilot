import { describe, expect, it } from 'vitest';
import { isAccountTaken, isSignInCancelled, signInErrorText } from './authErrors';

const CODES = [
  'auth/network-request-failed', 'auth/popup-blocked', 'auth/invalid-credential', 'auth/weak-password', 'auth/invalid-email',
  'auth/too-many-requests', 'auth/user-disabled', 'auth/operation-not-allowed', 'auth/email-already-in-use', 'auth/something-new', '',
];

describe('signInErrorText', () => {
  it('never shows the raw English message to a Bangla reader', () => {
    for (const code of CODES) {
      for (const way of ['google', 'guest', 'email'] as const) {
        const text = signInErrorText({ code, message: `Firebase: Error (${code}).` }, 'bn', way);
        expect(text).toMatch(/[\u0980-\u09ff]/);
        expect(text).not.toMatch(/[A-Za-z]/);
      }
    }
    expect(signInErrorText(undefined, 'en')).toBe('Could not sign you in. Please try again.');
  });

  it('knows a closed window and an account that is already used', () => {
    expect(isSignInCancelled({ code: 'auth/popup-closed-by-user' })).toBe(true);
    expect(isSignInCancelled({ code: 'auth/popup-blocked' })).toBe(false);
    expect(isAccountTaken({ code: 'auth/credential-already-in-use' })).toBe(true);
    expect(isAccountTaken(new Error('x'))).toBe(false);
  });
});
