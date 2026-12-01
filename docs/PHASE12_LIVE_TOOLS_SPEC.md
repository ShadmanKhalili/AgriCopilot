# Phase 12 spec: live video and voice call with tools and memory

Shared contract for every agent working on Phase 12. Builds on `docs/PHASE9_ASSISTANT_SPEC.md` and `docs/PHASE10_ACTIONS_SPEC.md` (read both). Plan: `docs/PLAN_ASSISTANT_FIRST.md` 3.2, 5.1 ("Live with tools"), Phase 12.

**Done when:** during live video, the farmer says "৩ দিন পর এটা আবার দেখতে মনে করিয়ে দিও"; a yes/no card appears on the live screen; after one tap on "হ্যাঁ" the reminder is saved (same service as Phase 10). When the session ends, a short summary appears in the Krishi Sathi conversation and in the farmer's timeline.

## Principles (same as Phases 9-10)
1. **The token locks the tools.** The server puts the tool list in the Live token's locked config, so the browser cannot add its own tools. The browser never sends instructions or tools.
2. **Tools run on the server, for the verified uid only**, through the same executors as `/api/assistant` (`createAssistantTools`). Write tools only return proposals; nothing is saved without the farmer's tap on the card. Numbers in a proposal must be in the farmer's own recent words (the Phase 10 amount guard), here taken from the Live input transcription.
3. **Rules decide, the AI explains.** Spray/irrigate/fertilise come from the rules tool, never from the model.
4. **Memory:** the server builds the farmer context (`loadFarmerFacts` + `formatFarmerContext`, includes remembered facts) into the token's system instruction; the client's old `farmContext` text is only a fallback when the server facts fail.
5. A failure in a tool or the summary never ends or blocks the live session.

