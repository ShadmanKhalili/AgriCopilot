/**
 * Correction requests about a farmer's own farm record (Phase 15, item 5):
 * `record_corrections/{id}`. The farmer creates and reads their own; the
 * admin reads all and closes them. Shapes and checks live in
 * `../utils/recordCorrections` (pure, tested); the rules mirror them.
 *
 * Only lazy-loaded screens import this file, so the Firestore SDK stays out
 * of the entry bundle.
 */

import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firestore';
import {
  buildAdminUpdate,
  buildCorrectionDoc,
  parseCorrection,
  sortForAdmin,
  sortNewestFirst,
  type Correction,
  type CorrectionInput,
  type CorrectionStatus,
} from '../utils/recordCorrections';

export type { Correction, CorrectionStatus } from '../utils/recordCorrections';

const COL = 'record_corrections';
const col = () => collection(db, COL);

/** The farmer's own requests, newest first. */
export async function listMyCorrections(uid: string): Promise<Correction[]> {
  // The filter on `uid` lets the rules prove every row is the caller's own.
  const snap = await getDocs(query(col(), where('uid', '==', uid), limit(50)));
  const rows = snap.docs.map((d) => parseCorrection(d.id, d.data({ serverTimestamps: 'estimate' }))).filter((c): c is Correction => c !== null);
  return sortNewestFirst(rows);
}

/**
 * Creates a request. `openCount` is how many open requests the farmer has now
 * (the rules cannot count, so the limit is checked here). Returns the stored
 * item at once plus a `saved` promise: with the offline cache that promise
 * may stay pending until the phone is online again.
 */
export function createCorrection(
  uid: string,
  input: CorrectionInput,
  openCount: number,
): { item: Correction; saved: Promise<void> } {
  const data = buildCorrectionDoc(uid, input, new Date().toISOString(), openCount);
  const ref = doc(col());
  return { item: { ...data, id: ref.id }, saved: setDoc(ref, { ...data, createdAt: serverTimestamp() }) };
}

/** Admin: open requests (all of them, up to 200) plus the 50 most recent overall. */
export async function listCorrectionsForAdmin(): Promise<Correction[]> {
  const [openSnap, recentSnap] = await Promise.all([
    getDocs(query(col(), where('status', '==', 'open'), limit(200))),
    getDocs(query(col(), orderBy('createdAt', 'desc'), limit(50))),
  ]);
  const byId = new Map<string, Correction>();
  for (const d of [...openSnap.docs, ...recentSnap.docs]) {
    const c = parseCorrection(d.id, d.data({ serverTimestamps: 'estimate' }));
    if (c) byId.set(c.id, c);
  }
  return sortForAdmin([...byId.values()]);
}

/** Admin: set the status with a note. Writes only the four fields the rules allow. */
export async function setCorrectionStatus(
  id: string,
  status: CorrectionStatus,
  note: string,
  adminUid: string,
): Promise<Pick<Correction, 'status' | 'adminNote' | 'resolvedAt' | 'resolvedBy'>> {
  const update = buildAdminUpdate(status, note, adminUid, new Date().toISOString());
  await updateDoc(doc(db, COL, id), update);
  return update;
}
