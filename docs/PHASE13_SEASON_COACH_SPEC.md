# Phase 13 spec: season coach

Shared contract for every agent working on Phase 13. Plan: `docs/PLAN_ASSISTANT_FIRST.md` 3.3, 3.4 and Phase 13.

**Done when:**
1. A farmer with a growing season (crop + sowing date) sees the season's progress on Home (day N, current stage, the stage due this week with a "হয়ে গেছে" tick), and the 05:30 briefing names a stage task due in the next 2 days.
2. Three days after a photo diagnosis, Home asks "পাতা এখন কেমন?"; one tap on an answer writes a recovery-log entry for that diagnosis and closes the follow-up.
3. "কী লাগাবেন?" shows a simple card of up to 3 crops for this month and place, each with plain reasons (season fit, zone risk, soil, price, the farmer's own past seasons), with no AI call.
4. A harvested season shows a summary: costs, sales, net, yield, and lessons compared with typical costs.

## Principles
- **Rules decide.** Stage timing comes from `src/data/cropCalendars.ts`; planting advice and season lessons are rule-built from data files and the farmer's records. No AI call in this phase. The existing AI planting analysis stays, one tap away.
- **Honest data.** New data tables (sowing windows, crop tolerances) are marked "general guidance pending agronomist review" like the calendars. Missing data = the reason is left out, never guessed.
- **One source for the season.** The active season (newest not-harvested, `pickActiveSeason` in `src/components/home/mySeasonView.ts`, same rule as the server) drives the calendar when it has a crop with a calendar and a sowing date. The old device crop plan (`useCropPlan`) is only used when there is no such season.
- Bangla first, Bangla numerals, 48px+ targets, 375px, dark mode.

## A. Stage tracking (client + data model)
- `SeasonProgress` (`netlify/functions/_shared/farm-record-model.ts`) gains `completedStages?: number[]` (integers 0..29, unique, sorted, ≤ 30); `cleanSeasonProgress` keeps it; `firestore.rules` `isValidSeason` allows the key (list, size ≤ 30); `farmRecord.updateSeasonProgress` saves it (local seasons too).
- `src/utils/seasonStage.ts` (pure, tested): `seasonStageView(season, todayStr)` → `{ calendarKey, dayN, stageIndex (current = last stage whose day ≤ dayN), stages: {index, title{bn,en}, dueDate, done, daysFromToday}[], dueSoon: stage[] (not done, daysFromToday −7..+7), progress 0..1, finished (dayN > durationDays) }` or null (no calendar key / no sowing date / not sown yet → `notSownYet` flag). Calendar key mapping reuses `mainCropForBenchmark` / the existing crop→calendar mapping (`paddy_boro` → `paddy`).
- `MySeasonCard` shows a slim progress bar with the current stage name, and the soonest due stage with a "হয়ে গেছে" button that writes `completedStages` to the season (optimistic, revert + toast on failure). Empty state also offers "কী লাগাবেন দেখুন" → `smart-planting`.
- `HomeCalendarTasks`: when the active season has a calendar + sowing date, it shows that season's due stages (ticks write to the season) and never the device crop plan; otherwise unchanged.

## B. Stage nudges (server)
- `farmer-context.ts`: season facts read `completedStages`; the next step skips done stages; add `dueSoon` = the first not-done stage due within 0..2 days (index, names, inDays).
- `briefing-model.ts`: a `dueSoon` stage becomes a headline candidate after a due task and before a `go` verdict ("আজ/কাল/পরশু: প্রথম কিস্তি ইউরিয়া দিন" style, from calendar text; numbers from it are in `numbersIn`); the season line still shows the next step. Tests.
- The assistant's `get_my_season` picks this up through the facts (no change needed beyond tests if it formats next step).

## C. Follow-ups feed the recovery log (client)
- `src/components/home/FollowUpCheck.tsx`: for an open `follow_up` task that is due (today or overdue), Home shows "পাতা এখন কেমন?" with three big answers: "ভালো হচ্ছে" / "একই রকম" / "খারাপ হচ্ছে", plus "ফসল দেখান" (→ crop doctor). A tap: `addRecoveryLog(uid, { diagnosisId, date: today, action: '', change: <answer text> })` when the task has a `diagnosisId` (else skip the log), then `markTaskDone`. "খারাপ হচ্ছে" then offers "বিশেষজ্ঞকে জিজ্ঞাসা করুন" (→ expert request with crop + "চিকিৎসার পরও খারাপ হচ্ছে" seed) and "৩ দিন পর আবার মনে করান" (`addFollowUpTask` with the same diagnosisId). "একই রকম" offers the 3-day reminder too. Failures: revert + toast.
- `HomeToday.tsx`: the task list renders `FollowUpCheck` for due follow-ups; reminders and not-yet-due tasks stay as now. Also mounts E's `HarvestSummaryNudge` (below) right after My season.

## D. What to plant (client, no AI)
- `src/data/plantingGuide.ts` (marked for agronomist review): per crop (paddy_boro, paddy_aman, potato, tomato, onion, brinjal, chili, maize, mustard, jute, wheat/lentil if benchmarks exist — only crops with a benchmark or calendar): sowing months (1–12), tolerance flags for `StressType` (flood/salinity/drought/cold: good/poor), soil fit (loam/clay/sandy …: good/ok/poor, matching the soil words the app stores), rotation family.
- `src/utils/plantingAdvice.ts` (pure, tested): `plantingAdvice({ month, districtRisks: StressType[], soilType?, pastSeasons: {crop, net?, harvestDate?}[], prices: {crop, low, high}[], benchmarks })` → up to 3 `{ crop, score, reasons: {kind: 'season'|'zone'|'soil'|'price'|'history'|'rotation', tone: 'good'|'warn', text{bn,en}}[] }`. Out of season → excluded. A poor zone tolerance → warn reason (not excluded unless two poor). Same crop as the last season of the same family → rotation warn. Past net profit of that crop → history reason with the amount. Typical profit per bigha from benchmarks (with the bulletin price where available) → price reason labelled "আনুমানিক".
- `src/components/planting/PlantingAdviceCard.tsx`: mounted at the top of `SmartPlanting.tsx`; inputs from app settings (district → `getDistrictClimateRisks`), the farmer profile soil type when known, `listSeasons` + totals for history, bulletin prices (`src/services/marketPrices.ts`). The existing AI analysis section moves under a "আরও বিস্তারিত (এআই বিশ্লেষণ)" disclosure, unchanged inside. "এই ফসলের মৌসুম শুরু করুন" → `krishi-profit`.

## E. End-of-season summary (client)
- `src/utils/seasonSummary.ts` (pure, tested): `seasonSummary({ season, expenses, sales, benchmark, landDecimals })` → totals (cost, sales, net), yield per bigha vs typical, per-category cost vs typical (`perBighaCosts` × bigha) with ≥ 20% over/under flagged, and up to 3 lesson lines (bn/en), e.g. "কীটনাশকে সাধারণের চেয়ে ৩০% বেশি খরচ হয়েছে।" Missing data → that part left out.
- `src/components/farmRecord/SeasonSummaryCard.tsx`: shown inside `SeasonCard` for a harvested season (Listen button, Bangla numerals).
- `src/components/home/HarvestSummaryNudge.tsx` (default export, props `{ lang; uid: string | null; onNavigate: (tab: Tab) => void }`): when a season was harvested in the last 21 days, a small card "মৌসুমের হিসাব দেখুন" with net and one lesson → `farmer-dossier`. Lazy loads services.

## Not in this phase
Price-move alerts and selling advice (Phase 14); a server follow-up push beyond the existing 07:00 task push.