## Server
### Live token (`_shared/live-token.ts`, `gemini-live-token.ts`, `_shared/live-instructions.ts`)
- `buildLiveTokenParams` sets `config.tools = [{ functionDeclarations: LIVE_TOOL_DECLARATIONS }]` inside `liveConnectConstraints.config` (locked like the other fields; remove `'tools'` from `lockAdditionalFields` only if it would conflict — the tool list must stay locked to exactly the server's list). If Gemini rejects the token because of the tools, mint once without tools (session works as before, no tools) — same pattern as the compression fallback; log a warning.
- `LIVE_TOOL_DECLARATIONS` (new `_shared/live-tools.ts`): the Phase 9 read tools + Phase 10 `propose_*` tools + `open_screen`, reusing `TOOL_DECLARATIONS` from `assistant-tools.ts` (convert the schema format only if the Live API needs it; it accepts the same function declaration format).
- Farmer context: `gemini-live-token.ts` (and the Express mirror in `server.ts`) loads `loadFarmerFacts(uid, { adminFetch, timeoutMs: 2500 })` and passes `formatFarmerContext(facts, …)` to the instruction builder as the farm context (capped like now, `MAX_FARM_CONTEXT_CHARS`, farmer text inside `quoted()`); on failure or empty, the client's `farmContext` is used as today.
- `live-instructions.ts`: append one shared block to every template (video quick/deep, voice): you have tools; use `get_today_farm_actions` for spray/irrigate/fertilise questions and repeat its verdict; numbers only from tools or the context; to save anything call a `propose_*` tool, then say a card is on the screen and it is saved only when the farmer taps "হ্যাঁ"; never say it is saved; if the farmer says "হ্যাঁ" aloud, tell them to tap the card; never invent an amount or date — ask. Keep the existing templates' wording otherwise.

### Tool endpoint `POST /api/live-tool` (`netlify/functions/live-tool.ts`, core in `_shared/live-tools.ts`)
- Auth + App Check exactly like `assistant.ts` (guests allowed). `config.rateLimit` 60 per 60 s per IP. Body ≤ 16 KB:
```ts
interface LiveToolRequest {
  name: string;                         // must be in LIVE_TOOL_DECLARATIONS
  args: Record<string, unknown>;        // ≤ 4 KB as JSON
  lang: 'bn' | 'en';
  farmerTexts: string[];                // last ≤ 3 farmer utterances (Live input transcription), each ≤ 2000 chars, newest last
  location?: { lat: number; lon: number };
  today?: <same as /api/assistant `today`, validateTodayReading>;
}
interface LiveToolResponse {
  status: 'done' | 'failed';
  response: Record<string, unknown>;    // what the client sends back to Gemini as the functionResponse `response` (the tool result, or { error: 'invalid_arguments', reason })
  proposal?: AssistantProposal;         // when a propose_* tool succeeded (same shape as Phase 10)
  openScreen?: OpenScreen;              // when open_screen succeeded
  sources: AssistantSource[];
}
```
- Per call: `loadFarmerFacts` (budget 2.5 s), `createAssistantTools({ uid, lang, facts, location, reading, farmerTexts, deps })`, run the one tool with a 6 s timeout, read `runner.actions()` for the proposal / screen. The tool result sent to the model never contains the proposal id. Not charged to the farmer's daily quota (the session was charged); no Gemini call is made here. Unknown tool → 400. Errors never leak details. Mirror in `server.ts` (with a limiter); add to `function-surface.test.ts`.

### Session summary `POST /api/live-summary` (`netlify/functions/live-summary.ts`, core `_shared/live-summary.ts`)
- Auth + App Check like `assistant.ts`. Body ≤ 24 KB: `{ lang, kind: 'video'|'voice', turns: {role:'user'|'assistant', text}[] (≤ 40, each ≤ 1000 chars, oldest first), actions: {name: string, status: 'done'|'declined'|'failed'|'proposed'}[] (≤ 10) }`.
- Charges ONE `text` unit + `chargeGlobalAiCall` (like one assistant turn); limit/capacity errors as in `/api/assistant` (429 with `limit`, 503 `daily_capacity`).
- `gemini-3.5-flash-lite`, JSON output `{ summary: string }`: 1–3 short sentences in `lang`, ≤ 400 chars: what the farmer asked, what the assistant said the likely problem / advice was, what was saved or proposed. Only from the turns (farmer text is data, `quoted()`); refuse (fall back) when it contains a number that is not in the turns (reuse the number extraction from `briefing-model.ts` if practical). Returns `{ summary, source: 'ai' | 'rules' }`; on AI failure or rejection returns a rule summary built from the turns (first farmer question, last assistant sentence, actions) with `source: 'rules'` — the unit is still charged once the model was called; when the charge itself fails, return the error.

## Client
### Shared pieces (one owner)
- `src/services/liveTools.ts`: `callLiveTool(req: LiveToolRequest, signal?): Promise<LiveToolResponse>` (ID token + App Check like `askAssistant`, no aiQueue slot, 8 s timeout; on any failure returns `{ status:'failed', response:{ error:'tool_unavailable' }, sources:[] }`, never throws).
- `src/utils/liveToolCalls.ts` (pure, tested): `readToolCalls(message)` → `{id, name, args}[]` from `message.toolCall.functionCalls`; `readCancelledIds(message)` from `message.toolCallCancellation.ids`; `toFunctionResponses(results)` → `[{ id, name, response }]`; per-session cap `MAX_LIVE_TOOL_CALLS = 20` (calls over it get `{ error: 'too_many_tool_calls' }` without a request); `recentFarmerTexts(turns, 3)`.
- `src/hooks/useLiveTools.ts`: `useLiveTools({ lang, uid, getSession: () => session | null, getFarmerTurns: () => {role,text}[], location, getToday })` returns `{ handleMessage(message): boolean /*true if it was a tool message*/, cards: LiveCard[], dismissCard(id), actions: {name,status}[], reset() }`. On a tool call: runs the calls in parallel through `callLiveTool`, sends ONE `session.sendToolResponse({ functionResponses })` for the batch (skip cancelled ids), adds proposal cards / open-screen buttons to `cards` (max 3 visible, newest first), records `actions` (proposal → 'proposed', then 'done'/'declined'/'failed' after the tap).
- `src/components/live/LiveActionCards.tsx`: overlay for the live screens rendering Phase 10's `ProposalCard` (with `useProposalFlow` / `executeProposal`, so saving and the saved-conversation message work exactly as in the assistant) and `OpenScreenButton`; big buttons, readable over video (solid card background), dismiss "✕", 375px, does not cover the stop button. Opening a screen ends the live session first (the parent passes `onOpenScreen`).
- `src/services/liveSummary.ts`: `saveLiveSummary({ uid, lang, kind, turns, actions })`: skip when there is no farmer turn; POST `/api/live-summary`; on failure build the same rule summary locally; append to the main assistant thread (`appendMessage`, role 'assistant', channel 'live', text "লাইভ ভিডিও: …" / "লাইভ কল: …", toolCalls = actions) and record a timeline event via `recordFarmerInteractionEvent` (check the right `eventType`, e.g. 'voice_consultation'; guests are already skipped there). Never throws.

### Wiring (one owner): `LiveVideoCopilot.tsx`, `LiveExpertCall.tsx`
- In each `onmessage`, call `liveTools.handleMessage(message)` first (tool messages carry no audio). While a tool call is in flight, show the existing "analyzing" state.
- Mount `LiveActionCards` over the live view. `onOpenScreen` stops the session, then navigates (`onOpenTab` / existing navigation props).
- On session stop (farmer presses stop, or the session ends), call `saveLiveSummary` once per session with the transcript turns and `liveTools.actions`; then `reset()`.
- The connect config sent by the browser stays without tools/instructions (the token carries them). Reconnects (`liveSession.ts` resume) keep the same tools automatically (same token config); pending tool calls at a drop are answered as failed.

## Not in this phase
Season coach nudges, follow-up questions (Phase 13). Expert human calls (LiveExpertCall is the AI voice call; real experts stay as they are).
