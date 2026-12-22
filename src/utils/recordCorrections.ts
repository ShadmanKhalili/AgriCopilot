/**
 * Correction requests about a farmer's own farm record (Phase 15, item 5).
 * Pure: no Firebase here, so it can be tested on its own. The Firestore
 * reads and writes are in `src/services/recordCorrections.ts`.
 *
 * Document `record_corrections/{id}`; the shape is fixed by firestore.rules:
 *   farmer writes: uid, createdAt, topic, message, status ('open'), refId?
 *   admin writes:  status, adminNote, resolvedAt, resolvedBy (nothing else)
 * Nobody deletes. The rules cannot count documents, so the limit of
 * OPEN_CORRECTION_LIMIT open requests per farmer is checked only here.
 */

export const CORRECTION_TOPICS = ['season', 'sale', 'expense', 'plot', 'score', 'other'] as const;
export type CorrectionTopic = (typeof CORRECTION_TOPICS)[number];

export const CORRECTION_STATUSES = ['open', 'resolved', 'rejected'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export const MESSAGE_MAX = 1000;
export const REF_ID_MAX = 100;
export const ADMIN_NOTE_MAX = 1000;
export const OPEN_CORRECTION_LIMIT = 5;

export interface CorrectionDoc {
  uid: string;
  createdAt: string;
  topic: CorrectionTopic;
  refId?: string;
  message: string;
  status: CorrectionStatus;
  adminNote?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export type Correction = CorrectionDoc & { id: string };

export interface CorrectionInput {
  topic: string;
  refId?: string | null;
  message: string;
}

export type CorrectionError = 'topic' | 'message_empty' | 'message_long' | 'ref_long' | 'too_many_open';

export type ValidationResult =
  | { ok: true; value: { topic: CorrectionTopic; refId?: string; message: string } }
  | { ok: false; error: CorrectionError };

export const isCorrectionTopic = (v: unknown): v is CorrectionTopic =>
  typeof v === 'string' && (CORRECTION_TOPICS as readonly string[]).includes(v);

export const isCorrectionStatus = (v: unknown): v is CorrectionStatus =>
  typeof v === 'string' && (CORRECTION_STATUSES as readonly string[]).includes(v);

/** Counts the farmer's requests still waiting for the office. */
export const countOpen = (items: ReadonlyArray<{ status: string }>): number =>
  items.filter((c) => c.status === 'open').length;

/**
 * Checks what the farmer typed. Trims the message and ref; an empty ref is
 * dropped. `openCount` is how many open requests the farmer already has.
 */
export function validateCorrectionInput(input: CorrectionInput, openCount = 0): ValidationResult {
  if (!isCorrectionTopic(input.topic)) return { ok: false, error: 'topic' };
  // The rules refuse text a spreadsheet would run as a formula (= + - @ first).
  const message = (input.message ?? '').replace(/^[\s=+@-]+/, '').trim();
  if (!message) return { ok: false, error: 'message_empty' };
  if (message.length > MESSAGE_MAX) return { ok: false, error: 'message_long' };
  const refId = (input.refId ?? '').trim();
  if (refId.length > REF_ID_MAX) return { ok: false, error: 'ref_long' };
  if (openCount >= OPEN_CORRECTION_LIMIT) return { ok: false, error: 'too_many_open' };
  return { ok: true, value: refId ? { topic: input.topic, refId, message } : { topic: input.topic, message } };
}

/** The document a farmer creates. Throws on invalid input (callers validate first). */
export function buildCorrectionDoc(uid: string, input: CorrectionInput, nowIso: string, openCount = 0): CorrectionDoc {
  const result = validateCorrectionInput(input, openCount);
  if (result.ok === false) throw new Error(`Invalid correction request: ${result.error}`);
  if (!uid) throw new Error('Invalid correction request: uid');
  const doc: CorrectionDoc = { uid, createdAt: nowIso, topic: result.value.topic, message: result.value.message, status: 'open' };
  if (result.value.refId) doc.refId = result.value.refId;
  return doc;
}

/**
 * The fields an admin writes to close (or reopen) a request. Only the four
 * fields the rules allow; reopening clears nothing but sets status back.
 */
export function buildAdminUpdate(
  status: CorrectionStatus,
  note: string,
  adminUid: string,
  nowIso: string,
): Pick<CorrectionDoc, 'status' | 'adminNote' | 'resolvedAt' | 'resolvedBy'> {
  if (!isCorrectionStatus(status)) throw new Error('Invalid status');
  const adminNote = (note ?? '').trim().slice(0, ADMIN_NOTE_MAX);
  return { status, adminNote, resolvedAt: nowIso, resolvedBy: adminUid.slice(0, 128) };
}

/** Reads a stored document defensively; null when it does not have the expected shape. */
export function parseCorrection(id: string, data: Record<string, unknown> | undefined): Correction | null {
  if (!data) return null;
  const stamp = data.createdAt as { toDate?: () => Date } | string | null | undefined;
  // The server sets the time (a Firestore Timestamp); older requests hold ISO text.
  const createdAt = typeof stamp === 'string' ? stamp : typeof stamp?.toDate === 'function' ? stamp.toDate().toISOString() : null;
  if (typeof data.uid !== 'string' || createdAt === null || typeof data.message !== 'string') return null;
  if (!isCorrectionTopic(data.topic) || !isCorrectionStatus(data.status)) return null;
  const out: Correction = {
    id,
    uid: data.uid,
    createdAt,
    topic: data.topic,
    message: data.message,
    status: data.status,
  };
  if (typeof data.refId === 'string' && data.refId) out.refId = data.refId;
  if (typeof data.adminNote === 'string' && data.adminNote) out.adminNote = data.adminNote;
  if (typeof data.resolvedAt === 'string') out.resolvedAt = data.resolvedAt;
  if (typeof data.resolvedBy === 'string') out.resolvedBy = data.resolvedBy;
  return out;
}

/** Newest first (the farmer's own list). */
export const sortNewestFirst = (items: Correction[]): Correction[] =>
  [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Admin queue: open requests first (oldest waiting first), then closed ones newest first. */
export function sortForAdmin(items: Correction[]): Correction[] {
  return [...items].sort((a, b) => {
    const ao = a.status === 'open' ? 0 : 1;
    const bo = b.status === 'open' ? 0 : 1;
    if (ao !== bo) return ao - bo;
    return ao === 0 ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt);
  });
}

/** The Dhaka calendar day (YYYY-MM-DD) of an ISO timestamp, or '' when unreadable. */
export function dhakaDay(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const TOPIC_LABELS: Record<CorrectionTopic, { bn: string; en: string }> = {
  season: { bn: 'মৌসুম', en: 'Season' },
  sale: { bn: 'বিক্রি', en: 'Sale' },
  expense: { bn: 'খরচ', en: 'Cost' },
  plot: { bn: 'জমি', en: 'Plot' },
  score: { bn: 'রেকর্ড স্কোর', en: 'Record score' },
  other: { bn: 'অন্য কিছু', en: 'Other' },
};

export const STATUS_LABELS: Record<CorrectionStatus, { bn: string; en: string }> = {
  open: { bn: 'অপেক্ষমাণ', en: 'Waiting' },
  resolved: { bn: 'সমাধান হয়েছে', en: 'Resolved' },
  rejected: { bn: 'গ্রহণ করা হয়নি', en: 'Not accepted' },
};

export const ERROR_TEXT: Record<CorrectionError, { bn: string; en: string }> = {
  topic: { bn: 'কোন বিষয়ে আবেদন, তা বেছে নিন।', en: 'Choose what the request is about.' },
  message_empty: { bn: 'কী ভুল হয়েছে, তা লিখুন বা বলুন।', en: 'Say or type what is wrong.' },
  message_long: { bn: 'লেখা ১০০০ অক্ষরের মধ্যে রাখুন।', en: 'Keep the message within 1000 characters.' },
  ref_long: { bn: 'বেছে নেওয়া রেকর্ডটি পড়া যায়নি। আবার বেছে নিন।', en: 'The chosen record could not be read. Choose it again.' },
  too_many_open: {
    bn: 'আপনার ৫টি আবেদন অপেক্ষমাণ আছে। সেগুলোর উত্তর পেলে নতুন আবেদন করুন।',
    en: 'You have 5 requests waiting. Send a new one after they are answered.',
  },
};
