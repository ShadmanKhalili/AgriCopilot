# Phase 11 spec: new Home and the daily briefing

Shared contract for every agent working on Phase 11. Read `docs/PLAN_ASSISTANT_FIRST.md` sections 3.1, 3.3 and 4 for the why, and `docs/PHASE9_ASSISTANT_SPEC.md` for the server patterns (auth, App Check, `today` reading, rules decide).

**Done when:** a test farmer with notifications on gets a correct Bangla briefing push at about 05:30 Dhaka; tapping it opens Home with the same briefing, and Home shows the last briefing even with no network.

## Principles
1. **Rules decide, the AI only words it.** Every fact in a briefing (spray/irrigate/fertilise verdicts, crop age, next step, money, tasks, area warning, price) is worked out in code from `loadFarmerFacts` and `farm-actions.ts`. The AI may only rephrase those facts in short Bangla. A number in the AI text that is not in the facts throws the AI text away and the rule text is used instead.
2. **Guests get the rule-built briefing, never AI.** Signed-in (non-anonymous) farmers may get the AI wording.
3. **Cost is controlled.** One briefing per farmer per day, made by the server; it never counts against the farmer's daily AI quota. A daily cap on AI briefings (`BRIEFING_AI_DAILY_MAX`, default 500); over the cap → rule text.
4. **Works offline.** The latest briefing is kept on the phone (localStorage, plus the service-worker cache written when the push arrives) and shown with its date when there is no network.
5. Bangla first, Bangla numerals in Bangla text, Listen on the card, no gendered greeting (no "ভাই"/"আপা"): "শুভ সকাল, {name}।" or "শুভ সকাল।".

## Data shape (one source of truth: `netlify/functions/_shared/briefing-model.ts`; the client imports its types with `import type`)
```ts
export type BriefingLang = 'bn' | 'en';
export interface Briefing {
  date: string;            // 'YYYY-MM-DD' Dhaka day it is for
  lang: BriefingLang;
  headline: string;        // 1..140 chars, the most important thing today
  lines: string[];         // 1..5 lines, each 1..220 chars, in this order when present: today's actions, season, tasks, money, warning/price
  source: 'ai' | 'rules';
  model?: string;          // only when source === 'ai'
  createdAt: string;       // ISO time
}
```
Firestore: `users/{uid}/briefings/{date}` = the `Briefing` fields (createdAt as timestamp is fine; the endpoint returns ISO). **Rules:** owner may `get`/`list`; nobody may write from the client (server writes with the service account).

## `_shared/briefing-model.ts` (pure, unit-tested; no fetch)
- `briefingFacts(facts: FarmerFacts, opts: { lang; now: Date }): BriefingFacts` — the small digest the briefing is built from: greeting name (≤ 40 chars, from the profile), today's three rule verdicts with their reason codes (`facts.rules`), season (crop display name, day N, stage, next step), open tasks due today / overdue counts, money so far (costs, sales, net) for the active season, top area warning, price range for the farmer's crop (with bulletin date). Missing parts are simply left out; never invent.
- `ruleBriefing(bf: BriefingFacts, lang, date): Briefing` — deterministic text (`source: 'rules'`). Headline priority: a `stop` verdict ("আজ স্প্রে করবেন না, বৃষ্টি হতে পারে।") > area warning > a due task > a `go` verdict > a neutral line. Reuse the reason wording from `REASON_EXPLANATION` (`assistant-tools.ts`) or `todaySignals`-style sentences; Bangla numerals via the local `toBn`; money with ৳ and Bangla thousands separators in Bangla. With no facts at all, one honest line ("আজকের আবহাওয়া জানা যায়নি। এলাকা ঠিক করুন।").
- `briefingPrompt(bf, lang): { system: string; user: string }` and `BRIEFING_RESPONSE_SCHEMA` (Gemini `responseSchema`: `{ headline: string, lines: string[] }`). The prompt gives the facts as data (farmer text inside `quoted()`-style markers), forbids new numbers, advice beyond the facts, doses and greetings with gendered words; ≤ 4 short sentences.
- `acceptAiBriefing(raw: unknown, bf, lang, date, model): Briefing | null` — parses/limits the model JSON; returns `null` (caller uses `ruleBriefing`) when invalid, empty, too long, wrong script for the language, or when **any number** in it (Bangla or ASCII digits, commas removed) is not among `numbersIn(bf)` (the numbers the rule text could say). Also null if it contradicts a verdict: a `stop` spray verdict must not be followed by text that says to spray (simple keyword check: the headline/lines must not contain "স্প্রে করুন"/"spray today" when spray is stop).
- `briefingPush(b: Briefing): PushMessage-like { titleBn, titleEn, bodyBn, bodyEn, url: '/#home', tag: 'briefing-YYYY-MM-DD' }` — title "আজকের খামার সারাংশ" / "Today's farm briefing", body = headline (≤ 120) .
- `toFirestoreBriefing` / `fromFirestoreBriefing` (validate on read; a bad doc reads as null).

