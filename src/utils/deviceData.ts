/**
 * What stays on the phone when someone signs out.
 *
 * Phones are shared. Everything the app keeps in localStorage is removed when a
 * person leaves, except the short list below: the look of the app, public market
 * prices, and the Firebase SDK's own keys. A key that is not listed is removed,
 * so something added later cannot be left behind by accident. No imports on
 * purpose: this must work with no internet.
 */

const KEEP_EXACT: ReadonlySet<string> = new Set([
  'krishi_lang',
  'krishi_theme',
  'krishi_ui_mode',
  'krishi_onboarded',
  'agri.briefing.autoread',
  // Public government prices, the same for everyone.
  'agri.marketBulletin.v1',
  'agri.priceHistory.v1',
  'agri.priceHistory.v2',
  'agri_last_sync_timestamp',
]);
// 'agri.adviceOf.': advice sheets waiting for their owner (savedAdvice.ts), never shown to anybody else.
const KEEP_PREFIX = ['agri_cached_market_', 'firebase', 'firestore', 'anonUsage_', 'anonDate_', 'agri.adviceOf.'];

export const staysOnPhone = (key: string): boolean =>
  KEEP_EXACT.has(key) || KEEP_PREFIX.some((prefix) => key.startsWith(prefix));

/** Remove everything personal from localStorage and sessionStorage. Never throws. */
export const clearPersonalDeviceData = (): void => {
  for (const pick of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const store = pick();
      const keys = Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => k !== null);
      for (const key of keys) if (!staysOnPhone(key)) store.removeItem(key);
    } catch {
      // Storage is blocked: nothing was kept there.
    }
  }
};

/**
 * Sent just before sign-out, so anything waiting for a timer is saved first.
 * A listener adds its work to `detail`: true when it reached the account, false
 * when something of the farmer's is still only on this phone.
 */
export const BEFORE_SIGN_OUT_EVENT = 'krishi-before-sign-out';
export type BeforeSignOutEvent = CustomEvent<Promise<boolean>[]>;
