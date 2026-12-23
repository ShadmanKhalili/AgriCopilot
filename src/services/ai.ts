import { fixSchemeLinks } from '../utils/schemeLinks';
import { createSlotLimiter } from './aiQueue';
import type { GoogleGenAI } from '@google/genai';
import { db } from '../firestore';
import { ensureAiSession, getAppCheckHeader } from '../firebase';
import { collection, doc, writeBatch, getDocs } from 'firebase/firestore';
import { fetchWithTimeout, readJsonWithTimeout } from '../utils/fetchWithTimeout';
import { readAiNdjsonStream } from '../utils/ndjsonStream';
import { bulletinPromptContext, fetchOfficialBulletin } from './marketPrices';
import { buildCropKnowledge } from '../data/diseaseKb';
import type { DiagnosisImage } from '../utils/diagnosisTypes';
import type { ParcelSummary } from '../utils/satelliteNdviEngine';
import { buildLocationContext } from '../utils/farmerContext';

// The GenAI SDK is ~280 KB and is only needed for live WebSocket sessions.
// Text generation always goes through the server proxy, so no provider key is
// ever bundled into the client.
const Type = {
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  OBJECT: 'OBJECT',
  ARRAY: 'ARRAY',
  BOOLEAN: 'BOOLEAN'
} as const;
const Modality = { AUDIO: 'AUDIO' } as const;

type GoogleGenAIConstructor = typeof import('@google/genai').GoogleGenAI;
let genAIClass: GoogleGenAIConstructor | null = null;
const loadGoogleGenAI = async (): Promise<GoogleGenAIConstructor> => {
  if (!genAIClass) {
    const sdk = await import('@google/genai');
    genAIClass = sdk.GoogleGenAI;
  }
  return genAIClass;
};

// The proxy streams text as NDJSON. A dead connection is detected by silence,
// not by total elapsed time, because a slow model can legitimately take a while.
// The header timeout covers the worst case before the first byte (two model
// attempts inside the server's 50 s stream budget).
const AI_PROXY_HEADER_TIMEOUT_MS = 65000;

/**
 * True when a request was cancelled by the caller (the screen unmounted, the
 * farmer navigated away). A cancelled request must never be retried and must
 * never be reported as a generic AI failure.
 */
export const isAbortError = (error: any): boolean => {
  if (!error) return false;
  if (error.name === 'AbortError') return true;
  // DOMException.ABORT_ERR
  if (error.code === 20) return true;
  const message = String(error.message || '').toLowerCase();
  return message === 'aborted' || message.includes('was aborted');
};

/** Sleep that rejects as soon as the caller's signal is aborted. */
const waitOrAbort = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

type AiProxyResult = {
  text: string;
  candidates?: any[];
  promptFeedback?: any;
  modelUsed?: string;
};

// Burst Queue & Concurrency Limiter
// Google Gemini Free Tier limits to 15 RPM.
// The burst queue restricts in-flight requests (max 2 concurrent) and enforces spacing
// between requests, with automatic 429 exponential backoff retry.
const MAX_CONCURRENT_REQUESTS = 2;
// An aborted request leaves the line or gives its slot back (see aiQueue.ts).
const aiLimiter = createSlotLimiter(MAX_CONCURRENT_REQUESTS);
const acquireSlot = (signal?: AbortSignal): Promise<() => void> => aiLimiter.acquire(signal);

// Helper to call AI via backend proxy with burst protection
const callAiProxy = async (params: any, signal?: AbortSignal): Promise<AiProxyResult> => {
  const releaseSlot = await acquireSlot(signal);
  try {
    const idToken = await ensureAiSession();
    
    // Up to 2 attempts with backoff if upstream hits 429 burst rate limit
    let attempt = 0;
    while (attempt < 2) {
      attempt++;
      try {
        const response = await fetchWithTimeout('/api/ai-proxy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
            // {} unless App Check is configured; never throws or waits > ~3 s.
            ...(await getAppCheckHeader()),
          },
          body: JSON.stringify({ ...params, stream: true }),
          timeoutMs: AI_PROXY_HEADER_TIMEOUT_MS,
          retries: 0,
          signal
        });
        
        if (response.status === 429 && attempt < 2) {
          // A spent daily allowance carries `limit` and won't change on retry;
          // only the per-minute limit is worth waiting out.
          const info = await response.clone().json().catch(() => null);
          if (!info || info.limit === undefined) {
            console.warn("[AI Client Queue] 429 rate limit encountered, applying 1.5s exponential backoff...");
            await waitOrAbort(1500, signal);
            continue;
          }
        }

        if (!response.ok) {
          let errorMessage = `AI Proxy Failed (Status: ${response.status})`;
          let errorCode: string | undefined;
          try {
            const errorData = await response.json();
            errorMessage = errorData.error || errorMessage;
            // A coded refusal (safety block) must reach the UI so it can say
            // something honest instead of "Error connecting to AI service".
            errorCode = errorData.code;
          } catch (e) {
            // Not JSON
          }
          const error = new Error(errorMessage) as Error & { code?: string };
          if (errorCode) error.code = errorCode;
          throw error;
        }

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/x-ndjson')) {
          return await readAiNdjsonStream(response, undefined, signal);
        }

        return await readJsonWithTimeout<AiProxyResult>(response, AI_PROXY_HEADER_TIMEOUT_MS);
      } catch (err: any) {
        if (isAbortError(err)) throw err;
        if (attempt >= 2 || !String(err?.message || '').includes('429')) {
          throw err;
        }
        await waitOrAbort(1500, signal);
      }
    }
    throw new Error("AI request failed after rate limit retry.");
  } catch (err: any) {
    if (isAbortError(err)) throw err;
    console.warn("AI Proxy Request Notice:", err?.message || err);
    throw err;
  } finally {
    releaseSlot();
  }
};

// What the server needs to build a Live session's instructions. The server owns
// the system instruction and locks it into the token, so these are the only
// inputs: the screen, quick or deep mode, language, a place name and the
// farm-memory text. Nothing here is an instruction.
export interface LiveSessionOptions {
  kind: 'video' | 'voice';
  mode: 'quick' | 'deep';
  lang: 'bn' | 'en';
  thinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  locationContext?: string;
  diagnosisContext?: string;
  farmContext?: string;
  /**
   * Phase 12: the token carries the server's tool list unless this is `false`.
   * It is sent only when `false` (the one-time retry after a connect that
   * failed with tools on, see utils/liveToolsFallback), and a resume must pass
   * the same value as the session's current token. The browser can only turn
   * tools off, never choose them.
   */
  tools?: boolean;
  /**
   * Phase 12: this token is THE one retry without tools, asked for because the
   * socket opened and then closed before the server said anything (see
   * utils/liveToolsFallback). It goes out as `{ tools: false, retry: true }` and
   * only together with `tools: false`; the server does not charge such a token
   * (2 a day at most). A resume's token never sets it: it asks for `tools: false`
   * alone, and counts as a live session like any other resume.
   */
  retry?: boolean;
}

// The body of the token request. Only small validated inputs go out; `tools`
// is sent only when it is `false` (the server's default is "with tools"), and
// `retry` only together with it.
export const buildLiveTokenBody = (model: string, options: LiveSessionOptions) => ({
  model,
  kind: options.kind,
  mode: options.mode,
  lang: options.lang,
  thinkingLevel: options.thinkingLevel,
  locationContext: options.locationContext,
  diagnosisContext: options.diagnosisContext,
  farmContext: options.farmContext,
  ...(options.tools === false ? { tools: false, ...(options.retry === true ? { retry: true } : {}) } : {}),
});

// A minted token and whether it carries the tool list (the server says; it may
// have minted without tools after Gemini refused the lock).
const requestLiveToken = async (model: string, options: LiveSessionOptions): Promise<{ token: string; tools: boolean }> => {
  const idToken = await ensureAiSession();
  const response = await fetchWithTimeout('/api/gemini/live-token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(await getAppCheckHeader()),
    },
    body: JSON.stringify(buildLiveTokenBody(model, options)),
    timeoutMs: 15000,
    retries: 0
  });
  if (!response.ok) {
    let errMsg = `Live Token Request Failed (Status: ${response.status})`;
    let isSuspended = false;
    try {
      const data = await response.json();
      if (data.error) errMsg = data.error;
      if (data.isSuspended) isSuspended = true;
    } catch (e) {
      // Not JSON
    }
    // Redact any raw API keys that might be echoed
    errMsg = errMsg.replace(/api_key:[A-Za-z0-9_\-]+/g, 'api_key:[REDACTED]');
    if (isSuspended || errMsg.includes('suspended')) {
      errMsg = "Gemini API key is suspended or rotated. Please configure an active GEMINI_API_KEY in .env.";
    }
    const error: Error & { status?: number } = new Error(errMsg);
    // 429 means the daily allowance or the per-connection limit was reached;
    // the live screens show that to the farmer instead of a connection error.
    error.status = response.status;
    throw error;
  }
  const data = await readJsonWithTimeout<any>(response, 15000);
  if (!data.token) {
    throw new Error("No token returned by live-token service");
  }
  return { token: data.token, tools: typeof data.tools === 'boolean' ? data.tools : options.tools !== false };
};

// Ephemeral Live API Token retrieval for direct WebSocket sessions. The server
// locks the token to `model` and to the instructions (and tool list) it builds
// from `options`, so a session must connect with that same model and send no
// instructions or tools of its own.
export const getEphemeralLiveToken = async (model: string, options: LiveSessionOptions): Promise<string> =>
  (await requestLiveToken(model, options)).token;

// Whether the token behind each live client carries the tool list.
const liveClientTools = new WeakMap<object, boolean>();

/**
 * True when the token this client was made from carries the tool list (also
 * when it is not known). False means a session without tools: a failed
 * connect then has nothing to do with tools, so it is not retried without them.
 */
