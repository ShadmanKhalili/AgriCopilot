# Phase 10 spec: actions (the assistant saves things, always asking first)

Shared contract for every agent working on Phase 10. Builds on `docs/PHASE9_ASSISTANT_SPEC.md` (read it first) and `docs/PLAN_ASSISTANT_FIRST.md` sections 3.2 and 4.

**Done when:** a spoken "আজ ৯০০ টাকার ইউরিয়া কিনলাম" ends with a saved ৳900 fertiliser cost in the farmer's active season after ONE tap on "হ্যাঁ", and Firestore rules refuse writes that don't belong to the farmer.

## Principles
1. **The server never writes farmer data in Phase 10.** Write tools only return a *proposal*. The app shows a yes/no card; on "হ্যাঁ" the app saves through the existing services (`seasons.ts`, `farmRecord.ts`, `farmTasks.ts`, `assistantMemory.ts`), so the existing Firestore rules check every write.
2. **One card per thing to save**, at most 3 per answer. Nothing is saved without a tap. "না" saves nothing.
3. **Numbers come from the farmer's own words.** The model must not invent an amount, date or quantity; if one is missing it asks instead of proposing.
4. The answer text says what will be saved and that it is saved only after "হ্যাঁ" (e.g. "আলুর মৌসুমে সার খরচ হিসেবে ৳৯০০ লিখব?").

