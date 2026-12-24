/**
 * How many expert requests one account may open. Firestore rules cannot count
 * documents, so every request uses one of a fixed list of ids: a second write to
 * an id is an update, which the rules refuse (see `match /consultations` in
 * firestore.rules). Without it one account could fill an expert's inbox and
 * push real farmers out of it. Pure, so it can be tested.
 */
export const GUEST_CONSULTATION_LIMIT = 2;
export const GUEST_LIMIT_CODE = 'guest-consultation-limit';

/** For an account that proved who it is. Many years of use for a real farmer. */
export const CONSULTATION_LIMIT = 40;
export const CONSULTATION_LIMIT_CODE = 'consultation-limit';

/** The id for a guest's next request, or null when both are used. `existing`: ids of all their requests. */
export const nextGuestConsultationId = (uid: string, existing: readonly string[]): string | null => {
  // Requests made before this limit have random ids; they count too.
  if (existing.length >= GUEST_CONSULTATION_LIMIT) return null;
  return [`${uid}_g1`, `${uid}_g2`].find((id) => !existing.includes(id)) ?? null;
};

/** The id for a confirmed account's next request (`{uid}_r00` … `_r39`), or null when all are used. */
export const nextConsultationId = (uid: string, existing: readonly string[]): string | null => {
  const used = new Set(existing);
  for (let n = 0; n < CONSULTATION_LIMIT; n++) {
    const id = `${uid}_r${String(n).padStart(2, '0')}`;
    if (!used.has(id)) return id;
  }
  return null;
};

/** An expert application may be sent this many times (a refused one can be sent again). */
export const APPLICATION_LIMIT = 3;
export const nextApplicationId = (uid: string, existing: readonly string[]): string | null =>
  Array.from({ length: APPLICATION_LIMIT }, (_, i) => `${uid}_a${i + 1}`).find((id) => !existing.includes(id)) ?? null;