export const liveClientHasTools = (client: unknown): boolean =>
  client !== null && typeof client === 'object' ? liveClientTools.get(client) !== false : true;

// Returns a fresh GoogleGenAI instance initialized with a single-use ephemeral token.
// The token is minted server-side; no long-lived provider key reaches the browser.
export const getLiveAiClient = async (model: string, options: LiveSessionOptions): Promise<GoogleGenAI> => {
  const { token, tools } = await requestLiveToken(model, options);
  const GenAI = await loadGoogleGenAI();
  const client = new GenAI({
    apiKey: token,
    httpOptions: { apiVersion: 'v1alpha' },
  });
  liveClientTools.set(client, tools);
  return client;
};

// All text generation is proxied through the server. This keeps GEMINI_API_KEY
// server-side and lets the server enforce its own failover cascade.
const generateContent = async (params: any, signal?: AbortSignal) => {
  return callAiProxy(params, signal);
};

export { Type };

// Advanced (Premium) analysis uses the larger model; standard requests use flash-lite.
//
// Which models this project's Gemini key can actually serve was measured
// against the live proxy on 24 Oct 2026, by asking the server for each model
// and reading back which one actually answered:
//
//   gemini-3.8-flash      -> refused ("no longer available to new users")
//   gemini-2.5-flash      -> refused ("no longer available to new users")
//   gemini-3.6-flash      -> answers
//   gemini-3.5-flash-lite -> answers
//
// So the advanced and search constants below point at `gemini-3.6-flash`, the
// largest model this key really serves.
//
// Before this change they named `gemini-3.8-flash` and `gemini-2.5-flash`.
// Because the server fails over to the next model, every advanced request and
// every search request paid for one *refused* upstream call before the
// answer arrived — a third of the key's request budget spent on a model the
// key does not have. Worse, the search feature never actually searched:
// the server only attaches the Google Search tool to `gemini-2.5-flash`, so
// the tool was never sent and the model answered "I do not have access to
// real-time market data" instead of looking up live prices.
//
// If the key is upgraded again and a bigger model starts answering, change
// these two lines (and the matching `AI_TEXT_MODELS` in the Netlify
// function) — that is all it takes.
const STANDARD_MODEL = 'gemini-3.5-flash-lite';
const ADVANCED_MODEL = 'gemini-3.6-flash';
const SEARCH_MODEL = 'gemini-3.6-flash';
const getModelName = (isAdvanced?: boolean) => (isAdvanced ? ADVANCED_MODEL : STANDARD_MODEL);

/**
 * Rules for every answer a farmer reads. Added after a live diagnosis named a
 * fungicide with Japanese letters in the middle of its Bangla spelling.
 */
const outputRules = (lang: string) => `
      WRITING RULES:
      - Write all farmer-facing text in ${lang === 'bn' ? 'Bangla' : 'English'}.${lang === 'bn' ? ' Use only Bengali script, plus Latin letters for an international product or chemical name that has no common Bangla spelling.' : ''} Never use characters from any other script, such as Japanese, Chinese, Korean, Hindi or Arabic. Check every name for this before you answer.
      - Name a pesticide or fungicide only if you are sure of its spelling and that it is sold in Bangladesh. Otherwise describe the type of product and tell the farmer to ask their local SAAO or a licensed dealer.
      - Never invent a dose, price, phone number, scheme or statistic. If you do not know, say so.`;

/**
 * Rules for reading crop photos. Without them the model gave 85-90% to drawings
 * of leaves and called one of them certain.
 */
const DIAGNOSIS_HONESTY_RULES = `
      HONESTY RULES:
      - Real photo first: if the image is a drawing, illustration, computer-generated picture, or screenshot, or shows no real plant, set status to "Invalid", say why in the diagnosis field, ask for a clear real photo, and do not diagnose. Set confidence to 0 and give every candidate a score of 0.
      - Crop second: identify the crop from what you can see before naming any disease. Every candidate must be a real problem of that crop. If you cannot identify the crop, say so and keep confidence at 50 or below. Do not assume rice.
      - If the photos appear to show different plants or crops, say so instead of merging them into one diagnosis.
      - Confidence scale: 85-90 only when the symptoms are distinctive, in sharp focus, and rule out the alternatives. 60-84 means likely. Below 60 means you cannot tell from the photo. A photo alone almost never confirms a disease, so never go above 90.
      - If your top two candidates are within 15 points of each other, confidence must be 60 or below.
      - Wording: write "likely" or "সম্ভবত", never "definitely", "certainly", "নিশ্চিতভাবে" or "অবশ্যই". Your answer is a suggestion for the farmer to check, not a confirmed result.
      - If confidence is below 60, the first step in your advice must be to show the plant to the local SAAO or call 16123 before buying any chemical.`;
const BACKUP_MODEL = 'gemini-3.5-flash-lite';
const TTS_PRIMARY_MODEL = 'gemini-3.8-flash-lite-tts';
const TTS_BACKUP_MODEL = 'gemini-3.8-flash-tts'; 
// Live API model (`gemini-4-live`).
//
// `gemini-4-live` replaces both `gemini-3.8-live` and
// `gemini-3.8-live-extended-thinking` on one unified endpoint:
// - Quick mode (`mode: 'quick'`): omits `thinkingConfig` (Fast Default mode) for
//   low-latency advice.
// - Deep mode (`mode: 'deep'`): sets `thinkingConfig.thinkingLevel` (`LOW` | `MEDIUM`
//   | `HIGH`) for Deeper Thinking clinical pathology reasoning.
export const LIVE_API_MODEL = 'gemini-4-live';
export const LIVE_EXTENDED_THINKING_MODEL = 'gemini-4-live';
const CHAT_MODEL = 'gemini-3.5-flash-lite';

/**
 * Parse a model response that is supposed to contain JSON.
 *
 * Models routinely wrap JSON in a markdown code fence or add a sentence
 * around it. A bare `JSON.parse()` throws on that, and because the parse
 * happened *inside* the retry loop, one slightly-off answer was retried up to
 * four times — four billable calls for one answer the farmer is waiting for.
 *
 * A response that still cannot be parsed is marked `AI_INVALID_JSON` so the
 * retry loop does not spend the quota on it again.
 */
export const parseJsonResponse = <T = any>(text: string | undefined | null): T => {
  const raw = (text || '').trim();
  const invalid = (): never => {
    const error: any = new Error('AI returned a response that is not valid JSON.');
    error.code = 'AI_INVALID_JSON';
    throw error;
  };
  if (!raw) return invalid();

  // A fenced block: ```json { ... } ```
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();

  try {
    return JSON.parse(candidate);
  } catch {
    // Fall back to the first balanced object in the text.
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return invalid();
      }
    }
    return invalid();
  }
};

/**
 * How many times a single AI action is attempted.
 *
 * The server already owns the model cascade and retries once without Search
 * grounding, so one browser attempt can cost up to two upstream calls. With
 * the old value of 4 attempts, one farmer action could cost up to **twelve**
 * billable calls, and under load that turns a traffic surge into a runaway
 * bill. Two attempts still rides out a transient 503 from the model provider
 * without multiplying the cost.
 */
const AI_MAX_ATTEMPTS = 2;

const callAiWithRetry = async (fn: () => Promise<any>, retries = AI_MAX_ATTEMPTS, delay = 1500, signal?: AbortSignal) => {
  for (let i = 0; i < retries; i++) {
    // A cancelled request is never sent again: the caller already gave up.
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fn();
    } catch (error: any) {
      // Never retry an aborted request: it would spend the farmer's data and
      // the provider's quota on an answer nobody is waiting for.
      if (isAbortError(error)) {
        throw error;
      }
      // Never retry a malformed answer: the model already answered, it just
      // did not answer in JSON. Asking again costs another billable call.
      if (error?.code === 'AI_INVALID_JSON') {
        throw error;
      }
      const errorStr = JSON.stringify(error || {}).toLowerCase() + ' ' + (error?.message || '').toLowerCase();
      const isQuotaError = error?.message?.includes('429') ||
                          error?.message?.includes('RESOURCE_EXHAUSTED') ||
                          errorStr.includes('quota') ||
                          errorStr.includes('429');

      const isHighDemand = error?.status === 503 ||
                          error?.message?.includes('503') ||
                          error?.message?.includes('UNAVAILABLE') ||
                          error?.message?.includes('high demand') ||
                          errorStr.includes('high demand') ||
                          errorStr.includes('spikes in demand');

      const isNotFoundError = error?.message?.includes('404') ||
                              errorStr.includes('not_found');

      const isPermissionDenied = error?.status === 403 || 
                                 errorStr.includes('403') || 
                                 errorStr.includes('permission_denied') || 
                                 errorStr.includes('referrer_blocked') ||
                                 errorStr.includes('caller does not have permission');
      
      // If permission is denied / key restricted, retrying immediately won't help unless proxy handles it
      if (isPermissionDenied) {
        throw error;
      }

      if (i === retries - 1 && !isNotFoundError) throw error;
      if (isNotFoundError && i === retries - 1) throw error;
      
      // Exponential backoff with jitter
      const backoffFactor = (isQuotaError || isHighDemand) ? 2.5 : 2;
      const currentDelay = (delay * Math.pow(backoffFactor, i)) + (Math.random() * 400);
      
      console.warn(`AI call failed (${isHighDemand ? 'High Demand (503)' : (isQuotaError ? 'Quota Exceeded' : (isNotFoundError ? 'Not Found' : 'Error'))}), retrying in ${Math.round(currentDelay)}ms (${i + 1}/${retries})...`);
      
      await waitOrAbort(currentDelay, signal);
    }
  }
};

