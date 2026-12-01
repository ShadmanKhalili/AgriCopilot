/**
 * Phase 11: the daily briefing on Home (POST /api/briefing).
 *
 * The server writes the briefing; the phone only fetches and shows it. The
 * latest copy is kept in localStorage (per farmer) and the push service worker
 * also drops the one in a push into the 'agri-briefing' cache, so Home still
 * shows the last briefing, with its date, when there is no network.
 *
 * This is not an AI call, so it does not take an aiQueue slot.
 */

import { ensureAiSession, getAppCheckHeader } from '../firebase';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { dhakaDateString } from '../utils/farmTaskDates';
import toBn from '../utils/banglaNum';
import { cleanToday } from './assistant';
import type { AssistantToday } from '../constants/assistant';
import type { Briefing, BriefingLang } from '../../netlify/functions/_shared/briefing-model';

export type { Briefing, BriefingLang };

/** Today's reading as /api/assistant takes it: the weather numbers plus when they were read (ISO). */
export type TodayReading = AssistantToday;

export const BRIEFING_TIMEOUT_MS = 10000;
export const BRIEFING_STORAGE_PREFIX = 'agri.briefing.v1.';
export const BRIEFING_CACHE_NAME = 'agri-briefing';
/** The service worker stores a pushed briefing under this key, one per farmer. */
export const BRIEFING_CACHE_KEY_PREFIX = '/__briefing/u/';
export const briefingCacheKey = (uid: string): string => `${BRIEFING_CACHE_KEY_PREFIX}${encodeURIComponent(uid)}`;
/** The old single shared key. It could hold another farmer's briefing, so it is never read, only deleted. */
export const LEGACY_BRIEFING_CACHE_KEY = '/__briefing/latest';

export type BriefingErrorKind = 'signed-out' | 'offline' | 'auth' | 'server';

export class BriefingError extends Error {
  kind: BriefingErrorKind;
  constructor(kind: BriefingErrorKind, message?: string) {
    super(message ?? `briefing: ${kind}`);
    this.name = 'BriefingError';
    this.kind = kind;
  }
}

export interface LoadBriefingOptions {
  uid: string | null;
  lang: BriefingLang;
  location?: { lat: number; lon: number } | { latitude: number; longitude: number } | null;
  today?: TodayReading | null;
  signal?: AbortSignal;
}

export interface LoadedBriefing {
  briefing: Briefing;
  from: 'server' | 'cache';
}

// ---------------------------------------------------------------------------
// Validation (pure)
// ---------------------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A briefing from the server, the push or the cache, or null when it is not
 * shaped like one. Texts are trimmed; empty lines are dropped and at most 5 kept.
 */
export const parseBriefing = (value: unknown): Briefing | null => {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.date !== 'string' || !DAY.test(v.date)) return null;
  if (v.lang !== 'bn' && v.lang !== 'en') return null;
  if (typeof v.headline !== 'string' || !v.headline.trim() || v.headline.length > 400) return null;
  if (!Array.isArray(v.lines)) return null;
  const lines = v.lines
    .filter((line): line is string => typeof line === 'string' && line.trim().length > 0 && line.length <= 600)
    .map((line) => line.trim())
    .slice(0, 5);
  const out: Briefing = {
    date: v.date,
    lang: v.lang,
    headline: v.headline.trim(),
    lines,
    source: v.source === 'ai' ? 'ai' : 'rules',
    createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
  };
  if (out.source === 'ai' && typeof v.model === 'string') out.model = v.model;
  return out;
};

/** True when the briefing is for the given Dhaka day (default: today in Dhaka). */
export const isTodays = (b: Pick<Briefing, 'date'>, today: string = dhakaDateString()): boolean => b.date === today;

/** The newer of two briefings: later day first, then later creation time. */
const newer = (a: Briefing | null, b: Briefing | null): Briefing | null => {
  if (!a) return b;
  if (!b) return a;
  if (a.date !== b.date) return a.date > b.date ? a : b;
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (Number.isNaN(tb)) return a;
  if (Number.isNaN(ta)) return b;
  return ta >= tb ? a : b;
};

