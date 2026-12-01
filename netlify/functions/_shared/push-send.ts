/**
 * Sending phone notifications (web push) from the server.
 *
 * Phones that agreed to notifications are stored in `push_subscriptions`
 * (see firestore.rules). This file finds the right ones, encrypts the message
 * for each (see web-push-crypto.ts) and hands it to the phone's push service.
 *
 * Rules kept here:
 *   - Never throws. A notification is a courtesy; callers carry on without it.
 *   - Never logs an endpoint or a key. Only counts are logged.
 *   - A push service that answers 404 or 410 says the phone has unsubscribed
 *     or the app was removed, so that subscription is deleted.
 *
 * Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT and the service
 * account (FIREBASE_SERVICE_ACCOUNT).
 */

import { adminFetch, fromFirestoreDocument, serviceAccountConfigured } from './service-account.ts';
import { buildPushRequest, readVapidKeys, type VapidKeys } from './web-push-crypto.ts';
import type { Briefing } from './briefing-model.ts';

export interface PushMessage {
  titleBn: string;
  titleEn: string;
  bodyBn: string;
  bodyEn: string;
  /** Path to open when the notification is tapped, e.g. `/#community-radar`. */
  url: string;
  /** Notifications with the same tag replace each other on the phone. */
  tag?: string;
  /**
   * The morning briefing, per language (Phase 11). Each phone gets the one in
   * its own language, which the service worker keeps for offline Home. Left
   * out of a payload that would grow past `MAX_PAYLOAD_BYTES`.
   */
  briefing?: { bn?: Briefing; en?: Briefing };
  /**
   * The uid the briefing belongs to. Sent next to `briefing` so the service
   * worker files it under that account only ('/__briefing/u/<uid>'): on a
   * shared phone, one account never sees another's briefing. A briefing
   * without an owner is not attached at all (the phone could not file it).
   */
  briefingOwner?: string;
}

/**
 * Largest payload sent with a briefing attached. The Web Push limit is about
 * 4 KB after encryption overhead; this keeps a margin.
 */
export const MAX_PAYLOAD_BYTES = 3000;

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/**
 * The JSON a phone receives: title, body, url and tag in the phone's
 * language, plus the briefing in that language and its owner's uid
 * (`briefingOwner`) when there is one, it has an owner, and it fits. The
 * payload is encrypted for that one phone, so the uid is not exposed.
 */
export const pushPayload = (message: PushMessage, lang: 'bn' | 'en'): string => {
  const bn = lang === 'bn';
  const base = {
    title: bn ? message.titleBn : message.titleEn,
    body: bn ? message.bodyBn : message.bodyEn,
    url: message.url,
    tag: message.tag,
  };
  const briefing = message.briefing?.[lang];
  const owner = typeof message.briefingOwner === 'string' ? message.briefingOwner : '';
  if (briefing && owner) {
    const withBriefing = JSON.stringify({ ...base, briefing, briefingOwner: owner });
    if (byteLength(withBriefing) <= MAX_PAYLOAD_BYTES) return withBriefing;
  }
  return JSON.stringify(base);
};

/** Most phones sent to for one area warning. */
export const MAX_SUBSCRIPTIONS_PER_AREA = 5000;
/** Most phones sent to for one farmer. */
export const MAX_SUBSCRIPTIONS_PER_USER = 100;
/** Subscriptions read per Firestore query. */
export const PAGE_SIZE = 300;
/** Phones contacted at the same time. */
const CONCURRENCY = 40;
/** No new phone is started after this long, so the function ends before its own time limit. */
const SEND_BUDGET_MS = 6500;
/** How long one push service may take to answer. */
const PUSH_TIMEOUT_MS = 8000;
/** How long one subscription query may take when the caller gave a deadline. */
const LOOKUP_TIMEOUT_MS = 8000;

/** Options for one send. */
export interface SendOptions {
  /**
   * Epoch ms by which every request of this send has ended (the subscription
   * lookup and each push service call), for callers with their own hard time
   * limit such as the morning briefing job. Without it the usual budgets apply.
   */
  deadline?: number;
}

/** Ms left before `deadline`, at most `cap` (0 when already past); `cap` without a deadline. */
const leftOf = (deadline: number | undefined, cap: number): number =>
  deadline === undefined ? cap : Math.max(0, Math.min(cap, deadline - Date.now()));

/** True when the keys needed to send notifications are set on the server. */
export const pushConfigured = (): boolean => readVapidKeys() !== null && serviceAccountConfigured();

export interface Subscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: 'bn' | 'en';
}

