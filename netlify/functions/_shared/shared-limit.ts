/**
 * Hourly limits shared by every server instance.
 *
 * ip-limit.ts counts in one instance's memory, so with N instances the real
 * ceiling is N times the limit. These counts live in Firestore (an atomic
 * increment on the server-only `liveUsage` collection), so they hold however
 * many instances run.
 *
 * Every account already has a daily AI allowance counted in the database. What
 * that cannot stop is one address making many guest accounts, so guest AI calls
 * are also counted per address. The limit is generous because many phones can
 * share one mobile address, and farmers with a real account are never counted.
 * The address is stored only as a keyed hash.
 */

import { addressGroup } from './client-ip.ts';
import { adminFetch, anonymousId, serviceAccountConfigured } from './service-account.ts';
import { COUNTER_TIMEOUT_MS, incrementAdminCounter, liveUsageDocPath, type AdminFetchLike } from './usage-quota.ts';

/** `AI_MAX_GUEST_CALLS_PER_IP_PER_HOUR` (default 300): guest AI calls from one address, all AI endpoints together. */
export const guestCallsPerIpPerHour = (): number => {
  const raw = Number(process.env.AI_MAX_GUEST_CALLS_PER_IP_PER_HOUR);
  return Number.isFinite(raw) && raw > 0 ? Math.min(100_000, Math.trunc(raw)) : 300;
};

const hourField = (scope: string, when: Date): string => `${scope}H${String(when.getUTCHours()).padStart(2, '0')}`;

/** Add 1 to `who`'s count for this UTC hour and return it; null when the database could not be reached. */
export const countThisHour = (
  fetcher: AdminFetchLike,
  who: string,
  scope: string,
  when: Date = new Date()
): Promise<number | null> =>
  incrementAdminCounter(fetcher, liveUsageDocPath(who, when), hourField(scope, when));

const addressId = (ip: string): string => `ip_${anonymousId(`ip:${addressGroup(ip)}`)}`;

/**
 * True when a guest's address has nothing left this hour. It adds nothing, so it can be asked
 * before the farmer's own allowance is used: a call that will be refused must not cost one.
 * A count that cannot be read is not "full"; the real count follows.
 */
export const guestAddressFull = async (isGuest: boolean | undefined, ip: string | null, when: Date = new Date()): Promise<boolean> => {
  if (!isGuest || !ip || !serviceAccountConfigured()) return false;
  try {
    const field = hourField('guestAi', when);
    const response = await adminFetch(`/documents/${liveUsageDocPath(addressId(ip), when)}?mask.fieldPaths=${field}`, {
      signal: AbortSignal.timeout(COUNTER_TIMEOUT_MS),
    });
    if (!response.ok) return false;
    const data: any = await response.json();
    return Number(data?.fields?.[field]?.integerValue ?? 0) >= guestCallsPerIpPerHour();
  } catch {
    return false;
  }
};

export type GuestAddressResult = 'ok' | 'limited' | 'unavailable';

/**
 * Count one AI call by a guest against its address.
 * 'unavailable' (the count could not be read) must be refused: guest accounts
 * are free to make, so for them an unknown count is not a pass. Without a
 * service account there is no shared count at all, and only the in-memory
 * limits apply.
 */
export const countGuestAddress = async (isGuest: boolean | undefined, ip: string | null): Promise<GuestAddressResult> => {
  if (!isGuest || !ip || !serviceAccountConfigured()) return 'ok';
  const count = await countThisHour(adminFetch, addressId(ip), 'guestAi');
  if (count === null) return 'unavailable';
  return count > guestCallsPerIpPerHour() ? 'limited' : 'ok';
};