// ---------------------------------------------------------------------------
// Text helpers (pure)
// ---------------------------------------------------------------------------

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "১ ডিসেম্বর" / "1 Dec" for a 'YYYY-MM-DD' day. Empty when the day is not valid. */
export const briefingDateLabel = (date: string, lang: BriefingLang): string => {
  if (!DAY.test(date)) return '';
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return lang === 'bn' ? `${toBn(day)} ${BN_MONTHS[month - 1]}` : `${day} ${EN_MONTHS[month - 1]}`;
};

/** The day before a 'YYYY-MM-DD' day. */
const dayBefore = (date: string): string => {
  const t = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(t) ? '' : new Date(t - 86400000).toISOString().slice(0, 10);
};

const ENDS = /[।.!?]$/;

/** What the phone reads aloud: the headline, then each line, each ending in a full stop. */
export const briefingSpeech = (b: Pick<Briefing, 'headline' | 'lines' | 'lang'>): string =>
  [b.headline, ...b.lines]
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (ENDS.test(part) ? part : `${part}${b.lang === 'bn' ? '।' : '.'}`))
    .join(' ');

/**
 * The small note under the title. "Written from your information" for the AI
 * wording, "Made from the rules" otherwise. A copy kept for offline that is
 * from an earlier day says so, with its date.
 */
export const briefingLabel = (
  b: Pick<Briefing, 'date' | 'source'>,
  from: 'server' | 'cache',
  lang: BriefingLang,
  today: string = dhakaDateString()
): string => {
  const bn = lang === 'bn';
  if (from === 'cache' && !isTodays(b, today)) {
    if (b.date === dayBefore(today)) return bn ? 'গতকালের সারাংশ (অফলাইন)' : 'Yesterday’s briefing (offline)';
    const when = briefingDateLabel(b.date, lang);
    return bn ? `${when}-এর সারাংশ (অফলাইন)` : `Briefing of ${when} (offline)`;
  }
  if (b.source === 'ai') return bn ? 'আপনার তথ্য থেকে লেখা' : 'Written from your information';
  return bn ? 'নিয়ম থেকে তৈরি' : 'Made from the rules';
};

// ---------------------------------------------------------------------------
// The copy kept on the phone
// ---------------------------------------------------------------------------

const storageKey = (uid: string): string => `${BRIEFING_STORAGE_PREFIX}${uid}`;

/** The copy in localStorage for this farmer (sync, so Home can show it at once). */
export const readLocalBriefing = (uid: string | null): Briefing | null => {
  if (!uid) return null;
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(storageKey(uid));
    return raw ? parseBriefing(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

export const saveLocalBriefing = (uid: string, b: Briefing): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey(uid), JSON.stringify(b));
  } catch {
    // Storage is full or blocked; the next visit just loads it again.
  }
};

/** Forget this farmer's copy kept in localStorage. */
const removeLocalBriefing = (uid: string): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(storageKey(uid));
  } catch {
    // Blocked storage: nothing to clear.
  }
};

/**
 * The copy the service worker stored for this farmer when a briefing push
 * arrived. Reads only this farmer's own key; the old shared key is deleted (once
 * is enough) and never read, so another account's briefing cannot show up.
 */
export const readPushedBriefing = async (uid: string | null): Promise<Briefing | null> => {
  if (!uid) return null;
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(BRIEFING_CACHE_NAME);
    try {
      await cache.delete(LEGACY_BRIEFING_CACHE_KEY);
    } catch {
      // Nothing to delete, or the cache is read-only.
    }
    const hit = await cache.match(briefingCacheKey(uid));
    return hit ? parseBriefing(await hit.json()) : null;
  } catch {
    return null;
  }
};

/**
 * On sign-out: drop this farmer's briefing from this phone (localStorage and
 * the push cache), plus the old shared push key. Never throws.
 */
export const clearBriefingCaches = async (uid: string | null): Promise<void> => {
  if (!uid) return;
  removeLocalBriefing(uid);
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(BRIEFING_CACHE_NAME);
    await cache.delete(briefingCacheKey(uid));
    await cache.delete(LEGACY_BRIEFING_CACHE_KEY);
  } catch {
    // The cache is unavailable; the next sign-in only ever reads its own key.
  }
};

/**
 * The newest briefing kept on this phone for the farmer: the localStorage copy
 * or the push cache, whichever is for the later day. When `lang` is given and
 * two copies are for the same day, the one in that language wins. Null when
 * there is none.
 */