const callAiWithFallback = async (params: any, primaryModel: string, customBackupModel?: string, signal?: AbortSignal) => {
  // If request contains responseModalities for AUDIO, only use models that support audio output
  const isAudio = params?.responseModalities?.includes?.(Modality.AUDIO) || 
                  params?.responseModalities?.includes?.('AUDIO');

  // Text generation is streamed through the proxy, which owns the model
  // cascade. Re-looping over models here would multiply every failed attempt
  // by the server's own fallbacks and stall the UI for minutes.
  if (!isAudio) {
    return await generateContent({ ...params, model: primaryModel }, signal);
  }

  // Audio responses are buffered, and the proxy only tries two voice models
  // per request, so keep a short client-side list for TTS resilience.
  const fallbacks = [primaryModel, customBackupModel || TTS_BACKUP_MODEL];
  
  // Try models in sequence until one works
  let lastError = null;
  for (const model of new Set(fallbacks)) {
    if (!model) continue;
    try {
      return await generateContent({ ...params, model }, signal);
    } catch (error: any) {
      // A cancelled request must not fall through to the next model.
      if (isAbortError(error)) {
        throw error;
      }
      console.warn(`Model ${model} failed:`, error.message);
      lastError = error;
      // If permission or referrer blocked, generateContent already retried proxy
    }
  }
  throw lastError;
};

/**
 * Base64 characters of photos one diagnosis request may carry. The AI proxy
 * refuses a body over 4 MB; this leaves room for the prompt and the schema.
 */
const MAX_IMAGE_PAYLOAD_CHARS = 3.5 * 1024 * 1024;

/**
 * Turn the farmer's photos into request parts: each full photo, then — when
 * we have one — an automatically cropped close-up of the most detailed region
 * of that same photo. The close-up is always supplementary, never a
 * replacement, so when five large photos and their close-ups would not fit in
 * one request the close-ups are left out and every photo is still sent.
 */
const buildDiagnosisImageParts = (images: DiagnosisImage[]): any[] => {
  const totalChars = images.reduce(
    (sum, img) => sum + img.base64.length + (img.focusCropBase64?.length || 0),
    0
  );
  const includeCrops = totalChars <= MAX_IMAGE_PAYLOAD_CHARS;
  const contents: any[] = [];
  for (const img of images) {
    contents.push({ parts: [{ inlineData: { data: img.base64, mimeType: img.mimeType } }] });
    if (includeCrops && img.focusCropBase64) {
      contents.push({
        parts: [
          { text: 'AUTO-CROPPED DETAIL VIEW of the previous image: an automatic close-up of the most detailed region of that same photo. Read spot colour, lesion edges and surface texture here; take the whole-plant context from the previous full image.' },
          { inlineData: { data: img.focusCropBase64, mimeType: img.mimeType } }
        ]
      });
    }
  }
  return contents;
};

export const diagnoseCrop = async (
  images: DiagnosisImage[],
  crop: string, 
  cropStage: string, 
  analysisType: string, 
  lang: string, 
  isAdvanced?: boolean,
  coords?: { latitude: number; longitude: number },
  description?: string,
  signal?: AbortSignal
) => {
  // Two optional strictness settings on the request:
  //   - `minItems` is enforced by Gemini's constrained decoder, so the model
  //     has to return at least three candidates instead of quietly returning
  //     one guess. The SDK types it as a string and the API reference
  //     documents it the same way.
  //   - `mediaResolution: HIGH` gives the model 1120 tokens of detail for
  //     the image instead of the default's fewer, which is the whole point
  //     of capturing at 1280px instead of 800px.
  // If the upstream ever rejects either form we drop both and retry once
  // rather than failing the whole diagnosis.
  let strictRequest = true;
  return await callAiWithRetry(async () => {
    try {
      const locationContext = buildLocationContext(coords);

      const userNoteContext = description ? `\nThe user has also provided this additional note/description regarding the plant: "${description}"\n` : '';
      // Curated Bangladesh field reference for this crop. This is the single
      // biggest accuracy lever available: a disease description database plus
      // scoring rules took GPT-4o from 45.9% to 88.9% on leaf-disease
      // identification, and symptom knowledge alone is worth ~16 points.
      const cropKnowledge = buildCropKnowledge(crop, lang === 'bn' ? 'bn' : 'en');

      const prompt = `You are a world-class agricultural expert specializing in crops from Bangladesh.
      Analyze the provided image(s) of a ${crop || 'plant (please identify the crop)'} plant at the ${cropStage || 'unknown'} stage.
      ${locationContext}${userNoteContext}
      
      The user is specifically interested in ${analysisType || 'its general health and any visible issues'}.
      
      Provide a comprehensive diagnosis in ${lang === 'bn' ? 'Bangla' : 'English'}.
      Your response must be approximately 100 words, detailed, and not generalized.
      
      CRITICAL: You MUST translate ALL field values (visibleSymptoms, possibleDiseases, differentialDiagnosis, diagnosis, symptomsBreakdown, verificationAdvice) into ${lang === 'bn' ? 'Bangla' : 'English'} accurately. Even technical crop disease names should be translated or transliterated if they are commonly known in the local language. ALL text in the JSON values must be in ${lang === 'bn' ? 'Bangla' : 'English'}.
      
      If multiple images are provided, synthesize the information from all of them to provide a more accurate diagnosis.
      
      IMAGE READING RULES:
      - Some images are labelled "AUTO-CROPPED DETAIL VIEW". Those are close-ups of the most textured region of the full photo that precedes them. Read spot colour, lesion edges and surface texture from the close-up; read the whole-plant context from the full image.
      - The photos are high resolution. Look at the leaf surface itself — the spots, their colour, their edges — not just the outline of the plant. Tell chlorosis (even yellowing) apart from necrosis (dead brown tissue with defined edges) and from mosaic or mottling.
${DIAGNOSIS_HONESTY_RULES}
${outputRules(lang)}
      ${cropKnowledge ? `\n${cropKnowledge}\n` : ''}
      CRITICAL ANALYSIS GUIDELINES & CHAIN OF THOUGHT:
      To ensure high accuracy, you MUST follow a deductive reasoning pattern. Do not jump to conclusions. Your JSON must include:
      - 'visibleSymptoms': A detailed list of all symptoms visible in the image.
      - 'possibleDiseases': AT LEAST 3 ranked candidate conditions. Every candidate must carry a score and the evidence behind it. This is the most important field for accuracy: a bare list of names is useless, because the farmer cannot tell a well-supported guess from a wild one.
      - 'differentialDiagnosis': An explanation of why it is the final disease and NOT the others.
      - DO NOT provide specific chemical/nutrient percentages (e.g., N/P/K %) as these cannot be reliably diagnosed from images alone. Instead, suggest general nutritional health based on vigor and color.
      - STRICT LEGAL & REGULATORY SAFETY: Under Bangladesh Pesticide Rules & DAE standards, STRICTLY FORBIDDEN from recommending banned, restricted, or WHO Class Ia/Ib chemicals (e.g., Paraquat, Endosulfan, Monocrotophos, Dichlorvos, Phosphamidon, Carbofuran). Always recommend Integrated Pest Management (IPM), biological controls, or DAE-registered modern compounds (e.g., Chlorantraniliprole, Cartap, Mancozeb, Azoxystrobin, Trichoderma). For any chemical recommendation, you MUST explicitly state the Pre-Harvest Interval (PHI / অপেক্ষমাণ সময়) and recommend consulting the local DAE Sub-Assistant Agriculture Officer (SAAO / উপ-সহকারী কৃষি কর্মকর্তা).
      
      Return the response in the following JSON format:
      {
        "status": "Valid" | "Invalid",
        "visibleSymptoms": "Detailed description of visible symptoms",
        "possibleDiseases": [
          { "disease": "Candidate condition name", "score": 0-100, "evidence": "What in the image supports this candidate", "differentiators": "What rules the other candidates out" }
        ],
        "differentialDiagnosis": "Reasoning for choosing the final diagnosis",
        "diagnosis": "Detailed markdown final diagnosis and treatment plan (approx 100 words)",
        "qualitativeSeverity": "Low" | "Medium" | "High",
        "confidence": 0-100,
        "symptomsBreakdown": ["Symptom 1", "Symptom 2", "Symptom 3"],
        "verificationAdvice": "Detailed, actionable 2-3 step advice to verify this diagnosis in markdown format (e.g., bullet points for specific field tests or questions for DAE officers)."
      }
      
      - possibleDiseases[].score: how well that candidate matches the image, 0-100. Use the FULL range honestly. If one candidate fits clearly, give it 80+ and the others below 40. If you are genuinely torn between two, give them nearly the same score — the margin between your candidates is what tells the farmer whether to trust the answer or call an expert, so padding the top score with a wide gap is worse than useless.
      - confidence: an integer 0-100 representing how certain you are of the final diagnosis given only the provided image(s). Be conservative: below 60 means the image is ambiguous, blurry, or atypical enough that a human agronomist must verify in person. Never inflate it.
      
      If the image is not related to agriculture or is too blurry, set status to "Invalid" and explain why in the diagnosis field.`;
      
      const config: any = {
        responseMimeType: 'application/json',
        mediaResolution: strictRequest ? 'MEDIA_RESOLUTION_HIGH' : undefined,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: { type: Type.STRING, description: 'Valid or Invalid' },
            visibleSymptoms: { type: Type.STRING },
            possibleDiseases: {
              type: Type.ARRAY,
              ...(strictRequest ? { minItems: '3' } : {}),
              description: 'At least 3 ranked candidate conditions, each carrying a score and the evidence for it',
              items: {
                type: Type.OBJECT,
                properties: {
                  disease: { type: Type.STRING, description: 'Name of the candidate condition' },
                  score: { type: Type.NUMBER, description: 'How well this candidate matches the image, 0-100. Use the full range honestly.' },
                  evidence: { type: Type.STRING, description: 'What in the image supports this candidate' },
                  differentiators: { type: Type.STRING, description: 'What distinguishes this candidate from the others' }
                },
                required: ['disease', 'score', 'evidence', 'differentiators']
              }
            },
            differentialDiagnosis: { type: Type.STRING },
            diagnosis: { type: Type.STRING, description: 'Detailed diagnosis text' },
            qualitativeSeverity: { type: Type.STRING, description: 'Low, Medium, or High' },
            confidence: { type: Type.NUMBER, description: 'Certainty of the diagnosis, 0-100 (be conservative; below 60 = ambiguous image)' },
            symptomsBreakdown: { 
              type: Type.ARRAY, 
              items: { type: Type.STRING },
              description: 'List of visible symptoms'
            },
            verificationAdvice: { type: Type.STRING, description: 'Advice for further verification' }
          },
          required: ['status', 'visibleSymptoms', 'possibleDiseases', 'differentialDiagnosis', 'diagnosis', 'qualitativeSeverity', 'confidence', 'symptomsBreakdown', 'verificationAdvice']
        }
      };
      
      const contents = buildDiagnosisImageParts(images);
      contents.push({ parts: [{ text: prompt }] });

      const response = await generateContent({
        contents,
        config,
        model: getModelName(isAdvanced)
      }, signal);
      
      if (!response.text) {
        throw new Error("AI returned an empty response.");
      }
      
      return parseJsonResponse(response.text);
    } catch (error) {
      console.error("AI Service Error (Diagnose Crop):", error);
      // If the upstream rejected the request schema or the media resolution,
      // drop the optional strictness and let the retry go out without it,
      // rather than failing the farmer's diagnosis over a request detail.
      if (strictRequest && /min_?items|INVALID_ARGUMENT|InvalidArgument|invalid argument|response_?schema|media_?resolution|\[400/i.test(String((error as any)?.message || error))) {
        strictRequest = false;
      }
      throw error;
    }
  }, AI_MAX_ATTEMPTS, 1500, signal);
};

