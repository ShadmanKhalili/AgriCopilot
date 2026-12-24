/**
 * Server-side proof that our AI really named a disease for this account.
 *
 * A farmer's saved diagnosis (`diagnoses`) is written by the browser, so its
 * disease can be made up. When the AI proxy answers a request that carries a
 * photo, it stores which known diseases that answer names, in
 * `diagnosis_receipts/{uid}__{diseaseKey}`. Only the server can write there (the
 * rules deny every collection they do not mention). An area report needs a
 * receipt as well as the saved diagnosis.
 *
 * This is not a proof that the plant is sick: a photo and a leading question
 * can still make the model name a disease. It makes each fake report cost a
 * real, counted AI call on a real account.
 */

import { AREA_DISEASES } from './area-catalog.ts';
import { AREA_WINDOW_DAYS } from './area-model.ts';
import { firestoreDocumentName } from './service-account.ts';
import type { AdminFetchLike } from './usage-quota.ts';

const COLLECTION = 'diagnosis_receipts';
const DAY_MS = 24 * 60 * 60 * 1000;
/** A slow write must not hold back the farmer's answer for long. */
const WRITE_TIMEOUT_MS = 1_500;
/**
 * Diseases kept from one answer: the ones it names first. A real diagnosis names
 * one and perhaps two look-alikes; asking the AI to list them all must not
 * hand out proof for every disease at once.
 */
const MAX_DISEASES = 3;

const tidy = (value: string): string => value.normalize('NFC').replace(/\\n|\s+/g, ' ').toLowerCase();
const receiptId = (uid: string, diseaseKey: string): string => `${uid.replace(/[^A-Za-z0-9_-]/g, '_')}__${diseaseKey}`;

/** The known diseases the text names (English or Bangla), at most `MAX_DISEASES` names, in the order they appear. */
export const diseaseKeysIn = (text: string): string[] => {
  const hay = tidy(text);
  const at = (name: string): number => (name.length >= 3 ? hay.indexOf(tidy(name)) : -1);
  const found = Object.values(AREA_DISEASES)
    .map((d) => ({ key: d.key, name: tidy(d.en), pos: Math.min(...[at(d.en), at(d.bn)].map((n) => (n < 0 ? Infinity : n))) }))
    .filter((d) => d.pos !== Infinity)
    .sort((a, b) => a.pos - b.pos);
  // The same disease on two crops (late blight of potato and tomato) is one name.
  const names = [...new Set(found.map((d) => d.name))].slice(0, MAX_DISEASES);
  return found.filter((d) => names.includes(d.name)).map((d) => d.key);
};

/** Store a receipt for each disease the answer names. Never throws. */
export const saveDiagnosisReceipts = async (fetcher: AdminFetchLike, uid: string, answer: string): Promise<void> => {
  try {
    const keys = diseaseKeysIn(answer);
    if (keys.length === 0) return;
    const response = await fetcher('/documents:commit', {
      method: 'POST',
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      body: JSON.stringify({
        writes: keys.map((key) => ({
          update: { name: firestoreDocumentName(`${COLLECTION}/${receiptId(uid, key)}`), fields: {} },
          // Clears `area`: a new diagnosis is a new proof.
          updateMask: { fieldPaths: ['area'] },
          updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
        })),
      }),
    });
    if (!response.ok) console.warn(`[diagnosis-receipt] not stored (${response.status}).`);
  } catch {
    console.warn('[diagnosis-receipt] not stored.');
  }
};

/**
 * Use this account's receipt for a report from one area. True when the server
 * recorded the disease for this account in the last 14 days and the receipt was
 * not used for another area: one diagnosis proves one place. The same area again
 * (a retry) is fine. Throws when the database cannot be read or written.
 */
export const claimDiagnosisReceipt = async (
  fetcher: AdminFetchLike,
  uid: string,
  diseaseKey: string,
  areaKey: string,
  now: number = Date.now()
): Promise<boolean> => {
  const id = receiptId(uid, diseaseKey);
  const response = await fetcher(`/documents/${COLLECTION}/${encodeURIComponent(id)}`);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`diagnosis_receipt_${response.status}`);
  const document: any = await response.json();
  const updateTime = String(document?.updateTime ?? '');
  const at = Date.parse(String(document?.fields?.at?.timestampValue ?? updateTime));
  if (!Number.isFinite(at) || now - at > AREA_WINDOW_DAYS * DAY_MS) return false;
  const usedFor = document?.fields?.area?.stringValue;
  if (usedFor) return usedFor === areaKey;
  const claim = await fetcher('/documents:commit', {
    method: 'POST',
    body: JSON.stringify({
      writes: [
        {
          update: { name: firestoreDocumentName(`${COLLECTION}/${id}`), fields: { area: { stringValue: areaKey } } },
          updateMask: { fieldPaths: ['area'] },
          // Refused when another report used it since it was read.
          currentDocument: { updateTime },
        },
      ],
    }),
  });
  if (claim.ok) return true;
  if (claim.status === 400 || claim.status === 409) return false;
  throw new Error(`diagnosis_receipt_${claim.status}`);
};