export const readCachedBriefing = async (uid: string | null, lang?: BriefingLang): Promise<Briefing | null> => {
  const local = readLocalBriefing(uid);
  const pushed = await readPushedBriefing(uid);
  const best = newer(local, pushed);
  if (!best || !lang || best.lang === lang) return best;
  const sameDay = [local, pushed].find((b) => b && b.date === best.date && b.lang === lang);
  return sameDay ?? best;
};

// ---------------------------------------------------------------------------
// The call
// ---------------------------------------------------------------------------

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

const cleanPlace = (value: LoadBriefingOptions['location']): { lat: number; lon: number } | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const lat = typeof v.lat === 'number' ? v.lat : v.latitude;
  const lon = typeof v.lon === 'number' ? v.lon : v.longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number') return undefined;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { lat, lon };
};

/** Accept the flat reading, or the `{ readingAt, weather }` pair the weather hook hands out. */
const flatReading = (value: unknown): TodayReading | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const flat = v.weather && typeof v.weather === 'object' ? { readingAt: v.readingAt, ...(v.weather as object) } : v;
  return cleanToday(flat);
};

/** The request body: language, the place and today's reading when there are any. */
export const buildBriefingRequest = (
  lang: BriefingLang,
  location?: LoadBriefingOptions['location'],
  today?: unknown
): { lang: BriefingLang; location?: { lat: number; lon: number }; today?: TodayReading } => {
  const body: { lang: BriefingLang; location?: { lat: number; lon: number }; today?: TodayReading } = {
    lang: lang === 'en' ? 'en' : 'bn',
  };
  const place = cleanPlace(location);
  if (place) body.location = place;
  const reading = flatReading(today);
  if (reading) body.today = reading;
  return body;
};

/**
 * Today's briefing. Signed in (a guest has a uid too): asks the server and
 * keeps the answer on the phone. When the server cannot be reached, answers
 * with the newest copy kept on the phone (`from: 'cache'`). Throws a
 * BriefingError when there is nothing at all, and when there is no uid (signed
 * out sends no request). A request cancelled through `signal` rejects with the
 * browser's AbortError.
 */
export async function loadBriefing(opts: LoadBriefingOptions): Promise<LoadedBriefing> {
  const { uid, signal } = opts;
  const lang: BriefingLang = opts.lang === 'en' ? 'en' : 'bn';
  if (!uid) throw new BriefingError('signed-out');

  const fromPhone = async (error: BriefingError): Promise<LoadedBriefing> => {
    const cached = await readCachedBriefing(uid, lang);
    if (!cached) throw error;
    return { briefing: cached, from: 'cache' };
  };

  if (isOffline()) return fromPhone(new BriefingError('offline'));

  let idToken: string;
  try {
    idToken = await ensureAiSession();
  } catch {
    return fromPhone(new BriefingError(isOffline() ? 'offline' : 'auth'));
  }

  let response: Response;
  try {
    response = await fetchWithTimeout('/api/briefing', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        ...(await getAppCheckHeader()),
      },
      body: JSON.stringify(buildBriefingRequest(lang, opts.location, opts.today)),
      timeoutMs: BRIEFING_TIMEOUT_MS,
      retries: 0,
      signal,
    });
  } catch (error) {
    // A cancelled request is the caller's business, not a reason to show an old copy.
    if (signal?.aborted) throw error;
    return fromPhone(new BriefingError(isOffline() ? 'offline' : 'server'));
  }

  if (!response.ok) {
    return fromPhone(new BriefingError(response.status === 401 || response.status === 403 ? 'auth' : 'server'));
  }

  let data: unknown;
  try {
    data = await readJsonWithTimeout<unknown>(response, BRIEFING_TIMEOUT_MS);
  } catch {
    return fromPhone(new BriefingError('server'));
  }
  const d = (data && typeof data === 'object' ? data : {}) as { briefing?: unknown; stored?: unknown };
  const briefing = parseBriefing(d.briefing);
  if (!briefing) return fromPhone(new BriefingError('server'));

  // A rule briefing made on the spot must not replace the morning's AI wording the phone already holds.
  if (d.stored !== true && briefing.source === 'rules') {
    const held = readLocalBriefing(uid);
    if (held && held.source === 'ai' && held.date === briefing.date && held.lang === briefing.lang) {
      return { briefing: held, from: 'cache' };
    }
  }

  saveLocalBriefing(uid, briefing);
  return { briefing, from: 'server' };
}