export const deepDiagnoseCrop = async (
  images: DiagnosisImage[],
  crop: string, 
  cropStage: string, 
  analysisType: string, 
  lang: string, 
  basicDiagnosis: any,
  coords?: { latitude: number; longitude: number },
  description?: string,
  signal?: AbortSignal
) => {
  // Same optional-strictness escape hatch as the basic diagnosis: if the
  // upstream rejects the media-resolution setting we retry once without it.
  let strictRequest = true;
  return await callAiWithRetry(async () => {
    try {
      const now = new Date();
      const currentDateStr = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      const currentYear = now.getFullYear();
      const locationContext = buildLocationContext(coords);

      const userNoteContext = description ? `\nUSER'S ADDITIONAL NOTES/DESCRIPTION: "${description}"\n` : '';
      // The same curated field reference the basic diagnosis uses. The deep
      // audit compares the preliminary claim against real alternatives, so it
      // needs to know what those alternatives actually look like.
      const cropKnowledge = buildCropKnowledge(crop, lang === 'bn' ? 'bn' : 'en');

      const prompt = `You are a SENIOR AGRICULTURAL PATHOLOGIST and INDEPENDENT DIAGNOSTIC AUDITOR.
      CURRENT DATE & SEASON: ${currentDateStr} (Year: ${currentYear}).
      
      A user has uploaded images of a ${crop || 'plant'} plant at the ${cropStage || 'unknown'} stage.
      ${locationContext}
      ${userNoteContext}
      WORKING HYPOTHESIS (For audit only):
      - Preliminary Claim: ${basicDiagnosis.diagnosis}
      - Symptoms Noted: ${basicDiagnosis.symptomsBreakdown?.join(', ')}
      ${cropKnowledge ? `\n${cropKnowledge}\n` : ''}
${DIAGNOSIS_HONESTY_RULES}
${outputRules(lang)}

      YOUR MISSION:
      Reach the best supported conclusion from the visual evidence. Do not blindly confirm the preliminary claim, but do not contradict it without clear visual evidence.
      
      STEP 0: INDEPENDENT VISUAL AUDIT
      Ignore the preliminary claim for a moment. Examine the images and list every visual abnormality (edges, spots, curling, texture, spores, pests).
      
      STEP 1: DIFFERENTIAL AUDIT
      - Compare the preliminary claim against 2-3 most likely alternatives (e.g., Disease vs Nutrient vs Pest).
      - If the preliminary claim ("${basicDiagnosis.diagnosis}") is correct, identify the "Technical Signature" (the specific visual mark) that supports it.
      - If it is incorrect, explain what you see that points elsewhere.
      
      STEP 2: SEASONAL CONTEXT
      - You have no internet access for this answer. Do not claim to have searched, and do not mention current outbreaks, advisories, bulletins or weather reports. Do not list any sources or URLs.
      - Rely on your own knowledge of the crop diseases and pests that are common in Bangladesh for ${crop || 'this crop'} at this time of year. Do not cite bulletins, reports or any other sources.
      - Say from general knowledge whether the usual weather for this season in this area tends to favour the suspected problem.
      
      STEP 3: FINAL ASSESSMENT
      - Give your most likely diagnosis and say how sure you are.
      - Name the type of treatment. Give a dose only if it is the standard rate you are sure of, and tell the farmer to follow the product label and confirm with the local SAAO.
      - Tell the farmer to follow the pre-harvest interval on the product label. Do not invent one.

      CRITICAL: Translate all fields to ${lang === 'bn' ? 'Bangla' : 'English'}.
      
      Respond in ${lang === 'bn' ? 'Bangla' : 'English'} in the following JSON format:
      {
        "visibleSymptoms": "Hyper-detailed forensic breakdown of visual evidence.",
        "severityScore": 1-10,
        "hypothesesEvaluation": "Objective audit of the initial hypothesis vs your findings. Confirm if correct, or explain the correction (markdown).",
        "possibleAlternatives": ["Alternative 1", "Alternative 2"],
        "differentialReasoning": "The evidence that supports your conclusion and makes the alternatives less likely (markdown).",
        "detailedDiagnosis": "Final expert conclusion with physiological context (markdown).",
        "recoveryTimeline": "Actionable timeline: Day 1, Week 1, Month 1 (markdown).",
        "advancedTreatment": "Chemical and organic options with safety rules. Follow the rules above on doses (markdown).",
        "environmentalContext": "General seasonal conditions that favour this problem, from general knowledge (markdown).",
        "biologicalCause": "Technical Pathogen details (provide this last)."
      }`;
      
      const config: any = {
        responseMimeType: 'application/json',
        // Same detail budget as the basic diagnosis: HIGH gives the model
        // 1120 tokens of image detail instead of the default's fewer.
        mediaResolution: strictRequest ? 'MEDIA_RESOLUTION_HIGH' : undefined,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visibleSymptoms: { type: Type.STRING },
            severityScore: { type: Type.NUMBER },
            hypothesesEvaluation: { type: Type.STRING },
            possibleAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
            differentialReasoning: { type: Type.STRING },
            detailedDiagnosis: { type: Type.STRING },
            recoveryTimeline: { type: Type.STRING },
            advancedTreatment: { type: Type.STRING },
            environmentalContext: { type: Type.STRING },
            biologicalCause: { type: Type.STRING }
          },
          required: [
            'visibleSymptoms', 'severityScore', 'hypothesesEvaluation', 'possibleAlternatives', 
            'differentialReasoning', 'detailedDiagnosis', 'recoveryTimeline', 
            'advancedTreatment', 'environmentalContext', 'biologicalCause'
          ]
        }
      };

      const contents = buildDiagnosisImageParts(images);
      contents.push({ parts: [{ text: prompt }] });

      const response = await generateContent({
        contents,
        config,
        model: 'gemini-3.5-flash-lite'
      }, signal);
      
      if (!response.text) {
        throw new Error("AI returned an empty response.");
      }
      
      return parseJsonResponse(response.text);
    } catch (error) {
      console.error("AI Service Error (Deep Diagnose Crop):", error);
      // Drop the optional media-resolution strictness and let the retry go
      // out without it, rather than failing the deep analysis outright.
      if (strictRequest && /INVALID_ARGUMENT|InvalidArgument|invalid argument|media_?resolution|\[400/i.test(String((error as any)?.message || error))) {
        strictRequest = false;
      }
      throw error;
    }
  }, AI_MAX_ATTEMPTS, 1500, signal);
};

export const translateText = async (text: string, targetLang: string, signal?: AbortSignal) => {
  return await callAiWithRetry(async () => {
    try {
      const prompt = `Translate the following text to ${targetLang}. Keep the exact same markdown formatting.

Text to translate:
${text}`;

      const response = await callAiWithFallback({
        contents: [{ parts: [{ text: prompt }] }]
      }, BACKUP_MODEL, undefined, signal);
      
      return response.text || '';
    } catch (error) {
      console.error("AI Service Error (Translate Text):", error);
      throw error;
    }
  }, AI_MAX_ATTEMPTS, 1500, signal);
};