## Response additions (`/api/assistant`)
```ts
interface AssistantResponse {            // Phase 9 fields unchanged
  text: string; toolCalls: {name: string; status: 'done'|'failed'}[]; sources: AssistantSource[]; model: string;
  proposals: AssistantProposal[];        // 0..3, NEW (always present, maybe empty)
  openScreens: OpenScreen[];             // 0..2, NEW (always present, maybe empty)
}

type AssistantProposal =
  | { id: string; kind: 'add_reminder'; title: string; dueDate: string /*YYYY-MM-DD, Dhaka*/; crop?: string }
  | { id: string; kind: 'log_cost'; seasonId: string | null; crop: string | null; category: ExpenseCategory; amount: number /*taka, integer 1..10,000,000*/; date: string; note?: string }
  | { id: string; kind: 'log_sale'; seasonId: string | null; crop: string | null; quantityMon: number; pricePerMon: number; buyerType?: string; date: string }
  | { id: string; kind: 'set_sowing_date'; seasonId: string | null; crop: string | null; sowingDate: string }
  | { id: string; kind: 'remember_fact'; text: string /*3..200*/; category: MemoryCategory };

type OpenScreen =
  | { screen: 'crop_doctor_camera' }
  | { screen: 'dose_calculator'; product?: string; crop?: string }
  | { screen: 'profit'; crop?: string }
  | { screen: 'expert_request'; seed: { category?: string; crop?: string; diagnosisSummary?: string } }  // subset of ExpertRequestSeed (src/utils/expertTypes.ts)
  | { screen: 'gov_schemes' }
  | { screen: 'weather' };
```
- `id`: short random id per proposal (`[A-Za-z0-9_-]{6,40}`).
- `ExpenseCategory` = `EXPENSE_CATEGORIES` in `src/utils/seasonMath.ts`; `MemoryCategory` = `MEMORY_CATEGORIES` in `_shared/assistant-memory-model.ts`; `buyerType` must be one the sale model accepts (`_shared/farm-record-model.ts`), else omitted.
- `seasonId`: the server resolves it for the verified uid from the farmer's saved seasons (one GET per turn). **Crop named:** the newest open (not harvested) season of that crop; for `log_sale` only, else the newest harvested season of that crop (sales come after the harvest); else `null` (a named crop is never put on another crop's season). **No crop named:** the active season (newest open one), else `null`. `crop` is that season's crop key (e.g. `paddy_boro`), else the asked crop's key, else `null`. The client re-checks that the season still exists and belongs to the farmer before saving; with `null` the card says there is no open season and offers "লাভ-খরচ খুলুন" (open profit) instead of "হ্যাঁ".
- Dates (Dhaka, YYYY-MM-DD) default to today when the farmer says "আজ" or gives no day; "গতকাল"/"yesterday" → yesterday; an explicit day is exactly YYYY-MM-DD (Bangla digits accepted; an ISO timestamp or a slash date is refused) and must be a real day. Never in the future and at most 730 days back (same as the client's `PAST_DATE_MAX_DAYS`), except reminders: today .. today + 365 (from `inDays` or `date`; "আগামীকাল"/"tomorrow" accepted). "কাল"/"পরশু" are ambiguous and refused. `propose_set_sowing_date` needs a day (no default).
- `add_reminder.crop` and the `crop` of open screens are crop keys (`canonicalCrop`, e.g. "আলু" → `potato`), ≤ 64 chars. `log_sale.buyerType` is omitted when the model's value is not one of `BUYER_TYPES`; the client saves an omitted one as `'other'` (the sale rule requires a buyer type).
- `remember_fact.text` is `cleanMemoryText` (3..200, refused not cut); the server also refuses text that looks like a phone / ID / account number (7+ digits in a run), an e-mail, a link, or a secret (password, PIN, OTP, NID ...).
- Identical proposals (same kind and fields) are shown once; a 4th proposal or a 3rd screen is refused (`failed`). The same screen is shown once.

## Amount guard: numbers must be the farmer's own
The server checks every number the model passes against what the farmer actually said, so a model that invents or garbles an amount cannot even propose it. The words checked are the farmer's latest message and their last 2 earlier `user` history turns (`farmerTextsOf` in `assistant-core.ts`, passed by `assistant.ts` as `farmerTexts`); the assistant's own earlier text never counts, and an empty list refuses everything.
- **Reading the words** (`farmerSaid` in `assistant-actions.ts`): Bangla digits to ASCII, commas removed (`১,২০০`, `1,00,000`), `৳` / `টাকা` ignored, decimals allowed; a digit followed by a multiplier also counts (`৫ হাজার` 5000, `সাড়ে ৩ হাজার` 3500, `2 lakh`). If the messages contain **no digit at all**, small number words are read instead (Bangla and English, compact table): `এক..দশ`, `এগারো..উনিশ`, `বিশ ত্রিশ চল্লিশ পঞ্চাশ ষাট সত্তর আশি নব্বই`, `পঁচিশ`, `শো/শত/শ` ×100, `হাজার` ×1000, `লাখ/লক্ষ` ×100000, `দেড়` 1.5, `আড়াই` 2.5, `সাড়ে X` X+0.5; and one..ten, twenty..ninety, hundred, thousand, lakh. Examples: `নয়শো` 900, `দেড় হাজার` 1500, `আড়াইশো` 250, `এক হাজার পাঁচশো` 1500, `nine hundred` 900.
- `propose_log_cost`: `amount` must be among the numbers said.
- `propose_log_sale`: `quantityMon` must be said, and `pricePerMon` must be said **or** equal `round(T / quantityMon)` for a total `T` the farmer said.
- An **explicit** `YYYY-MM-DD` (cost / sale / sowing date, reminder `date`) must have its day number said, or be the day a day word the farmer used points to (`আজ`/`today`, `গতকাল`/`yesterday`, `আগামীকাল`/`tomorrow`). A day word passed by the model (`today`, `yesterday` ...) needs no check, and the range checks (future, > 730 days, reminder window) run first.
- A failed check is `ToolArgError('amount_not_in_message: ask the farmer to say the amount')` (`date_not_in_message: ask the farmer which day` for a date), so the model asks instead of proposing.
- Expense category: besides the English names, Bangla words map to `EXPENSE_CATEGORIES` ids: সার / ইউরিয়া / টিএসপি / পটাশ / ডিএপি / জৈব সার → `fertilizer`; বীজ / চারা → `seeds`; কীটনাশক / ছত্রাকনাশক / বিষ → `pesticide`; সেচ / পানি → `irrigation`; মজুরি / কামলা / শ্রমিক → `labor`; চাষ / হাল / ট্রাক্টর → `tillage`.
- The seasons list is one GET with `pageSize=100` (the client's `SEASON_LIMIT`, no `orderBy`, which would drop seasons without `updatedAt`).

## "Saved" is only ever the tap
Saving happens only when the farmer taps "হ্যাঁ, সেভ করুন" on the card. If the farmer answers a proposal with "হ্যাঁ" / "yes" / "ঠিক আছে" in text or voice, the model must not propose again and must not claim a save: it tells them to tap the card (system instruction, `assistant-core.ts`). As a cheap server check, `runAssistantTurn` passes every answer through `stripSavedClaims` (`assistant-actions.ts`): a sentence that claims a save in the past tense (`সেভ হয়েছে`, `সেভ করা হয়েছে`, `লিখে রেখেছি`, `I saved it`, `has been saved` ...) and does not negate it (`হয়নি`, `not`, `nothing`) is replaced, once, by the `proposalsSentence` when cards exist, else by a neutral line saying nothing was saved by the assistant.

## Server tools (Gemini function declarations, added to Phase 9's read tools)
Write (return proposals, never write): `propose_add_reminder(title, inDays | date, crop?)`, `propose_log_cost(amount, category, crop?, date?, note?)`, `propose_log_sale(quantityMon, pricePerMon, crop?, buyerType?, date?)`, `propose_set_sowing_date(date, crop?)`, `propose_remember_fact(text, category)`.
Open: `open_screen(screen, product?, crop?, summary?, category?)` (`category`: an `EXPERT_CATEGORIES` id for `expert_request`, dropped when unknown; `summary` ≤ 1000 chars → `seed.diagnosisSummary`; `product` ≤ 100 chars).
Each executor validates and normalises its args server-side (same limits as the client services/rules), drops invalid ones with a `failed` toolCall, and adds valid ones to `proposals` / `openScreens`. Tool results tell the model "proposal shown to farmer; not saved until they tap yes" (they carry no proposal id, and `noSourceLabel: true`, so proposals and screens add nothing to `sources`). A bad argument throws `ToolArgError(reason)` (`_shared/assistant-actions.ts`): the call is `failed` and the model gets `{ error: 'invalid_arguments', reason }` so it can ask the farmer. When the model cannot finish after proposing, the response still carries the proposals, with one fixed line saying the card is saved only after "হ্যাঁ".

## Client
- `src/services/assistantActions.ts`: `executeProposal(uid, proposal): Promise<{ ok: true; savedId: string } | { ok: false; reason: 'no_season' | 'invalid' | 'offline' | 'denied' | 'error' }>` mapping:
  - `add_reminder` → `farmTasks` (new `addReminderTask(uid, {title, dueDate, crop?})`, task `kind: 'reminder'`; `firestore.rules` task create must accept `kind in ['follow_up','reminder']`, everything else unchanged; check Home task list and push reminders still handle the new kind).
  - `log_cost` → `seasons.addExpense(uid, seasonId, {category, amount, date, note})`.
  - `log_sale` → `farmRecord.addSale(uid, seasonId, {quantityMon, pricePerMon, buyerType, date})`.
  - `set_sowing_date` → update the season's `sowingDate` through `seasons.saveSeason` with the existing season (read it first).
  - `remember_fact` → `assistantMemory.addFact(uid, text, category)`.
  - Validates again on the client before calling the service.
- Saved conversation: after the farmer taps, append a short assistant message ("✓ সেভ হয়েছে: সার খরচ ৳৯০০" / "বাদ দেওয়া হলো") with `toolCalls: [{name: 'propose_log_cost', status: 'done'|'declined'|'failed'}]`. Proposals themselves are not persisted; a reloaded conversation shows only the text.
- UI: `ProposalCard` (yes/no, big buttons, Bangla numerals, Listen) under the assistant bubble; `OpenScreenButton` for each `openScreens` entry. A card can be answered once; it disables after.
- Open screens use `onOpenTab` plus, for the expert request, the existing `ExpertRequestSeed` path in `Layout.tsx`; for the dose calculator/profit, prefill only if the target component already accepts a prefill prop, else just open the tab.
- **What I remember** in Profile: list active facts (`listFacts`), edit text (`updateFact`), delete (`deleteFact`, with confirm), add a fact by hand (`addFact`), Bangla first, 375px.
