import type { Config } from '@netlify/functions';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { adminFetch, lookupAuthAccounts } from './_shared/service-account.ts';
import { pushConfigured, sendPushToUser } from './_shared/push-send.ts';
import { loadFarmerFacts } from './_shared/farmer-context.ts';
import { fetchWeatherFeed, getBulletin } from './_shared/farm-feeds.ts';
import { ASSISTANT_MODEL } from './_shared/assistant-core.ts';
import {
  SERVER_SAFETY_SETTINGS,
  SERVER_SAFETY_SETTINGS_WITHOUT_JAILBREAK,
  isJailbreakCategoryRejection,
} from './_shared/safety-policy.ts';
import { BRIEFING_RESPONSE_SCHEMA } from './_shared/briefing-model.ts';
import {
  MAX_FARMERS_PER_DAY,
  briefingAiDailyMax,
  briefingJobSummary,
  createAiReserver,
  findExistingBriefings,
  listPushFarmers,
  markBriefingPushed,
  registeredAccountsFrom,
  runBriefingJob,
  saveBriefingIfAbsent,
  type AiBriefingResult,
} from './_shared/briefing-job.ts';
import { geminiDeadlineMs } from './_shared/gemini-deadline.ts';

/**
 * Phase 11: the morning briefing (docs/PHASE11_HOME_BRIEFING_SPEC.md).
 *
 * Runs six times, at 05:30, 05:35, ... 05:55 in Dhaka (23:30-23:55 UTC). Each
 * pass makes the briefing for the farmers who have notifications on and no
 * briefing for today yet (8 at a time; none started after 22 s, every call
 * ended by 27 s, inside Netlify's 30 s), and pushes it with the briefing
 * attached. A briefing saved by a pass that ran out of time before its push
 * is pushed by the next pass. The orchestration and its tests are in
 * `_shared/briefing-job.ts`.
 *
 * Never counts against a farmer's daily AI allowance. AI wording only for
 * registered (non-guest) farmers, at most BRIEFING_AI_DAILY_MAX (default 500)
 * a day; everyone else, and anything the checks refuse, gets the rule text.
 * Guest or registered is read from Firebase Auth (`accounts:lookup`, same rule
 * as the API's `isGuestAccount`); the service account needs a role that can
 * read users (e.g. "Firebase Authentication Viewer"), else everyone is a guest.
 *
 * Does nothing unless VAPID keys and the service account are set. Without
 * GEMINI_API_KEY every briefing is the rule text.
 */

/** The model, from AI_BRIEFING_MODEL when it names a Gemini model. */
const MODEL = /^gemini-[a-z0-9.\-]+$/i.test(process.env.AI_BRIEFING_MODEL || '')
  ? String(process.env.AI_BRIEFING_MODEL)
  : ASSISTANT_MODEL;

/** Same thinking setting and fallback as the assistant: LOW on Gemini 3, dropped once if rejected. */
const THINKING_CONFIG = /^gemini-3/i.test(MODEL) ? { thinkingLevel: ThinkingLevel.LOW } : null;
let thinkingConfigDisabledForInstance = false;
let jailbreakCategoryDisabledForInstance = false;

const isThinkingConfigRejection = (error: any): boolean => {
  const status = Number(error?.status ?? error?.code);
  const message = String(error?.message || '');
  return (status === 400 || /INVALID_ARGUMENT/i.test(message)) && /thinking/i.test(message);
};

/** One JSON briefing from Gemini. Throws on any failure; never logs the text. */
const geminiBriefing =
  (apiKey: string) =>
  async (prompt: { system: string; user: string }, timeoutMs: number): Promise<AiBriefingResult> => {
    const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: geminiDeadlineMs(timeoutMs) } });
    const run = async (): Promise<AiBriefingResult> => {
      const response = await client.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
        config: {
          systemInstruction: prompt.system,
          temperature: 0.2,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json',
          responseSchema: BRIEFING_RESPONSE_SCHEMA as any,
          safetySettings: (jailbreakCategoryDisabledForInstance
            ? SERVER_SAFETY_SETTINGS_WITHOUT_JAILBREAK
            : SERVER_SAFETY_SETTINGS) as any,
          ...(THINKING_CONFIG && !thinkingConfigDisabledForInstance ? { thinkingConfig: THINKING_CONFIG } : {}),
          abortSignal: AbortSignal.timeout(Math.max(1, timeoutMs)),
        },
      });
      const parts: any[] = response.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .filter((p) => typeof p?.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('');
      // The text as it came; acceptAiBriefing parses and checks it.
      return { raw: text, model: MODEL };
    };
    try {
      return await run();
    } catch (error: any) {
      if (!jailbreakCategoryDisabledForInstance && isJailbreakCategoryRejection(error)) {
        jailbreakCategoryDisabledForInstance = true;
        return run();
      }
      if (THINKING_CONFIG && !thinkingConfigDisabledForInstance && isThinkingConfigRejection(error)) {
        thinkingConfigDisabledForInstance = true;
        console.warn('[briefing-daily] The upstream rejected the thinking level; retrying with the model default.');
        return run();
      }
      throw new Error('model_failed');
    }
  };

export default async (): Promise<Response> => {
  if (!pushConfigured()) return new Response('push not configured', { status: 200 });

  const apiKey = process.env.GEMINI_API_KEY;
  const cap = briefingAiDailyMax();

  const result = await runBriefingJob({
    now: () => new Date(),
    listFarmers: (date) => listPushFarmers(adminFetch, MAX_FARMERS_PER_DAY, date),
    existingBriefings: (uids, date) => findExistingBriefings(adminFetch, uids, date),
    loadFacts: (uid, timeoutMs) => loadFarmerFacts(uid, { adminFetch, timeoutMs }),
    fetchWeatherFeed: fetchWeatherFeed(null),
    getBulletin,
    registeredAccounts: (uids) => registeredAccountsFrom((batch) => lookupAuthAccounts(batch), uids),
    reserveAiBriefing: createAiReserver(adminFetch, cap),
    generate: apiKey && cap > 0 ? geminiBriefing(apiKey) : null,
    saveBriefing: (uid, briefing, timeoutMs) => saveBriefingIfAbsent(adminFetch, uid, briefing, timeoutMs),
    sendPush: (uid, message, timeoutMs) => sendPushToUser(uid, message, { deadline: Date.now() + timeoutMs }),
    markPushed: (uid, date, timeoutMs) => markBriefingPushed(adminFetch, uid, date, timeoutMs),
  });

  console.log(briefingJobSummary(result));
  return new Response(`ok ${result.made}`, { status: 200 });
};

/** Every 5 minutes from 23:30 to 23:55 UTC = 05:30 to 05:55 in Dhaka: six passes. */
export const config: Config = { schedule: '30-59/5 23 * * *' };
