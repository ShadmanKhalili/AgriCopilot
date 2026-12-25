# Free tools plan, 25 December 2026
Aim: catch crop disease early and easily, raise profit, manage the farm. No new screens.
Made from 11 research notes (in `notes/`), one critic and one fact-check. Section 1 is live (PR #71, 25 December 2026): the alert is removed rather than replaced, and the ads question is still open. In section 2 only the prices (item 2) are built.

## 1. Repair first
| # | Repair | Proof |
|---|---|---|
| 1 | Hide the old market prices everywhere (Home, market, assistant, briefing, profit, planting, grading) | The source page has the same prices as archive copies from Sep 2024; the department's menu labels it "until June 2023" |
| 2 | Remove insect killers suggested for chilli anthracnose (fungus) and rice bacterial blight; correct wrong Bangla names | `src/data/diseaseKb.ts` |
| 3 | Give the AI the disease notes when no crop is chosen (the default) | `buildCropKnowledge('')` returns nothing |
| 4 | Replace the "fungal disease risk is high" alert | Its condition (humidity over 82%, dew point gap under 2.5) was met between 5 and 7 am on 71 to 77 of 77 days, 1 Dec to 15 Feb, five winters, in Munshiganj, Bogura and Rangpur (Open-Meteo archive) |
| 5 | Remove "50% off fertiliser" (no source found); relabel or remove soil pH and nitrogen; set `WEATHER_PAID_LOOKUPS_PER_DAY` inside Google's free amount; decide on ads (Open-Meteo is free only without ads) | `seedSchemes.ts:26`, `weather-budget.ts:12` |

## 2. Free additions, best first, all inside existing screens
1. **Potato blight watch**, Dec to Feb, only for farmers with potato in the farm book. "Check under the leaves and take a photo. Do not spray on this alone." Rule to try: two days in a row with 11+ hours at 90%+ humidity and lowest temperature 10 C or more. Replay: 0 to 15 days a winter. The British Hutton rule was too noisy (15 to 61 days). NOT validated against real outbreaks: needs an agriculture officer, and silence must never be shown as safe.
2. **Current official prices** from the department's dated daily sheets, six crops first. City retail prices, not farm-gate. Layouts differ by division and change; hide any row that fails a check or is over 3 days old. No reuse licence found: ask the department. **City shop prices of chilli, tomato and brinjal built 25 December 2026** (branch `division-prices`): eight divisional sheets a day, read by plain code (no AI) and each opened once; checked on 96 sheets from 10 November to 24 December. Only the day's price is used, because some offices fill in the older columns carelessly. Rajshahi and Rangpur print no tomato. **Live since 25 December 2026, onion and potato** (PR #72): Dhaka wholesale, shop price and week change from the department's daily sheet. A price is used only when the percentage printed beside it proves it. Compared on 118 days with the older-price columns of later sheets: 482 the same, 32 different, none of them a misread price. The other crops are on differently laid out divisional sheets and are not read yet.
3. **Officer handoff** in the result: when the AI is unsure, one tap to 16123 or the expert, and a visible 3-day recheck.
4. **Rain and wind line** in the 05:30 alert from the weather office's public feed (cap.bmd.gov.bd). Only rain and wind seen so far, by district.
5. **More free photo checks**: 3.1 Flash Lite as a real fallback. It shuts down on 7 May 2027.
6. **Accuracy test** on open Bangladesh field photos (rice, potato, chilli; CC BY 4.0), run on quiet days or a separate key.
7. **Khamari link** (BARC's free fertiliser app) on fertiliser tasks.
8. **Voice**: recorded clips by a Bangladeshi speaker, and fix the silent failure. Cloud voice later (needs billing).

## 3. Cut or fold away
Cut: microclimate radar simulator, model comparison, investor demo data in farmer files, unused World Bank call, last-year weather call. Fold lower: satellite, soil, grading, climate guide. Count screen opens before deleting more.

## Not adding
Radar flood maps, AI inside the phone, Gemini File Search, Pl@ntNet, FreeLLMAPI, Earth Engine, flood screen, lightning map, price forecasts, marketplaces, boro blast alert, Google flood API (waitlist).

## The gap no free tool fills
Nobody qualified has checked the advice. Name one agriculture officer or agronomist to sign off the notes and the alert wording.
