/** One request to the Department of Agricultural Marketing's site or its file store. */

import { safeFetch } from './safe-url.ts';
import { DAM_INTERMEDIATE_CA } from './dam-certificate.ts';

export const DAM_HOME = 'https://dam.gov.bd/';

/** The government's file store. A link to anywhere else on a page is not followed. */
export const DAM_SHEET_FILE = /^https:\/\/objectstorage\.[\w.-]+\.oraclecloud\d*\.com\/[^?#]+\/office-dam\/[^?#]+\.pdf$/;

/** Ceiling on the response we will buffer from the source. */
export const DAM_MAX_BYTES = 4 * 1024 * 1024;

export const damFetch = async (url: string, timeoutMs: number, signal: AbortSignal): Promise<Response> => {
  const response = await safeFetch(
    url,
    { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AgriCopilot)' }, signal },
    { timeoutMs, maxBytes: DAM_MAX_BYTES, ...(url.startsWith(DAM_HOME) ? { intermediateCa: DAM_INTERMEDIATE_CA } : {}) }
  );
  if (!response.ok) throw new Error(`Price source returned HTTP ${response.status}`);
  return response;
};
