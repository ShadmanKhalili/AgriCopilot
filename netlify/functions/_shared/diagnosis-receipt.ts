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
/** Far more than one answer names. */
const MAX_KEYS = 60;

const tidy = (value: string): string => value.normalize('NFC').replace(/\\n|\s+/g, ' ').toLowerCase();
const receiptId = (uid: string, diseaseKey: string): string => `${uid.replace(/[^A-Za-z0-9_-]/g, '_')}__${diseaseKey}`;

/** Every known disease whose English or Bangla name is in the text. */
export const diseaseKeysIn = (text: string): string[] => {
  const hay = tidy(text);
  return Object.values(AREA_DISEASES)
    .filter((d) => [d.en, d.bn].some((name) => name.length >= 3 && hay.includes(tidy(name))))
    .map((d) => d.key)
    .slice(0, MAX_KEYS);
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
          updateMask: { fieldPaths: [] },
          updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
        })),
      }),
    });
    if (!response.ok) console.warn(`[diagnosis-receipt] not stored (${response.status}).`);
  } catch {
    console.warn('[diagnosis-receipt] not stored.');
  }
};

/** True when the server recorded this disease for this account in the last 14 days. Throws when it cannot be read. */
export const hasDiagnosisReceipt = async (
  fetcher: AdminFetchLike,
  uid: string,
  diseaseKey: string,
  now: number = Date.now()
): Promise<boolean> => {
  const response = await fetcher(`/documents/${COLLECTION}/${encodeURIComponent(receiptId(uid, diseaseKey))}`);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`diagnosis_receipt_${response.status}`);
  const document: any = await response.json();
  const at = Date.parse(String(document?.updateTime ?? ''));
  return Number.isFinite(at) && now - at <= AREA_WINDOW_DAYS * DAY_MS;
};