export const generateSpeech = async (text: string, signal?: AbortSignal) => {
  return await callAiWithRetry(async () => {
    try {
      const response = await callAiWithFallback({
        contents: [{ parts: [{ text }] }],
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      }, TTS_PRIMARY_MODEL, TTS_BACKUP_MODEL, signal);
      
      console.log("TTS Response received", !!response.candidates?.[0]);
      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        console.warn("No audio data in response content parts", JSON.stringify(response.candidates?.[0]?.content?.parts));
        return null;
      }

      // Gemini 3.8 TTS unary returns complete WAV file with RIFF header.
      // If it already has a RIFF header, return base64 directly to avoid double-header corruption.
      const binary = atob(base64Audio);
      if (binary.startsWith('RIFF')) {
        return base64Audio;
      }

      // Fallback for headerless raw PCM (24000Hz, 16-bit mono):
      const pcmData = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        pcmData[i] = binary.charCodeAt(i);
      }

      const sampleRate = 24000;
      const buffer = new ArrayBuffer(44 + pcmData.length);
      const view = new DataView(buffer);
      
      const writeString = (offset: number, string: string) => {
        for (let i = 0; i < string.length; i++) {
          view.setUint8(offset + i, string.charCodeAt(i));
        }
      };

      writeString(0, 'RIFF');
      view.setUint32(4, 36 + pcmData.length, true);
      writeString(8, 'WAVE');
      writeString(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeString(36, 'data');
      view.setUint32(40, pcmData.length, true);
      new Uint8Array(buffer, 44).set(pcmData);

      const wavBase64 = btoa(
        new Uint8Array(buffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
      );
      return wavBase64;
    } catch (error) {
      console.error("AI Service Error (Generate Speech):", error);
      throw error;
    }
  }, AI_MAX_ATTEMPTS, 1500, signal);
};

export const summarizeConversation = async (messages: { role: string; text: string }[], lang: string, signal?: AbortSignal) => {
  return await callAiWithRetry(async () => {
    try {
      const chatStr = messages.map(m => `${m.role === 'user' ? 'Farmer' : 'Expert'}: ${m.text}`).join('\n');
      const prompt = `Summarize the following agricultural consultation conversation into a few key bullet points and a short summary paragraph. 
      Maintain a helpful and professional tone.
      Respond in ${lang === 'bn' ? 'Bangla' : 'English'}.
      
      Conversation History:
      ${chatStr}`;

      const response = await callAiWithFallback({
        contents: [{ parts: [{ text: prompt }] }]
      }, BACKUP_MODEL, undefined, signal);
      
      return response.text || '';
    } catch (error) {
      console.error("AI Service Error (Summarize Conversation):", error);
      throw error;
    }
  }, AI_MAX_ATTEMPTS, 1500, signal);
};

export const gradeProduce = async (imageBase64: string, mimeType: string, produce: string, lang: string, isAdvanced?: boolean) => {
  return await callAiWithRetry(async () => {
    try {
      const prompt = `You are an expert agricultural quality inspector. ${outputRules(lang)}
      TASK: Grade this batch of ${produce}.
      
      CRITICAL VALIDATION:
      1. Look at the image. Does it contain ${produce}?
      2. If NO, stop immediately. Set 'grade' to 'Invalid' and 'justification' to a ${lang === 'bn' ? 'Bangla' : 'English'} message explaining that the image does not match the selected produce.
      3. If YES, proceed to grade the batch (Grade A, Grade B, or Reject) based on visual quality, uniformity, and defects.
      
      RESPONSE FORMAT:
      - Respond in JSON format.
      - Justification must be in ${lang === 'bn' ? 'Bangla' : 'English'}.
      - Use markdown in the justification for better readability.
      - CRITICAL: Keep the justification very short, sweet, and to the point.

      OTHER RULES:
      - You have no market data. Never mention or guess a price anywhere in the answer.
      - shelfLife and bestMarket are only suggestions. Keep them short and general.`;
      
      const response = await generateContent({
        contents: [
          { parts: [{ inlineData: { data: imageBase64, mimeType } }] },
          { parts: [{ text: prompt }] }
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              grade: { type: Type.STRING, description: 'Grade A, Grade B, Reject, or Invalid' },
              justification: { type: Type.STRING, description: `Short justification for the grade in ${lang === 'bn' ? 'Bangla' : 'English'}` },
              shelfLife: { type: Type.STRING, description: 'Rough guess of shelf life (e.g., 3-5 days)' },
              bestMarket: { type: Type.STRING, description: 'Suggested kind of market (e.g., Local Bazaar, Supermarket, Export). A suggestion only.' }
            },
            required: ['grade', 'justification', 'shelfLife', 'bestMarket']
          }
        },
        model: getModelName(isAdvanced)
      });
      
      if (!response.text) {
        throw new Error("AI returned an empty response.");
      }
      
      return parseJsonResponse(response.text);
    } catch (error) {
      console.error("AI Service Error (Grade Produce):", error);
      throw error;
    }
  });
};

export const getMarketInsights = async (
  produce: string, 
  lang: string, 
  isAdvanced?: boolean,
  coords?: { latitude: number; longitude: number }
) => {
  return await callAiWithRetry(async () => {
    try {
      const now = new Date();
      const today = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      const currentYear = now.getFullYear();
      const locationContext = coords
        ? buildLocationContext(coords)
        : `Location: Bangladesh (no exact location given).`;

      // The official prices are fetched, not searched for.
      //
      // The Google Search tool is refused by this project's Gemini key (the
      // upstream rejects the tool and the request is retried without it), so
      // asking the model to search for the bulletin returned nothing and it
      // answered from its training data instead — asked for today's date it
      // said 2024-05-18. The Department of Agricultural Marketing publishes
      // the same bulletin publicly, so the server reads it directly and the
      // model is anchored on real published numbers.
      const bulletin = await fetchOfficialBulletin();
      const officialPrices = bulletinPromptContext(bulletin, produce);

      // What this asks for, and what it no longer asks for.
      //
      // The model has no live market feed: the only real numbers it gets are
      // the government bulletin above. It used to be asked for supermarket
      // shelf prices, per-mandi rows, arrival volumes, a retail margin and
      // distances to markets. With nothing to look them up in, it made them
      // up, and the screen showed them as live bids. It is now asked only
      // for what it can do honestly: explain the official figure, give a
      // clearly labelled estimate, and give selling advice.
      const prompt = `You are an agricultural market adviser for smallholder farmers in Bangladesh.${outputRules(lang)}
The farmer grows "${produce}". Today is ${today} (${currentYear}).

${officialPrices}

YOUR TASKS:
1. If the official bulletin above lists "${produce}", explain in plain words what that price range means for a farmer (it is a Dhaka market range; farm-gate prices are usually lower). If it does not list it, say so in one sentence.
2. Give ONE estimated wholesale price range per kg that a farmer might expect at a local wholesale market (aarot) for "${produce}" now. This is an ESTIMATE: say so, and anchor it on the official figure when there is one. Set "isEstimate": true.
3. List up to 4 things that are moving the price now (season, supply, weather, festivals), as short plain sentences. Do not invent statistics, percentages, tonnages or named sources.
4. Give up to 4 practical selling tips (when to sell, sorting and grading, storage, selling together with neighbours, checking prices with the upazila agriculture office or the DAM bulletin).

CRITICAL REQUIREMENTS:
- Never present an estimate as an official or live price. Never name a specific market's "today" price unless it comes from the bulletin above.
- Do not give supermarket or online shop prices, per-market price tables, arrival volumes, margins, or distances to markets.
- Prices in BDT per kg. Convert maunds (40 kg) to per kg.
- Keep "insights" short: at most 5 short bullet points in markdown, simple words.
- Language: ${lang === 'bn' ? 'Bangla (সহজ ও বাস্তবমুখী বাংলা)' : 'English'}.
${locationContext}`;

      const config: any = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            insights: {
              type: Type.STRING,
              description: 'Short plain-language market note in markdown bullets.'
            },
            wholesaleRates: {
              type: Type.OBJECT,
              description: 'An ESTIMATED local wholesale range, not an official or live price.',
              properties: {
                minPriceBdt: { type: Type.NUMBER },
                maxPriceBdt: { type: Type.NUMBER },
                avgPriceBdt: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                trend: { type: Type.STRING },
                isEstimate: { type: Type.BOOLEAN }
              },
              required: ['minPriceBdt', 'maxPriceBdt', 'avgPriceBdt', 'unit', 'trend', 'isEstimate']
            },
            priceDrivers: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            farmerActionTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            }
          },
          required: ['insights', 'wholesaleRates', 'priceDrivers', 'farmerActionTips']
        }
      };

      try {
        const response = await generateContent({
          contents: [{ parts: [{ text: prompt }] }],
          config,
          model: SEARCH_MODEL
        });
        const parsed = parseJsonResponse(response.text);
        return parsed;
      } catch (searchError) {
        console.warn("Market analysis model failed, retrying with the standard model:", searchError);
        const fallbackPrompt = `${officialPrices}

Give a short, plain market note for a smallholder farmer growing ${produce} in Bangladesh around ${today}: what the official figure above means (if listed), ONE clearly labelled estimated local wholesale range per kg (isEstimate true), up to 4 price drivers and up to 4 selling tips. No supermarket prices, per-market tables, volumes, margins or distances. Return JSON matching the schema in ${lang === 'bn' ? 'Bangla' : 'English'}.`;

        const fallbackResponse = await generateContent({
          contents: [{ parts: [{ text: fallbackPrompt }] }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: config.responseSchema
          },
          model: BACKUP_MODEL
        });
        return parseJsonResponse(fallbackResponse.text);
      }
    } catch (error) {
      console.error("AI Service Error (Market Insights):", error);
      throw error;
    }
  });
};