## Server job and endpoint (`netlify/functions/briefing-daily.ts`, `netlify/functions/briefing.ts`, `_shared/briefing-job.ts`)
**Scheduled job** `briefing-daily.ts`: `config = { schedule: '30-59/5 23 * * *' }` (six passes, 05:30–05:55 Dhaka). Each pass: does nothing unless push is configured (`pushConfigured()`); lists farmers = distinct `uid`s in `push_subscriptions` (paged, cap `MAX_FARMERS_PER_DAY` = 1000); skips farmers who already have `briefings/{today}`; works through the rest with concurrency 8; no farmer starts after 22 s and every call ends by 27 s (scheduled functions stop at 30 s), with 5 s kept for save and push; later passes pick up the rest and re-push briefings saved with `pushed: false`. Per farmer: `loadFarmerFacts(uid, { adminFetch, provided: { weather, rules, price } })` where weather/rules come from the weather feed for the farmer's profile location (one fetch per location rounded to 0.1°, shared within the pass, same helper the assistant tools use) and the bulletin is fetched once per pass; build `briefingFacts`; guest → `ruleBriefing`; else AI (`gemini-3.5-flash-lite`, JSON output with the schema, 6 s timeout, `thinkingLevel LOW` with the same fallback as the assistant) → `acceptAiBriefing` ?? `ruleBriefing`; save with a precondition that it does not exist yet (`currentDocument.exists=false`), then `sendPushToUser(uid, message)` with the briefing attached (below). Language = profile language, else the farmer's subscription `lang`, else 'bn'. Log counts only, never uids or text.
- **Guest check:** Identity Toolkit `accounts:lookup` (service account with the `identitytoolkit` scope; needs the Firebase Authentication Viewer role), then the same `isGuestAccount` rule as `_shared/auth.ts` (anonymous or unverified email = guest). Any failure = guest (rules, no AI cost).
- **Morning verdicts** use the higher of the current reading and today's daily maximum for temperature and wind (`dayConditionsFromFeed`), so a calm dawn does not say "spray today" for a hot, windy noon.
- **Price date** is the bulletin's own date when the page prints one, else none ("সর্বশেষ সরকারি বাজারদর"); never the fetch day.
- AI briefing count per day: a counter doc `briefing_usage/{date}` written by the server only (rules deny clients), checked before each AI call.

**Endpoint** `briefing.ts`: `config = { path: '/api/briefing', rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip','domain'] } }`, POST, same auth / App Check pattern as `assistant.ts` (anonymous guests allowed). Body ≤ 4 KB: `{ lang: 'bn'|'en'; location?: {lat,lon}; today?: <same today reading as /api/assistant, validated with validateTodayReading> }`. Returns `200 { briefing: Briefing, stored: boolean }`: today's stored briefing when it exists in the asked language, else a fresh `ruleBriefing` built now (no AI, not saved, so the morning job can still make the real one). No AI is ever called here. Mirror in `server.ts`; add to `netlify/functions/__tests__/function-surface.test.ts`.

**Push with the briefing attached:** `PushMessage` gains optional `briefing?: { bn?: Briefing; en?: Briefing }`; The job attaches both languages (the other one as rule text) plus `briefingOwner: uid`; `push-send.ts` puts the one matching the subscription's language into the payload as `briefing` (drop it if the payload would exceed 3,000 bytes). `public/push-sw.js` on a push with a valid `briefing` and an owner stores it with `caches.open('agri-briefing')` → `put('/__briefing/u/' + encodeURIComponent(owner), …)` (per account, so a shared phone never shows another farmer's briefing; sign-out clears it) inside the same `waitUntil` before showing the notification; failures never stop the notification.

