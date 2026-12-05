# Phase 15 spec: bring back the rest, rebuilt with real data

Shared contract for every agent working on Phase 15. Plan: `docs/PLAN_ASSISTANT_FIRST.md` Phase 15 (items 1–5). Items 6 (a second official price source) and 7 (buyer and wholesaler directory) are **not** in this phase: 6 needs the owner to name a reliable source, 7 is parked by the owner.

**Done when:**
1. Home shows a small price strip from the real government bulletin (dated), and nothing invented.
2. Satellite field health shows a reading only when it is real Sentinel-2 data; in Simple mode a model estimate is never shown as a field reading.
3. When a farmer starts a season or opens "কী লাগাবেন?", they see climate-resilient varieties for their area's risks (upazila where known, else district), each with its BRRI/BINA/BARI source.
4. Experts get a push notification when a new request they can take arrives.
5. A farmer can send a correction request about their farm record; it lands in an admin queue, the admin resolves it, and the farmer sees the status.

## Principles (as before)
- Real data or nothing; estimates labelled. No new AI calls.
- New data tables are marked "general guidance pending agronomist review" and cite the source per row. Never invent a variety name, a release year or a tolerance: only include varieties you are confident are real releases with that tolerance; leave fields out rather than guess.
- Bangla first, Bangla numerals, 48px+ targets, 375px, dark mode, Listen on new farmer cards.
- Entry bundle stays ≤ 445 kB (currently 444.5 kB): anything new on Home is lazy-loaded.
- Guests: same rules as before (guests never get server writes they could not have before).

## 1. Home price strip (owner: agent P)
- `src/components/home/PriceStrip.tsx` (lazy in `HomeToday.tsx`, below TodayLightsRow): up to 3 bulletin items — the farmer's main crop first when the bulletin lists it (reuse `CROP_TO_COMMODITY` / `commodityForCrop` from `netlify/functions/_shared/price-trend.ts` and the existing `src/services/marketPrices.ts` fetch/cache), then fixed staples (rice, onion, potato if listed). Each: name, ৳low–high/কেজি, and the bulletin date ("সরকারি দর, ৫ ডিসেম্বর"); when the date is unknown say "সর্বশেষ সরকারি দর" without a date. A 7-day arrow only when `priceHistory` has enough data (reuse `priceTrend`); no arrow otherwise. Tap → `market-connect`. On failure the strip hides itself (no error box on Home).
- Do not show the old `LiveMandiTicker` in Simple mode (check Layout; Full mode unchanged).

## 2. Satellite field health, real only (owner: agent P)
- `SatelliteHealth.tsx`: in Simple mode, when the result is not `sentinel_2` observed, show a plain empty state ("এই জায়গার স্যাটেলাইট ছবি এখন পাওয়া যায়নি") and no estimated NDVI numbers/charts. Full mode keeps the estimate, clearly labelled as a model estimate (as today). Observed readings show the image date and cloud cover if the API returns them.
- Home and the assistant never present an estimate as a field reading (check `assistant-tools.ts` / farmer facts for any NDVI use; if an estimate can reach them, drop it or label it).

## 3. Climate-resilient varieties by area (owner: agent V)
- `src/data/resilientVarieties.ts`: rows `{ crop, name: {bn, en}, stresses: StressType[], season?, source: 'BRRI' | 'BINA' | 'BARI' | 'BJRI', note? }`, only well-established releases (e.g. BRRI dhan for salinity/submergence/drought). Marked for agronomist review. Reconcile with the varieties already in `ClimateResilienceGuide.tsx` / `cropCalendars.ts` / `farmerProfiler.ts` so there is one table (the guide reads from it).
- `src/data/upazilaRisks.ts` (optional, small): upazila-level overrides only where well known (e.g. coastal saline upazilas of Khulna/Satkhira/Bagerhat, haor upazilas), marked for review; `areaRisks(district, upazila)` in `src/utils/climateZones.ts` uses the override, else the district risks.
- `src/utils/varietyAdvice.ts` (pure, tested): `varietiesFor({ crop, risks, month? })` → up to 3 rows with a reason line.
- UI: in `PlantingAdviceCard` each suggested crop can expand "সহনশীল জাত" with the varieties for the area; and when a season has a crop and no sowing date (the Phase 13 sowing prompt in `HomeCalendarTasks`), a one-line "আপনার এলাকার জন্য সহনশীল জাত: …" with a link to the guide. Source label on every variety.

## 4. Expert alerts (owner: agent E)
- Server `POST /api/expert-alert` (`netlify/functions/expert-alert.ts`, core in `_shared/`): auth + App Check like other functions; body `{ requestId }`. Verifies with the admin REST helper that the request exists, was created by the caller in the last 10 minutes, and has not alerted yet (mark `alertedAt` on the request server-side). Finds active experts who match (same rules the app uses to list requests to experts: specialty/crop/area if any; otherwise all active experts, capped at 30), loads their push subscriptions (same storage as `push-daily` / `push-send`), and sends a short push ("নতুন প্রশ্ন: ধান · খুলনা") with no farmer personal data. Rate limit per IP and per uid (e.g. 10/hour). Never leaks details. Mirror in `server.ts`; add to `function-surface.test.ts`.
- Client: after `expertService` creates a request, fire-and-forget the call (failure never blocks the farmer). Expert side: the existing push opt-in must work for expert accounts (check `public/push-sw.js` handles a click to the expert inbox URL).
- Rules: the `alertedAt` field is server-written only (rules must keep clients from writing it).

## 5. Correction requests queue (owner: agent Q)
- Collection `record_corrections/{id}`: `{ uid, createdAt, topic: 'season' | 'sale' | 'expense' | 'plot' | 'score' | 'other', refId?, message (≤ 1000 chars), status: 'open' | 'resolved' | 'rejected', adminNote?, resolvedAt?, resolvedBy? }`. Rules: a signed-in non-guest farmer can create their own (status 'open', no admin fields), read their own; admins (existing admin role check) read all and update status/adminNote/resolvedAt/resolvedBy only. Max 5 open per farmer (client check + rules can't count — note it; optionally a server function if simple). Tests for the pure validation.
- Farmer UI: replace the current "not supported" appeal modal in `FarmerDossier.tsx` with a short form (topic chips, optional item, message, voice input via the existing MicButton if easy) and a "আমার আবেদন" list with status. Guests see "আবেদন করতে প্রবেশ করুন".
- Admin UI: a "সংশোধন আবেদন" queue in `AdminDashboard.tsx` (or a lazy sub-component): open first, resolve/reject with a note.

## Not in this phase
A second price source (needs the owner); buyer/wholesaler directory (parked); automatic record edits from an appeal (the admin edits manually).