export const getPlantingRecommendations = async (
  coords: { latitude: number; longitude: number },
  landType: string,
  landSize: string,
  irrigation: string,
  previousCrop: string,
  budget: string,
  targetTime: string,
  weatherData: any,
  satelliteData: any,
  lang: string,
  isAdvanced?: boolean
) => {
  return await callAiWithRetry(async () => {
    try {
      const today = new Date().toLocaleDateString('en-GB');
      
      let weatherContext = "";
      if (weatherData && weatherData.current) {
        weatherContext = `CURRENT WEATHER: Temp: ${weatherData.current.temperature_2m}°C, Humidity: ${weatherData.current.relative_humidity_2m}%, Rain: ${weatherData.current.precipitation}mm.`;
      }

      let satelliteContext = "";
      // Only a real Sentinel-2 reading is field data; a model estimate must not
      // reach the prompt as if it were observed.
      if (
        satelliteData &&
        satelliteData.source === 'sentinel_2' &&
        !satelliteData.isEstimated &&
        Number.isFinite(satelliteData.ndvi) &&
        Number.isFinite(satelliteData.ndmi)
      ) {
        satelliteContext = `SATELLITE DATA (30-day avg): NDVI (Vegetation Health): ${satelliteData.ndvi?.toFixed(2)}, NDMI (Moisture): ${satelliteData.ndmi?.toFixed(2)}.`;
      }

      const prompt = `You are an expert agricultural recommendation engine for Bangladesh.${outputRules(lang)}
      Apply a 5-layer scoring system to recommend what crops a farmer should plant next.
      
      FARMER PROFILE:
      ${buildLocationContext(coords)}
      - Land Type: ${landType}
      - Land Size: ${landSize} decimals
      - Previous Crop: ${previousCrop}
      - Investment Budget: ${budget}
      - Target Planting Time: ${targetTime}

      ENVIRONMENTAL DATA:
      ${weatherContext}
      ${satelliteContext}

      OUTPUT REQUIREMENTS:
      - Recommend the Top 3 crops.
      - Suggest 1-2 crops to AVOID.
      - Suggest 1 diversification crop.
      - Language: ${lang === 'bn' ? 'Bangla' : 'English'}.

      RESPONSE FORMAT (JSON):
      {
        "recommended": [
          {
            "crop": "Crop Name",
            "expectedMargin": "Estimated net margin",
            "reasons": ["Reason 1"],
            "detailedAnalysis": "...",
            "riskLevel": "Low" | "Medium" | "High",
            "riskReason": "..."
          }
        ],
        "avoid": [
          { "crop": "Crop Name", "evidence": "..." }
        ],
        "diversification": {
          "crop": "Crop Name",
          "reasons": ["..."],
          "detailedAnalysis": "...",
          "riskLevel": "...",
          "riskReason": "..."
        }
      }`;

      const config: any = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommended: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  crop: { type: Type.STRING },
                  expectedMargin: { type: Type.STRING },
                  reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                  detailedAnalysis: { type: Type.STRING },
                  riskLevel: { type: Type.STRING },
                  riskReason: { type: Type.STRING }
                },
                required: ['crop', 'expectedMargin', 'reasons', 'detailedAnalysis', 'riskLevel', 'riskReason']
              }
            },
            avoid: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  crop: { type: Type.STRING },
                  evidence: { type: Type.STRING }
                },
                required: ['crop', 'evidence']
              }
            },
            diversification: {
              type: Type.OBJECT,
              properties: {
                crop: { type: Type.STRING },
                reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                detailedAnalysis: { type: Type.STRING },
                riskLevel: { type: Type.STRING },
                riskReason: { type: Type.STRING }
              },
              required: ['crop', 'reasons', 'detailedAnalysis', 'riskLevel', 'riskReason']
            }
          },
          required: ['recommended', 'avoid', 'diversification']
        }
      };

      const response = await generateContent({
        contents: [{ parts: [{ text: prompt }] }],
        config,
        model: getModelName(isAdvanced)
      });
      
      return parseJsonResponse(response.text);
    } catch (error) {
      console.error("AI Service Error (Planting Recommendations):", error);
      throw error;
    }
  });
};

export const startSchemeChat = (scheme: any, lang: string) => {
  const history: { role: string; text: string }[] = [];
  const schemeContext = `
    Title: ${scheme.title[lang]}
    Description: ${scheme.description[lang]}
    Eligibility: ${scheme.eligibility[lang]}
    How to Apply: ${scheme.howToApply[lang]}
    Benefits: ${scheme.benefits?.[lang] || 'N/A'}
    Provider: ${scheme.provider || 'N/A'}
  `;

  return {
    sendMessage: async (req: { message: string }) => {
      const prompt = history.length === 0 
        ? `You are an expert agricultural advisor specializing in government schemes in Bangladesh. ${outputRules(lang)}
           The user is asking about the following scheme:
           ${schemeContext}
           
           Help them understand how they can avail these benefits, what documents they might need, or clarify any parts of the eligibility.
           USER'S FIRST QUESTION: "${req.message}"
           
           Respond in ${lang === 'bn' ? 'Bangla' : 'English'}. Be encouraging, practical, and clear. Use markdown.`
        : req.message;

      const contents = history.map(m => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }]
      }));
      contents.push({ role: 'user', parts: [{ text: prompt }] });

      const response = await generateContent({
        contents,
        model: CHAT_MODEL
      });
      
      const responseText = response.text || '';
      history.push({ role: 'user', text: req.message });
      history.push({ role: 'model', text: responseText });
      
      return { text: responseText };
    }
  };
};

export const syncCuratedSchemes = async () => {
  return await callAiWithRetry(async () => {
    try {
      const today = new Date().toISOString();
      const prompt = `Use Google Search to find LATEST agricultural subsidies, government schemes, or financial aid programs in Bangladesh for ${new Date().getFullYear()}. 
      Return a list of unique schemes. Ensure each scheme is distinct with no duplicates. 
      For each scheme, ensure the 'benefits' field is a concise, point-wise summary of unique benefits.
      Each scheme must follow the provided schema.
      Links: use only addresses that appeared in your search results, on official .gov.bd sites or the scheme's own site. Never guess an address or a subdomain. If you have no real link, leave sourceLinks empty.
      Language: Ensure both 'en' and 'bn' fields are populated for all text fields.`;
      
      const config: any = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            schemes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      bn: { type: Type.STRING }
                    },
                    required: ['en', 'bn']
                  },
                  description: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      bn: { type: Type.STRING }
                    },
                    required: ['en', 'bn']
                  },
                  eligibility: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      bn: { type: Type.STRING }
                    },
                    required: ['en', 'bn']
                  },
                  howToApply: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      bn: { type: Type.STRING }
                    },
                    required: ['en', 'bn']
                  },
                  benefits: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      bn: { type: Type.STRING }
                    }
                  },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  provider: { type: Type.STRING },
                  sourceLinks: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ['title', 'description', 'eligibility', 'howToApply']
              }
            }
          },
          required: ['schemes']
        },
        tools: [{ googleSearch: {} }]
      };

      const response = await generateContent({
        contents: [{ parts: [{ text: prompt }] }],
        config,
        toolConfig: { includeServerSideToolInvocations: true },
        model: SEARCH_MODEL
      });

      const parsed = parseJsonResponse(response.text);
      if (parsed.schemes && Array.isArray(parsed.schemes)) {
        const batch = writeBatch(db);
        const colRef = collection(db, 'gov_schemes');
        const slugify = (text: string) => text.toLowerCase().replace(/[^\w ]+/g, '').replace(/ +/g, '-');

        // Fetch existing schemes to identify and remove potential duplicates with old random IDs
        const existingSnapshot = await getDocs(colRef);
        const existingDocs = existingSnapshot.docs.map(d => ({ id: d.id, titleEn: d.data().title?.en }));

        parsed.schemes.forEach((scheme: any) => {
          // Generate a deterministic ID based on the English title to prevent future duplicates.
          // slugify can legitimately produce '' (e.g. titles that are entirely non-Latin),
          // which would make doc(colRef, '') throw — always fall back to a usable ID.
          const titleEn = scheme.title?.en || '';
          const slug = titleEn ? slugify(titleEn) : '';
          const deterministicId = slug || `scheme-${Math.random().toString(36).substr(2, 9)}`;
          
          // Cleanup existing duplicates that match by title but have different IDs (old random IDs)
          existingDocs.forEach(oldDoc => {
            if (oldDoc.titleEn && titleEn && oldDoc.titleEn.trim().toLowerCase() === titleEn.trim().toLowerCase() && oldDoc.id !== deterministicId) {
              batch.delete(doc(colRef, oldDoc.id));
            }
          });

          const docRef = doc(colRef, deterministicId);
          batch.set(docRef, { 
            ...scheme,
            sourceLinks: fixSchemeLinks(scheme.sourceLinks),
            id: deterministicId, // Ensure the field ID matches doc ID
            lastUpdated: today 
          });
        });
        await batch.commit();
        return parsed.schemes.length;
      }
      return 0;
    } catch (error) {
      console.error("AI Service Error (Sync Schemes):", error);
      throw error;
    }
  });
};

export type GroundedAgriTopic = 'mandi_prices' | 'pest_outbreak' | 'fertilizer_notices';

export interface GroundedAgriSearchResult {
  text: string;
  groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
  webSearchQueries?: string[];
}

export interface MultimodalEmbeddingInput {
  image?: { data: string; mimeType: string };
  text?: string;
}

/**
 * Generates an agronomic prescription from satellite NDVI/NDMI parcel metrics
 * using the standard proxied Gemini model. Throws if the AI proxy fails or
 * returns empty text so the caller can show its local fallback explicitly.
 */