## Client
**`src/services/briefing.ts`** (+ tests):
- `loadBriefing(opts: { uid: string | null; lang; location; today?: TodayReading }): Promise<{ briefing: Briefing; from: 'server' | 'cache' }>`: signed-in (incl. guest uid) → POST `/api/briefing` with ID token + App Check (as `askAssistant` does; no `aiQueue` slot, it is not an AI call), save the result to localStorage `agri.briefing.v1.{uid}`; on network error/offline → newest of (localStorage copy for this uid, service-worker cache `/__briefing/u/{uid}`), `from: 'cache'`; nothing → throw.
- `readCachedBriefing(uid)`, `isTodays(b, today)`.
- Signed out (no uid): no request; the card shows the Home signals line (`signalsSpeech(todaySignals(weather))`) as a local briefing.

**`src/utils/briefingPrefs.ts`** (+ tests): auto-read preference `'on' | 'off' | null` (localStorage `agri.briefing.autoread`), `lastAutoReadDay`. `shouldAutoRead(pref, lastDay, today)` true only when pref is 'on' and not already read today.

**`src/components/home/BriefingCard.tsx`** default export, props `{ lang; uid: string | null; todayReading?: TodayReading | null; fallbackText?: string | null }`: title "আজকের সারাংশ" with the date in Bangla; headline large, lines as a short list; `ListenButton` reading headline + lines; a small label: `source 'ai'` → "আপনার তথ্য থেকে লেখা" / `'rules'` → "নিয়ম থেকে তৈরি"; from cache and not today → "গতকালের সারাংশ (অফলাইন)" style label with its date; loading skeleton; error → nothing scary, just the fallback line. Auto-read: the first time a briefing is shown and the pref is null, a small question "প্রতিদিন সকালে নিজে থেকে পড়ে শোনাবে?" [হ্যাঁ] [না]; when 'on' and `shouldAutoRead`, speak once (`speakChecked`), record the day; a small "নিজে পড়া বন্ধ করুন" (turn off) link while on. Browsers may block speech before a tap: ignore failures. 48px targets, 375px.

**Home (`src/components/HomeToday.tsx`) new order** (from plan 3.1):
1. Briefing card.
2. Ask bar: `AskBar` gains optional `onCamera?: () => void; onLive?: () => void` (two big buttons beside/under the mic: ক্যামেরা → `agri-copilot`, লাইভ ভিডিও → `crop-health`). Existing callers unchanged.
3. Today: the spray / irrigate / fertilise lights in **one compact row** (`home/TodayLightsRow.tsx`), temperature + rain chance small, "পুরো আবহাওয়া" link to `weather-advisory`; area-missing and error states as now.
4. My season (`home/MySeasonCard.tsx`): crop, day N of the season, next calendar step, money so far (costs, sales) from the farmer's active season (existing client services: `seasons.ts`, `farmRecord.ts`, `cropCalendar`, `useCropPlan`); "লাভ-খরচ" button → `krishi-profit`. Empty state: "মৌসুম শুরু করুন" → `krishi-profit`. Loads lazily (dynamic import of the service, like tasks).
5. Tasks (as now) and `AreaWarningStrip` and `HomeCalendarTasks` (as now).
6. **Tool grid of 8** (`home/ToolGrid.tsx`), 2 columns at 375px, each ≥ 72px tall with icon + Bangla label: ফসলের ডাক্তার (`agri-copilot`), লাইভ ভিডিও (`crop-health`), আবহাওয়া (`weather-advisory`), বাজার দর (`market-connect`), লাভ-খরচ (`krishi-profit`), বিশেষজ্ঞ (`expert-hub`, unread badge), সরকারি সুবিধা (`gov-schemes`), খামারের খাতা (`farmer-dossier`). Then "সব সেবা দেখুন" and the 16123 line as now.

## Not in this phase
Follow-up job, stage nudges, price-move alerts (Phase 13/14), Batch API, Gemini speech for the briefing (the phone's voice only).
