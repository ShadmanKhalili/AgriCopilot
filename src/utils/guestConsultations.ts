/**
 * A guest account may open at most two expert requests. Firestore rules cannot
 * count documents, so a guest's request must use one of two fixed ids
 * (see `match /consultations` in firestore.rules). Pure, so it can be tested.
 */
export const GUEST_CONSULTATION_LIMIT = 2;
export const GUEST_LIMIT_CODE = 'guest-consultation-limit';

/** The id for a guest's next request, or null when both are used. `existing`: ids of all their requests. */
export const nextGuestConsultationId = (uid: string, existing: readonly string[]): string | null => {
  // Requests made before this limit have random ids; they count too.
  if (existing.length >= GUEST_CONSULTATION_LIMIT) return null;
  return [`${uid}_g1`, `${uid}_g2`].find((id) => !existing.includes(id)) ?? null;
};