export const generateSatelliteAgronomicAdvice = async (
  parcel: ParcelSummary,
  cropStage: string,
  lang: string,
  signal?: AbortSignal
): Promise<{ text: string; isFallback: boolean }> => {
  const isBn = lang === 'bn';
  const prompt = `You are a practical agronomist advising a smallholder farmer in Bangladesh.
${outputRules(lang)}

PARCEL CANOPY METRICS (estimated remote-sensing indices — advise the farmer to confirm in the field before buying inputs):
- Coordinates: ${parcel.centerLat.toFixed(4)}, ${parcel.centerLng.toFixed(4)}
- Crop Stage: ${cropStage.replace(/_/g, ' ')}
- Mean NDVI (canopy vigor): ${parcel.meanNdvi} (${parcel.vigorLabelEn})
- Mean NDMI (canopy moisture): ${parcel.meanNdmi} (${parcel.moistureLabelEn})
- Estimated Chlorophyll Index: ${parcel.chlorophyllIndex} mg/m²

Provide a concise, practical field note in ${isBn ? 'Bangla' : 'English'} using markdown bullets covering:
1. Canopy health interpretation (explicitly noting these are satellite estimates to double-check in the field).
2. Irrigation and drainage action.
3. Nutrient/fertilizer guidance appropriate for the crop stage (no invented exact doses).
4. Weather/pest watch and when to consult the local SAAO or call 16123.
Do not recommend banned pesticides (Paraquat, Endosulfan, Monocrotophos, Dichlorvos, Phosphamidon, Carbofuran).`;

  const response = await generateContent(
    {
      contents: [{ parts: [{ text: prompt }] }],
      model: STANDARD_MODEL,
    },
    signal
  );

  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('AI returned an empty satellite advisory.');
  }
  return { text, isFallback: false };
};

/**
 * Runs a Google Search grounded agricultural query through the server AI proxy.
 */
export const executeGroundedAgriSearch = async (
  topic: GroundedAgriTopic,
  query: string,
  lang: string,
  signal?: AbortSignal
): Promise<GroundedAgriSearchResult> => {
  const isBn = lang === 'bn';
  const topicInstruction: Record<GroundedAgriTopic, string> = {
    mandi_prices:
      'Focus on official Bangladesh agricultural market price bulletins (e.g., DAM market.dam.gov.bd) and clearly label any price range with its source and date. Never invent a current price.',
    pest_outbreak:
      'Focus on official Bangladesh crop pest, blight, or locust alerts from DAE, BRRI, BARI, or AIS. Never invent an active outbreak.',
    fertilizer_notices:
      'Focus on official Bangladesh Ministry of Agriculture (MoA), BCIC, or DAE fertilizer pricing, subsidy, or distribution notices. Never invent a circular or price.',
  };

  const prompt = `You are a Bangladesh agricultural research assistant using web search.
${outputRules(lang)}

TOPIC: ${topic}
GUIDANCE: ${topicInstruction[topic]}
USER QUERY: "${query.trim()}"

RULES:
- Summarize only verified facts from your search results in concise markdown bullet points.
- If live search results are unavailable or do not answer the query, say so plainly and direct the farmer to the official portal instead of guessing.
- Write in ${isBn ? 'Bangla' : 'English'}.`;

  const response = await generateContent(
    {
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ googleSearch: {} }],
      model: SEARCH_MODEL,
    },
    signal
  );

  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('Grounded search returned an empty response.');
  }

  const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
  const groundingChunks = Array.isArray(groundingMetadata?.groundingChunks)
    ? groundingMetadata.groundingChunks
    : undefined;
  const webSearchQueries = Array.isArray(groundingMetadata?.webSearchQueries)
    ? groundingMetadata.webSearchQueries
    : undefined;

  return { text, groundingChunks, webSearchQueries };
};

/**
 * Honest official-source fallback when live grounded search is unavailable.
 * Never fabricates prices, outbreaks, or government notices.
 */
export const getCuratedGroundedFallback = (
  topic: GroundedAgriTopic,
  query: string,
  lang: string
): GroundedAgriSearchResult => {
  const isBn = lang === 'bn';
  const cleanQuery = query.trim();

  if (topic === 'mandi_prices') {
    return {
      text: isBn
        ? `**লাইভ ওয়েব সার্চ এখন উপলব্ধ নয়** — "${cleanQuery}" এর জন্য সরাসরি সরকারি বাজারদর সূত্র দেখুন (এখানে কোনো আনুমানিক দর দেখানো হয়নি):
- **কৃষি বিপণন অধিদপ্তর (DAM)**: ঢাকার ও জেলার দৈনিক পাইকারি ও খুচরা বাজারদর বুলেটিন।
- **টিসিবি (TCB)**: নিত্যপ্রয়োজনীয় পণ্যের দৈনিক বাজারদর তালিকা।
- স্থানীয় উপজেলা কৃষি অফিস বা **কৃষি কল সেন্টার (১৬১২৩)** এ যোগাযোগ করে আজকের দাম নিশ্চিত করুন।`
        : `**Live web search is currently unavailable** — no prices are guessed here. Check official sources directly for "${cleanQuery}":
- **Department of Agricultural Marketing (DAM)**: Daily wholesale and retail market price bulletins.
- **Trading Corporation of Bangladesh (TCB)**: Daily essential commodity price sheets.
- Confirm local farm-gate rates with your upazila agriculture office or the **Krishi Call Centre (16123)**.`,
      groundingChunks: [
        { web: { uri: 'https://market.dam.gov.bd', title: isBn ? 'কৃষি বিপণন অধিদপ্তর (DAM) বাজারদর' : 'DAM Official Market Prices' } },
        { web: { uri: 'https://tcb.gov.bd', title: isBn ? 'ট্রেডিং কর্পোরেশন অব বাংলাদেশ (TCB)' : 'TCB Daily Price Portal' } },
      ],
      webSearchQueries: [],
    };
  }

  if (topic === 'pest_outbreak') {
    return {
      text: isBn
        ? `**লাইভ ওয়েব সার্চ এখন উপলব্ধ নয়** — "${cleanQuery}" সম্পর্কিত বর্তমান বালাই বা রোগের সতর্কতা নিশ্চিত করতে সরাসরি সরকারি সূত্র দেখুন:
- **কৃষি সম্প্রসারণ অধিদপ্তর (DAE)**: মাঠ পর্যায়ের সতর্কবার্তা ও রোগ-পোকা দমন নির্দেশিকা।
- **বাংলাদেশ কৃষি তথ্য সার্ভিস (AIS)**: মৌসুমি কৃষি বুলেটিন ও বালাই ব্যবস্থাপনা পরামর্শ।
- জরুরি পরামর্শের জন্য আপনার স্থানীয় উপ-সহকারী কৃষি কর্মকর্তা (SAAO) অথবা **১৬১২৩** নম্বরে কল করুন।`
        : `**Live web search is currently unavailable** — no active outbreak claims are fabricated here. Check official alerts directly for "${cleanQuery}":
- **Department of Agricultural Extension (DAE)**: Official field advisories and plant protection guidance.
- **Agriculture Information Service (AIS)**: Seasonal crop bulletins and pest management notices.
- Contact your local Sub-Assistant Agriculture Officer (SAAO) or call **16123** for urgent field verification.`,
      groundingChunks: [
        { web: { uri: 'https://dae.gov.bd', title: isBn ? 'কৃষি সম্প্রসারণ অধিদপ্তর (DAE)' : 'Department of Agricultural Extension (DAE)' } },
        { web: { uri: 'https://ais.gov.bd', title: isBn ? 'কৃষি তথ্য সার্ভিস (AIS)' : 'Agriculture Information Service (AIS)' } },
      ],
      webSearchQueries: [],
    };
  }

  return {
    text: isBn
      ? `**লাইভ ওয়েব সার্চ এখন উপলব্ধ নয়** — "${cleanQuery}" সংক্রান্ত সার, ভর্তুকি বা সরকারি প্রজ্ঞাপন সরাসরি যাচাই করতে নিচের অফিসিয়াল ওয়েবসাইট দেখুন:
- **কৃষি মন্ত্রণালয় (MoA)**: সরকারি প্রজ্ঞাপন, ভর্তুকি ও সার নীতিমালা।
- **কৃষি সম্প্রসারণ অধিদপ্তর (DAE)**: উপজেলা পর্যায়ে সার বরাদ্দ ও বিতরণ নির্দেশনা।
- নিশ্চিত তথ্যের জন্য স্থানীয় উপজেলা কৃষি অফিসে বা **১৬১২৩** নম্বরে যোগাযোগ করুন।`
      : `**Live web search is currently unavailable** — no circulars or prices are fabricated here. Verify official notices directly for "${cleanQuery}":
- **Ministry of Agriculture (MoA)**: Official circulars, subsidy updates, and fertilizer policy.
- **Department of Agricultural Extension (DAE)**: Local allocation and distribution guidance.
- Confirm details with your upazila agriculture office or call **16123**.`,
    groundingChunks: [
      { web: { uri: 'https://www.moa.gov.bd', title: isBn ? 'কৃষি মন্ত্রণালয় (MoA)' : 'Ministry of Agriculture (MoA)' } },
      { web: { uri: 'https://dae.gov.bd', title: isBn ? 'কৃষি সম্প্রসারণ অধিদপ্তর (DAE)' : 'Department of Agricultural Extension (DAE)' } },
    ],
    webSearchQueries: [],
  };
};

/**
 * Multimodal embedding requests are not currently exposed by /api/ai-proxy.
 * Reject explicitly so callers fall back honestly instead of synthesizing fake vectors.
 */
export const getMultimodalEmbedding = async (
  _input: MultimodalEmbeddingInput,
  _signal?: AbortSignal
): Promise<number[]> => {
  throw new Error('Multimodal embedding endpoint is not enabled on the AI proxy.');
};


export type GroundedAgriTopic = 'mandi_prices' | 'pest_outbreak' | 'fertilizer_notices';

export interface GroundedAgriSearchResult {
  text: string;
  groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
  webSearchQueries?: string[];
}

export interface MultimodalEmbeddingInput {
  image?: { data: string; mimeType: string };
  text?: string;
}

/**
 * Generates an agronomic prescription from satellite NDVI/NDMI parcel metrics
 * using the standard proxied Gemini model. Throws if the AI proxy fails or
 * returns empty text so the caller can show its local fallback explicitly.
 */
