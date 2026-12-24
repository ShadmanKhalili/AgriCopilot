/**
 * The one place where an AI call is paid for, before anything is sent to Gemini.
 *
 * The order matters. The caller's own allowance is written and counted AGAIN
 * first, so a burst of requests sent at the same moment is caught here and takes
 * nothing from anybody else. (A full address or a budget known to be used up is
 * looked at before that, so a refused call does not cost the farmer one.) Only a call that will really be made is counted
 * against its address and, last, against the budget the whole app shares.
 */
import { countGuestAddress, guestAddressFull } from './shared-limit.ts';
import {
  chargeGlobalAiCall,
  countAiUsageToday,
  globalCapKnownReached,
  recordAiUsage,
  type AiUsageKind,
} from './usage-quota.ts';

export interface ChargeInput {
  uid: string;
  isGuest: boolean | undefined;
  idToken: string;
  dayNumber: number;
  kind: AiUsageKind;
  /** The account's daily allowance. */
  limit: number;
  ip: string | null;
}

export type ChargeResult =
  | { ok: true }
  /** `busy`: a count could not be read or written. `limit`: the caller's own allowance is used up. */
  | { ok: false; why: 'busy' | 'address' | 'capacity' }
  | { ok: false; why: 'limit'; used: number };

export const chargeAiCall = async (input: ChargeInput): Promise<ChargeResult> => {
  const { uid, idToken, dayNumber, kind, limit, ip } = input;
  const isGuest = input.isGuest === true;
  // Already known to be used up today: do not take one of the farmer's own calls for nothing.
  if (globalCapKnownReached(isGuest)) return { ok: false, why: 'capacity' };
  if (await guestAddressFull(isGuest, ip)) return { ok: false, why: 'address' };
  if (!(await recordAiUsage(uid, idToken, dayNumber, kind))) return { ok: false, why: 'busy' };
  const used = await countAiUsageToday(uid, idToken, dayNumber);
  if (used === null) return { ok: false, why: 'busy' };
  if (used > limit) return { ok: false, why: 'limit', used };
  const address = await countGuestAddress(isGuest, ip);
  if (address === 'limited') return { ok: false, why: 'address' };
  if (address === 'unavailable') return { ok: false, why: 'busy' };
  const app = await chargeGlobalAiCall(kind, 1, undefined, isGuest);
  return app.ok ? { ok: true } : { ok: false, why: 'capacity' };
};
