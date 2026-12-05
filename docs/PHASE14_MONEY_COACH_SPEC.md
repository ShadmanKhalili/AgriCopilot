# Phase 14 spec: money coach

Shared contract for every agent working on Phase 14. Plan: `docs/PLAN_ASSISTANT_FIRST.md` 3.5 and Phase 14. Builds on Phase 13 (`docs/PHASE13_SEASON_COACH_SPEC.md`).

**Done when:**
1. During a season, Home and the season card show an estimated profit for the season (range, labelled "আনুমানিক") that changes as costs and sales are added, and costs that are 20%+ over typical are flagged.
2. The server stores the government bulletin price once a day; Market shows "কখন বেচবেন?" for the farmer's crop with the price trend and a plain, rule-built hint, labelled an estimate, or says honestly that there is not enough price history yet.
3. Schemes use the farmer's land size and tenure (from plots, or two quick questions when there are none), and the farm record has a lender view: seasons, costs, sales, net, yields and the server score, with every figure's source labelled.
4. The assistant answers "এবার লাভ কত হবে?" and "আলু এখন বেচব না রাখব?" from tools, with the same numbers as the screens.

## Principles (same as before)
- **Rules decide, no AI in money numbers.** Forecasts, trends and sell hints are pure, tested functions. The AI only narrates tool results.
- **Honest labels.** Three sources, always labelled: সরকারি তথ্য (bulletin), আপনার হিসাব (the farmer's own entries), আনুমানিক (our estimate from benchmarks/trends). Never "the price will rise". Missing data = that part is left out or says "তথ্য নেই", never guessed.
- **Benchmarks** come from `src/data/cropBenchmarks.ts` (still pending agronomist review; keep the existing note).
- Bangla first, Bangla numerals, 48px+ targets, 375px, dark mode, Listen on new cards.
- Pure logic that both server and client need lives in `netlify/functions/_shared/` and the client imports it (as `seasonStage.ts` already does with `farm-record-model`).

## A. Profit forecast and cost check (owner: agent A)
- `netlify/functions/_shared/money-model.ts` (pure, tested):
  `seasonForecast({ season, expenses, sales, benchmark, landDecimals, today, marketPrice?: { perMon: number, source: 'bulletin' | 'local' } })` →
  `{ costSoFar, salesSoFar, expectedCost: { low, high }, expectedYieldMon: { low, high }, pricePerMon: { value, source: 'sales' | 'farmer' | 'local' | 'bulletin' | 'benchmark' }, expectedNet: { low, high }, costChecks: { item, spent, typical, ratio, flag: 'over' | 'ok' }[], confidence: 'low' | 'medium' | 'high', missing: string[] }`
  - Expected cost = max(spent, typical total for the land) with a ±10% band; once harvested, cost/sales are actuals (range collapses).
  - Yield: the season's planned yield if set, else benchmark × land; band ±15%. Price priority: average of the season's sales → the farmer's expected price → local farmer-reported average → bulletin (converted to per mon, farm-gate discount as the existing profit calculator does, if it does) → benchmark.
  - Cost check per benchmark cost item (reuse `EXPENSE_TO_BENCHMARK_ITEM` from `src/utils/seasonSummary.ts` — move it into money-model and re-export from seasonSummary if needed): flag 'over' when spent ≥ 120% of the typical full-season amount for that item. Never flag 'under' mid-season.
  - Confidence: low with no sowing date and no costs; high when costs exist for ≥ 3 items and a real price source (sales/local/bulletin).
- Client: `MySeasonCard` adds one line "আনুমানিক লাভ: ৳X–Y" (or "আনুমানিক ক্ষতি") with a small "কীভাবে?" disclosure listing the inputs and their source labels; over-typical items shown as a warn line ("সারে সাধারণের চেয়ে ৩০% বেশি খরচ"). `SeasonCard` (farm record) shows the same forecast panel for not-harvested seasons (harvested seasons keep Phase 13's summary). Lazy-load anything heavy so the entry bundle stays ≤ 445 kB.

## B. Price history and when to sell (owner: agent B)
- Scheduled function `netlify/functions/price-snapshot.ts` (`config.schedule` once a day, e.g. '15 6 * * *' UTC = 12:15 Dhaka, after the bulletin updates): fetch the DAM bulletin with the existing parsing in `_shared/market-prices.ts` (`parseBulletin`, `parseBulletinDate`, `matchCommodities`), and write `priceHistory/{bulletinDate}` = `{ date, items: { [commodityKey]: { low, high, unit } }, fetchedAt }` via the admin REST helper already used by other functions. Skip when the bulletin date is unknown or already stored. Never throws; logs a warning. Keep at most 400 docs (delete oldest beyond that, or note why not).
- `firestore.rules`: `priceHistory/{day}` readable by anyone signed in (guests included), writable by nobody.
- `netlify/functions/_shared/price-trend.ts` (pure, tested): `priceTrend(points: { date, low, high }[], today)` → `{ latest, change14d: % | null, change30d: % | null, direction: 'up' | 'down' | 'flat' | 'unknown', enoughData }` (enough = ≥ 5 points spanning ≥ 10 days; flat = within ±5%). `sellHint({ trend, storable, localPrice? })` → `{ tone, text: { bn, en } }`: up + storable → "দাম গত ২ সপ্তাহে ৮% বেড়েছে। ভালোভাবে রাখা গেলে কিছুদিন অপেক্ষা করার কথা ভাবতে পারেন। দাম আবার কমতেও পারে।"; down → "দাম কমছে; বিক্রির পরিকল্পনা থাকলে দেরি না করাই ভালো হতে পারে।"; flat; not storable (tomato, brinjal, leafy) → "এই ফসল বেশিদিন রাখা যায় না" + trend only; not enough data → "এখনো যথেষ্ট দামের তথ্য জমেনি (X দিনের তথ্য আছে)". A storable list lives in the same file, marked for agronomist review.
- Client: `src/services/priceHistory.ts` (reads the last 60 docs, cached like the bulletin) and `src/components/market/SellTimingCard.tsx` mounted near the top of `MarketConnect.tsx` for the farmer's main crop (with a small crop switcher among bulletin crops): sparkline of the bulletin mid price (simple SVG, no new chart library), the hint, the local farmer-reported price when the area summary has one, and source labels. Listen button.

## C. Land, tenure, schemes and the lender view (owner: agent C)
- `src/utils/landFacts.ts` (pure, tested): `landFactsFromPlots(plots)` → `{ landDecimals, tenure: 'owner' | 'tenant' | null }` (all own → owner; all lease/sharecrop → tenant; mixed or none → null). Plots win over the quick answers.
- Quick answers when there are no plots: in `GovSchemes.tsx`, a small card "আপনার জমির কথা বলুন" with two big questions: how much land (unit chips + number, reuse `TactileStepper`/existing inputs) and "জমি নিজের, না বর্গা/লিজ?". Save them where the farmer profile already lives (check the Phase 8 server profile and its rules; add `landDecimals?: number` and `landTenure?: 'owner' | 'tenant'` with validation and rules), or locally for guests. `matchSchemes` then gets `landDecimals` and `tenure`. Show "জমির তথ্য বদলান" to edit.
- Lender view: in `FarmerDossier.tsx` / `FarmRecordPrint.tsx` add "ঋণের জন্য হিসাব" (lender view) mode: farmer name/area, plots with tenure, the last up-to-3 seasons with cost, sales, net, yield per bigha, a total row, the server record score (existing `RecordScoreCard` data), the date range covered, and a footer explaining sources ("কৃষকের নিজের লেখা হিসাব; অ্যাপ যাচাই করেনি" for entries, server score as calculated). No AI text, no forecasts in this view (actuals only). Printable at A4 and readable at 375px.

## D. Assistant integration (after A and B; owner: main session or one agent)
- `assistant-tools.ts`: `get_my_money` adds the active season's forecast (from money-model) and over-typical items; new read tool `get_price_trend({ crop })` returning the trend, hint text and sources from priceHistory. Add to `TOOL_DECLARATIONS` (so Live gets it too) and tests; `function-surface`/declaration tests updated.

## Not in this phase
Loan applications or sharing the record with a lender from the app; a second price source; price push alerts.