export const generateSatelliteAgronomicAdvice = async (
  parcel: ParcelSummary,
  cropStage: string,
  lang: string,
  signal?: AbortSignal
): Promise<{ text: string; isFallback: boolean }> => {
  const isBn = lang === 'bn';
  const prompt = `You are a practical agronomist advising a smallholder farmer in Bangladesh.
${outputRules(lang)}

PARCEL CANOPY METRICS (estimated remote-sensing indices — advise the farmer to confirm in the field before buying inputs):
- Coordinates: ${parcel.centerLat.toFixed(4)}, ${parcel.centerLng.toFixed(4)}
- Crop Stage: ${cropStage.replace(/_/g, ' ')}
- Mean NDVI (canopy vigor): ${parcel.meanNdvi} (${parcel.vigorLabelEn})
- Mean NDMI (canopy moisture): ${parcel.meanNdmi} (${parcel.moistureLabelEn})
- Estimated Chlorophyll Index: ${parcel.chlorophyllIndex} mg/m²

Provide a concise, practical field note in ${isBn ? 'Bangla' : 'English'} using markdown bullets covering:
1. Canopy health interpretation (explicitly noting these are satellite estimates to double-check in the field).
2. Irrigation and drainage action.
3. Nutrient/fertilizer guidance appropriate for the crop stage (no invented exact doses).
4. Weather/pest watch and when to consult the local SAAO or call 16123.
Do not recommend banned pesticides (Paraquat, Endosulfan, Monocrotophos, Dichlorvos, Phosphamidon, Carbofuran).`;

  const response = await generateContent(
    {
      contents: [{ parts: [{ text: prompt }] }],
      model: STANDARD_MODEL,
    },
    signal
  );

  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('AI returned an empty satellite advisory.');
  }
  return { text, isFallback: false };
};

/**
 * Runs a Google Search grounded agricultural query through the server AI proxy.
 */
export const executeGroundedAgriSearch = async (
  topic: GroundedAgriTopic,
  query: string,
  lang: string,
  signal?: AbortSignal
): Promise<GroundedAgriSearchResult> => {
  const isBn = lang === 'bn';
  const topicInstruction: Record<GroundedAgriTopic, string> = {
    mandi_prices:
      'Focus on official Bangladesh agricultural market price bulletins (e.g., DAM market.dam.gov.bd) and clearly label any price range with its source and date. Never invent a current price.',
    pest_outbreak:
      'Focus on official Bangladesh crop pest, blight, or locust alerts from DAE, BRRI, BARI, or AIS. Never invent an active outbreak.',
    fertilizer_notices:
      'Focus on official Bangladesh Ministry of Agriculture (MoA), BCIC, or DAE fertilizer pricing, subsidy, or distribution notices. Never invent a circular or price.',
  };

  const prompt = `You are a Bangladesh agricultural research assistant using web search.
${outputRules(lang)}

TOPIC: ${topic}
GUIDANCE: ${topicInstruction[topic]}
USER QUERY: "${query.trim()}"

RULES:
- Summarize only verified facts from your search results in concise markdown bullet points.
- If live search results are unavailable or do not answer the query, say so plainly and direct the farmer to the official portal instead of guessing.
- Write in ${isBn ? 'Bangla' : 'English'}.`;

  const response = await generateContent(
    {
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ googleSearch: {} }],
      model: SEARCH_MODEL,
    },
    signal
  );

  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('Grounded search returned an empty response.');
  }

  const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
  const groundingChunks = Array.isArray(groundingMetadata?.groundingChunks)
    ? groundingMetadata.groundingChunks
    : undefined;
  const webSearchQueries = Array.isArray(groundingMetadata?.webSearchQueries)
    ? groundingMetadata.webSearchQueries
    : undefined;

  return { text, groundingChunks, webSearchQueries };
};

/**
 * Honest official-source fallback when live grounded search is unavailable.
 * Never fabricates prices, outbreaks, or government notices.
 */
export const getCuratedGroundedFallback = (
  topic: GroundedAgriTopic,
  query: string,
  lang: string
): GroundedAgriSearchResult => {
  const isBn = lang === 'bn';
  const cleanQuery = query.trim();

  if (topic === 'mandi_prices') {
    return {
      text: isBn
        ? `**লাইভ ওয়েব সার্চ এখন উপলব্ধ নয়** — "${cleanQuery}" এর জন্য সরাসরি সরকারি বাজারদর সূত্র দেখুন (এখানে কোনো আনুমানিক দর দেখানো হয়নি):
- **কৃষি বিপণন অধিদপ্তর (DAM)**: ঢাকার ও জেলার দৈনিক পাইকারি ও খুচরা বাজারদর বুলেটিন।
- **টিসিবি (TCB)**: নিত্যপ্রয়োজনীয় পণ্যের দৈনিক বাজারদর তালিকা।
- স্থানীয় উপজেলা কৃষি অফিস বা **কৃষি কল সেন্টার (১৬১২৩)** এ যোগাযোগ করে আজকের দাম নিশ্চিত করুন।`
        : `**Live web search is currently unavailable** — no prices are guessed here. Check official sources directly for "${cleanQuery}":
- **Department of Agricultural Marketing (DAM)**: Daily wholesale and retail market price bulletins.
- **Trading Corporation of Bangladesh (TCB)**: Daily essential commodity price sheets.
- Confirm local farm-gate rates with your upazila agriculture office or the **Krishi Call Centre (16123)**.`,
      groundingChunks: [
        { web: { uri: 'https://market.dam.gov.bd', title: isBn ? 'কৃষি বিপণন অধিদপ্তর (DAM) বাজারদর' : 'DAM Official Market Prices' } },
        { web: { uri: 'https://tcb.gov.bd', title: isBn ? 'ট্রেডিং কর্পোরেশন অব বাংলাদেশ (TCB)' : 'TCB Daily Price Portal' } },
      ],
      webSearchQueries: [],
    };
  }

  if (topic === 'pest_outbreak') {
    return {
      text: isBn
        ? `**লাইভ ওয়েব সার্চ এখন উপলব্ধ নয়** — "${cleanQuery}" সম্পর্কিত বর্তমান বালাই বা রোগের সতর্কতা নিশ্চিত করতে সরাসরি সরকারি সূত্র দেখুন:
- **কৃষি সম্প্রসারণ অধিদপ্তর (DAE)**: মাঠ পর্যায়ের সতর্কবার্তা ও রোগ-পোকা দমন নির্দেশিকা।
- **বাংলাদেশ কৃষি তথ্য সার্ভিস (AIS)**: মৌসুমি কৃষি বুলেটিন ও বালাই ব্যবস্থাপনা পরামর্শ।
- জরুরি পরামর্শের জন্য আপনার স্থানীয় উপ-সহকারী কৃষি কর্মকর্তা (SAAO) অথবা **১৬১২৩** নম্বরে কল করুন।`
        : `**Live web search is currently unavailable** — no active outbreak claims are fabricated here. Check official alerts directly for "${cleanQuery}":
- **Department of Agricultural Extension (DAE)**: Official field advisories and plant protection guidance.
- **Agriculture Information Service (AIS)**: Seasonal crop bulletins and pest management notices.
- Contact your local Sub-Assistant Agriculture Officer (SAAO) or call **16123** for urgent field verification.`,
      groundingChunks: [
        { web: { uri: 'https://dae.gov.bd', title: isBn ? 'কৃষি সম্প্রসারণ অধিদপ্তর (DAE)' : 'Department of Agricultural Extension (DAE)' } },
        { web: { uri: 'https://ais.gov.bd', title: isBn ? 'কৃষি তথ্য সার্ভিস (AIS)' : 'Agriculture Information Service (AIS)' } },
      ],
      webSearchQueries: [],
    };
  }

  return {
    text: isBn
      ? `**লাইভ ওয়েব সার্চ এখন উপলব্ধ নয়** — "${cleanQuery}" সংক্রান্ত সার, ভর্তুকি বা সরকারি প্রজ্ঞাপন সরাসরি যাচাই করতে নিচের অফিসিয়াল ওয়েবসাইট দেখুন:
- **কৃষি মন্ত্রণালয় (MoA)**: সরকারি প্রজ্ঞাপন, ভর্তুকি ও সার নীতিমালা।
- **কৃষি সম্প্রসারণ অধিদপ্তর (DAE)**: উপজেলা পর্যায়ে সার বরাদ্দ ও বিতরণ নির্দেশনা।
- নিশ্চিত তথ্যের জন্য স্থানীয় উপজেলা কৃষি অফিসে বা **১৬১২৩** নম্বরে যোগাযোগ করুন।`
      : `**Live web search is currently unavailable** — no circulars or prices are fabricated here. Verify official notices directly for "${cleanQuery}":
- **Ministry of Agriculture (MoA)**: Official circulars, subsidy updates, and fertilizer policy.
- **Department of Agricultural Extension (DAE)**: Local allocation and distribution guidance.
- Confirm details with your upazila agriculture office or call **16123**.`,
    groundingChunks: [
      { web: { uri: 'https://www.moa.gov.bd', title: isBn ? 'কৃষি মন্ত্রণালয় (MoA)' : 'Ministry of Agriculture (MoA)' } },
      { web: { uri: 'https://dae.gov.bd', title: isBn ? 'কৃষি সম্প্রসারণ অধিদপ্তর (DAE)' : 'Department of Agricultural Extension (DAE)' } },
    ],
    webSearchQueries: [],
  };
};

/**
 * Multimodal embedding requests are not currently exposed by /api/ai-proxy.
 * Reject explicitly so callers fall back honestly instead of synthesizing fake vectors.
 */
export const getMultimodalEmbedding = async (
  _input: MultimodalEmbeddingInput,
  _signal?: AbortSignal
): Promise<number[]> => {
  throw new Error('Multimodal embedding endpoint is not enabled on the AI proxy.');
};