/**
 * The endpoint is written by the phone's owner, so it could be any address.
 * The server only ever calls the browsers' own push services, never an
 * address a user chose (that would let anyone make the server send requests
 * to a site of their choice).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
];

export const isPushServiceEndpoint = (endpoint: string): boolean => {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
};

const toSubscription = (row: any): Subscription | null => {
  const name = row?.document?.name;
  if (typeof name !== 'string') return null;
  const data = fromFirestoreDocument(row.document);
  const { endpoint, p256dh, auth } = data;
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (!isPushServiceEndpoint(endpoint)) return null;
  return {
    id: name.slice(name.lastIndexOf('/') + 1),
    endpoint,
    p256dh,
    auth,
    lang: data.lang === 'en' ? 'en' : 'bn',
  };
};

/**
 * Subscriptions whose `field` equals `value`, read page by page up to `cap`.
 * Pages are ordered by document name, so the cursor for the next page is just
 * the last name seen (no composite index needed). A failed first page gives an
 * empty list; a failed later page keeps what was already read. When the cap
 * cuts the list short, a count (never an endpoint) is logged.
 */
export const findSubscriptions = async (
  field: 'areaKey' | 'uid',
  value: string,
  cap: number = MAX_SUBSCRIPTIONS_PER_AREA,
  deadline?: number
): Promise<Subscription[]> => {
  if (!value) return [];
  const documents: any[] = [];
  let cursor: string | null = null;
  try {
    // One document past the cap is read, only to learn that the list was cut.
    while (documents.length < cap + 1) {
      const asked = Math.min(PAGE_SIZE, cap + 1 - documents.length);
      const lookupMs = deadline === undefined ? undefined : leftOf(deadline, LOOKUP_TIMEOUT_MS);
      if (lookupMs !== undefined && lookupMs < 50) break;
      const response = await adminFetch('/documents:runQuery', {
        method: 'POST',
        ...(lookupMs !== undefined ? { signal: AbortSignal.timeout(lookupMs) } : {}),
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'push_subscriptions' }],
            where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
            orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
            ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: false } } : {}),
            limit: asked,
          },
        }),
      });
      if (!response.ok) {
        console.warn(`[push] subscription lookup failed (${response.status}).`);
        break;
      }
      const rows: any = await response.json();
      // A query with no result still answers with one row that has no document.
      const page = Array.isArray(rows) ? rows.filter((row) => typeof row?.document?.name === 'string') : [];
      documents.push(...page);
      if (page.length < asked) break;
      cursor = page[page.length - 1].document.name as string;
    }
  } catch {
    console.warn('[push] subscription lookup failed.');
  }
  if (documents.length > cap) {
    console.warn(`[push] more than ${cap} subscriptions for one ${field}; only the first ${cap} are sent to.`);
  }
  return documents
    .slice(0, cap)
    .map(toSubscription)
    .filter((item): item is Subscription => item !== null);
};

const deleteSubscription = async (id: string): Promise<void> => {
  try {
    await adminFetch(`/documents/push_subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // The next send will try again.
  }
};

/** Send one notification to one phone. True when the push service accepted it. */
const sendOne = async (
  subscription: Subscription,
  message: PushMessage,
  keys: VapidKeys,
  deadline?: number
): Promise<boolean> => {
  try {
    const timeoutMs = leftOf(deadline, PUSH_TIMEOUT_MS);
    if (timeoutMs < 50) return false;
    const payload = pushPayload(message, subscription.lang);
    const request = buildPushRequest(subscription, payload, keys);
    const response = await fetch(request.url, {
      method: request.init.method,
      headers: request.init.headers,
      body: new Uint8Array(request.init.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404 || response.status === 410) {
      await deleteSubscription(subscription.id);
      return false;
    }
    return response.status >= 200 && response.status < 300;
  } catch {
    return false;
  }
};

const sendToAll = async (subscriptions: Subscription[], message: PushMessage, options: SendOptions = {}): Promise<number> => {
  const keys = readVapidKeys();
  if (!keys || subscriptions.length === 0) return 0;
  let sent = 0;
  let next = 0;
  const startBy = Date.now() + leftOf(options.deadline, SEND_BUDGET_MS);
  const worker = async () => {
    while (next < subscriptions.length && Date.now() < startBy) {
      const subscription = subscriptions[next++];
      if (await sendOne(subscription, message, keys, options.deadline)) sent += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, subscriptions.length) }, worker));
  if (next < subscriptions.length) {
    console.warn(`[push] time budget used up; ${subscriptions.length - next} of ${subscriptions.length} phones were not sent to.`);
  }
  return sent;
};

/**
 * Send a notification to every phone subscribed in one area.
 * Returns how many were sent. Never throws.
 */
export const sendPushToArea = async (areaKey: string, message: PushMessage): Promise<number> => {
  try {
    if (!pushConfigured() || !/^[a-z0-9_]+$/.test(areaKey || '')) return 0;
    return await sendToAll(await findSubscriptions('areaKey', areaKey, MAX_SUBSCRIPTIONS_PER_AREA), message);
  } catch {
    return 0;
  }
};

/**
 * Send a notification to every phone one user subscribed.
 * Returns how many were sent. Never throws.
 */
export const sendPushToUser = async (uid: string, message: PushMessage, options: SendOptions = {}): Promise<number> => {
  try {
    if (!pushConfigured() || !uid) return 0;
    const subscriptions = await findSubscriptions('uid', uid, MAX_SUBSCRIPTIONS_PER_USER, options.deadline);
    return await sendToAll(subscriptions, message, options);
  } catch {
    return 0;
  }
};
