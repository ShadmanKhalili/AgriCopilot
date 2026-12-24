# Adversarial check and improvement phases, 24 December 2026

The owner asked for agents that try to break the app, a phased plan from their
suggestions, all phases built, and a second round of checks at the end.

Branch: `adversarial-improvements` (local only). Nothing here has been pushed,
released, or applied to the live database.

## Rules for this work
- No push to GitHub, no release, no change to the live database or its rules.
- No sign-in and no guest start on the local copy: it uses the live database.
- Every finding is checked by hand in the code before anything is changed.
- One commit per step.

## Decisions made for the owner
| # | Decision | Why |
|---|---|---|
| 1 | The branch stays on this computer and is not pushed. | A pull request makes a preview site that uses the live keys and database. |
| 2 | Five read-only agents, each with its own area. | Each one can go deep, and they cannot overwrite each other's work. |
| 3 | The UN's 25 MB boundary file was not downloaded. | The question about it was not answered yes. The six upazilas keep the district's position. |
| 4 | The storm, heat and disease warning sits right above the weather lights on Home. | A farmer who never opens Weather still sees it. |
| 5 | Hours with missing readings are left out of the advice. | A guess must not become "safe to spray". |
| 6 | Home reads the weather again after 15 minutes. An old reading is kept only the same day and under 6 hours. | Old advice must not look new. |
| 7 | Pesticide doses and waiting days are removed from AI answers and example cases. | The app cannot know the product or its label. |
| 8 | A guest who signs in keeps the same account. Moving to an account that already exists is asked first. | No record is left behind without the farmer knowing. |
| 9 | Live video and voice stop after 10 s on another screen, 30 s in the background or 4 minutes of silence. | Camera, microphone and shared cost. |
| 10 | Costs above sales are not called a loss while crop is unsold. The lender page keeps the totals and says why. | It is not a loss yet. |
| 11 | Amounts said in words are accepted next to digits. | Farmers say "পাঁচ হাজার". |
| 12 | Paddy, tomato, onion, brinjal and chilli ask for the transplanting day. | The calendars count from that day. Separate Boro and Aman calendars need an agronomist. |
| 13 | All guests together may use at most 80% of the day's shared AI budget. Phone networks using IPv6 are counted per block. | Bulk guest accounts cannot stop registered farmers. |
| 14 | One AI answer proves at most 3 diseases, in one area. A new account waits 24 hours before a disease report. | False area alerts. |
| 15 | Sign-out clears everything personal from the phone, turns alerts off and reloads. It asks first if something was not sent. | Phones are shared. |
| 16 | Hours and call price of 16123 are removed until the owner confirms them. | The app said two different things. |
| 17 | The satellite picture shows its date. No stage advice from a picture older than 14 days. | The crop has moved on. |
| 18 | The broken five-year average is removed. Last year's same day stays. | It never worked. |
| 19 | The price page is now "how much you can use each day". Nothing is for sale and nothing unbuilt is promised. | It sold features that do not exist. The owner can bring a plan back later. |
| 20 | The fertiliser card no longer says a Farmer Card is needed or that the price is 25-40% of the world price. | No source was found. |
| 21 | Schemes with the same subject under different names are shown once. A checked one is kept over an AI-found one. | 22 cards were 15 schemes. Nothing is deleted from the database. |
| 22 | An advice sheet is kept on the phone and listed under the crop doctor. | The app said "saved" but no screen showed it. |
| 23 | Two phones: a value this phone did not change gives way to the newer one. | Phones overwrote each other. |
| 24 | The app keeps its own files after the first visit, plus the farm record unless data saver is on. | It opens without internet the next time. |
| 25 | Task reminders go out in six passes from 07:00 to 07:25. A phone that does not answer is tried twice. | One pass could stop partway. |
| 26 | The briefing list starts at a different place each day. | The same farmers would be left out every day once there are over 1,000. |
| 27 | "Forgot your password?" was added in round 2, with Firebase's own standard email. | Without it a farmer who forgets the password loses the farm book. The email's wording can be changed in Firebase. |
| 28 | A farmer's own daily allowance is counted before the budget everybody shares. A call that will be refused is looked at first and costs nothing. | One person's burst must not use up the others' budget. |
| 29 | Paid weather is asked for places in and around Bangladesh only, at most 3,000 times a day. After that the free forecast is used. | Cost. |
| 30 | An account may have 40 open expert requests and 3 expert applications. The expert's inbox shows the newest first and can load more. | Nobody can bury real requests. Needs the new rules and index. |
| 31 | "Can spray" needs 12 dry hours after spraying. No spraying between 18:00 and 06:00; the last start is 17:00. | Rain washes it off. An agronomist should confirm the 12 hours. |
| 32 | The morning text is written by the app's own rules. The AI may only choose and order the app's own sentences, and this is off unless `BRIEFING_AI_DAILY_MAX` is set. | Known words could be put together into the opposite of a warning. It also saves up to 500 AI calls a day. |
| 33 | Every AI answer goes through the dose filter: amounts of medicine and fertiliser, and waiting days before harvest, become "as the label says". | Same reason as 7. |
| 34 | A crop that failed counts its costs as a loss. A crop that is not sold is never called a loss. | A lender or farmer must see the true picture. |
| 35 | A guessed amount ("দুই-তিন হাজার", "হাজার পাঁচেক") or a number word the app does not know is not written down. The assistant asks for the exact figure. | A wrong amount in the farm book is worse than a question. |
| 36 | A checked government scheme always shows the checked text, not the older text in the database. Topics without a Bangla name are hidden. | The old text held claims without a source. |
| 37 | "Get it again" never deletes what is saved and uses no AI call. | A lost signal must not cost the farmer the old data. |
| 38 | Task reminders wait until the record of who was told can be written. | Better a few minutes late than six times. |
| 39 | If a sign-in ends from outside (a changed password), kept advice sheets wait on that phone for their owner. Nobody else sees them. | They exist nowhere else. |
| 40 | Other sites cannot show the live app inside their page. The AI Studio preview still can. | Protects taps from being hijacked. |

## Status
- Round 1: five agents reported (A advice, B security, C farmer experience, D reliability, E money and experts). Each finding below was checked by hand in the code before it was changed.
- Phases 1 to 4 are built, one commit per step.
- Round 2: five agents attacked the whole app again, their findings were fixed, and they checked the fixes. See the end of this file.

## Findings
| # | Level | Where | Problem | Checked |
|---|---|---|---|---|
| A1 | High | `_shared/farm-actions.ts` `dayConditionsFromFeed`, `todayConditionsFromFeed` | Google feed times are UTC, daily dates are Dhaka days. At 05:30 the day's row is not found, so the briefing judges spraying on dawn wind and heat. | Yes |
| A2 | High | `src/services/ai.ts` deep and photo prompts | The deep prompt allows a dose "if sure"; the photo prompt has no dose ban. Nothing filters doses from the answer. | Yes |
| A3 | High | `ClimateResilienceGuide.tsx` (also neem rate in `LiveVideoCopilot.tsx`) | Fixed fertiliser and spray recipes with amounts. | Yes |
| A4 | High | `weathernext-3.ts` (two places), `SevereWeatherAlerts.tsx` | Blight alert tells farmers to spray before any disease shows. | Yes |
| A5 | High | `cropCalendars.ts`, `SeasonCard.tsx`, `CropLifecycleCalendar.tsx` | Rice calendar day 1 is transplanting, but the app asks for the sowing date. One calendar for Boro and Aman. | Yes |
| A6 | Medium | `MicroclimateRadarSimulator.tsx` | Own spray and fertiliser limits that can contradict Home. | Yes |
| A7 | Medium | `weathernext-3.ts` | Missing rain chance becomes 0, missing temperature 28, humidity 60. | Yes |
| A8 | Medium | `sentinel.ts`, `SatelliteReading.tsx` | Clearest image of 30 days, shown without its date. | Yes (server) |
| A9 | Low | `WeatherAdvisory.tsx`, `historical-data.ts` | Five-year request is over the 400-day limit, so it always fails. | Yes |
| B1 | High | `gemini-live-token.ts`, `_shared/live-token.ts` | The shared daily AI allowance is charged before the request is checked. | Yes |
| B2 | High | `_shared/diagnosis-receipt.ts`, `area-report.ts` | One answer naming many diseases gives proof for false area reports. | Yes |
| B3 | Medium | `AuthProvider.tsx` sign-out | Phone alerts stay on for the old account. | Yes |
| B4 | Medium | `Layout.tsx`, device storage | Photos, chat and farm data stay on a shared phone after sign-out. | Yes |
| B5 | Medium | `firestore.rules` | A suspended expert keeps access to open cases. Needs the rules published. | Yes |
| B6 | Low | `expertService.ts`, `firestore.rules` | Expert inbox has no limit; unverified email counts as registered. | Yes |
| B7 | Low | `firestore.rules` | Some records accept extra or very large fields. Needs the rules published. | Yes |
| C1 | High | `Layout.tsx`, `OfflineBanner.tsx`, `OfflineIndicator.tsx` | Two offline notices cover the header and the bottom menu, in technical words. | Yes |
| C2 | High | `HomeToday.tsx` | Home leaves out the weather warning that the Weather screen shows. | Yes |
| C3 | Medium | `SevereWeatherAlerts.tsx` | The end time of a warning reads as if it is over; the source is in English. | Yes |
| C4 | High | `AuthModal.tsx`, `ExpertHub.tsx`, `ErrorBoundary.tsx` | Sign-in and crash messages come out as raw English. | Yes |
| C5 | Medium | `GovSchemes.tsx` | 22 schemes with repeats, shown twice. | Yes |
| C6 | Medium | `AuthModal.tsx` | Sign-in window is for confident readers. | Yes |
| C7 | Medium | `market/SellTimingCard.tsx` | Blames the data when the farmer is only signed out. | Yes |
| C8 | Medium | `ClimateResilienceGuide.tsx` | Call centre facts disagree between screens. | Yes |
| C9 | Medium | several | Text under 14px and targets under 48px. | Yes |
| C10 | Medium | `SmartGrade.tsx` | English counter, unexplained premium switch, faded button that never says a photo is needed. | Yes |
| C11 | Low | `UserGuide.tsx` | Misses the screens farmers use most and shows plan limits. | Yes |
| C12 | Low | several | Two words for the same thing (guest, sign in). | Yes |
| C13 | Low | `ClimateResilienceGuide.tsx` | English inside Bangla screens. | Yes |
| D1 | High | `LiveExpertCall.tsx` `playAudioChunk` | AI voice call plays no voice: two audio contexts are mixed. | Yes |
| D2 | High | `Profile.tsx` | "Sign in" as a guest switches account and leaves the guest's data behind. | Yes |
| D3 | High | `ErrorBoundary.tsx` | One missing screen file reloads the whole app, even offline, and loses the photo and chat. | Yes |
| D4 | High | `LiveVideoCopilot.tsx`, `LiveExpertCall.tsx` | Camera and microphone keep running after leaving the screen. | Yes |
| D5 | High | `useTodayWeather.ts`, `useActiveSeason.ts`, `WeatherAdvisory.tsx` | Yesterday's advice shows as today's when the app stays open. New season or cost does not reach Home. | Yes |
| D6 | Medium | `deviceRecordMove.ts` callers | The phone's record moves to the account only when Profit or Farm record opens. | Yes |
| D7 | Medium | `farmProfile.ts` merge | Two phones overwrite each other's crop and area. | Yes |
| D8 | Medium | `vite.config.ts` | App does not open offline after a single visit. | Yes (tried with the server off) |
| D9 | Medium | `push-daily.ts` | Reminders stop partway for many farmers, with no second pass. | Yes |
| D10 | Low | `_shared/briefing-job.ts` | Same farmers missed each day once there are several hundred. | Yes (over 1,000 farmers, not several hundred) |
| D11 | Low | `seasons.ts`, `farmRecord.ts` | "Saved" is shown even when the phone's storage is full. | Yes |
| E1 | High | `_shared/farm-record-model.ts`, `lenderView.ts` | Loss shown while most of the crop is unsold. | Yes |
| E2 | High | `ExpertRequestWizard.tsx` | A phone number typed in Bangla digits is deleted. | Yes |
| E3 | High | `_shared/money-model.ts` | A failed crop (harvest 0) is forecast as a profit. | Yes |
| E4 | Medium | `ConsultationRoom.tsx` | Expired consent is shown as "you withdrew consent". | Yes |
| E5 | Medium | `_shared/assistant-actions.ts` | Amounts said in words are refused if any digit is nearby. | Yes |
| E6 | Medium | `LiveMandiTicker.tsx` | Eggs are priced per kg; it is per hali (4). | Yes |
| E7 | Medium | `seasonMath.ts` | Land is rounded to 1 decimal (1.25 becomes 1.3). | Yes |
| E8 | Medium | `seedSchemes.ts`, `UserGuide.tsx`, wizard | 16123 is called both free and charged. Owner must confirm. | Yes |
| E9 | Medium | `PricingModal.tsx` | Sells features that do not exist, in English only. | Yes |
| E10 | Medium | `seedSchemes.ts` | Says fertiliser subsidy needs a Farmer Card; no source found. Owner or expert must confirm. | Yes |
| E11 | Low | `KrishiProfitCalculator.tsx` | Reopened plan loses the lease cost line. | Yes |
| E12 | Low | `TactileStepper.tsx` | Bangla digits cannot be typed in the full editor. | Yes |

## Phases
Each item gets a test and its own commit.

1. **Wrong or unsafe advice, and lost data:** A1 to A5, C1 to C4, C6, D1 to D4, E1 to E4.
2. **Money, privacy and freshness:** B1 to B4, C7 to C10, D5, D6, D11, E5 to E7, E11.
3. **Consistency:** A6 to A9, C5, C11 to C13, D7, E8 and E9 (wording only until the owner confirms), E12, B6 (inbox limit).
4. **Scale and offline:** D8, D9, D10, and a rules file for B5 to B7, prepared but not published.
5. **Second round:** agents over the whole app again (with the farmer-experience area), check, fix, re-check.

Needs an agronomist, not code: separate Boro, Aman and Aus calendars, disease and planting texts.

## Needs the owner
- **Publish `firestore.rules` and `firestore.indexes.json`** after this branch is live. Until then a suspended expert keeps access to open requests, an account with an unconfirmed email can open more than two requests, and extra fields are accepted. The app works with both the old and the new rules.
- Confirm the hours and call price of 16123.
- Confirm whether a Farmer Card is needed for subsidised fertiliser.
- An agronomist should read the crop calendars, disease texts, planting texts and satellite stage wording.

## Not tested
- A real phone: sign-out clean-up, Google sign-in from a guest, camera and microphone stop, phone alerts, opening without internet from the home screen.
- A real AI answer, live video or voice call with the new instructions.
- The daily satellite request against the real Copernicus service.
- The shared budget counter, disease proofs, reminder record and briefing order against the real database and Netlify.
- The new database rules: there is no rules emulator on this computer. Only brackets and wording were checked.

- Two phones on one account, the password email and its language, and a session that ends from outside.
- How the dose filter and the number reader do on real farmers' speech. They were tested with written examples.

## Round 2
The same five areas were attacked again, then the agents checked the fixes, in three rounds.
Their last small findings were fixed in `674f772` and `58b6328`; those two steps were tested, but no agent looked at them again. Each finding was
checked by hand in the code first.

**Fixed**
- Advice: rain after spraying, spraying at night, a calendar step against a "do not", an AI briefing that could
  turn a warning around, doses in unusual spellings, invented profit and accuracy figures, a table comparing
  weather models with made-up numbers, "5 km grid" for a forecast that is not, facts on the live advice sheet
  that nobody said, water depth close to harvest.
- Money: failed crops, unsold crops, amounts in words, eggs per hali, Bangla digits in all money text.
- Accounts: moving from guest to an old account, forgotten password, two phones, signing out while a save is on its way
  or has failed, alerts and advice sheets when a session ends from outside.
- Cost and safety: order of the counts, paid weather, expert inbox, guest addresses.
- Offline: one kept page for every address, no 30-day limit on the app's files, reminders after a missed pass.
- Emails: the app asks Firebase for Bangla, and says so when the "confirm your address" email could not be sent.
- Schemes and screens: different schemes no longer hidden, topics in Bangla, dark mode on the climate, grading, scheme and
  profit screens, buttons with words on the advice sheet.

**Known and left**
- False disease and price alerts are much harder to make, but not impossible. The full fix belongs on the server and comes later.
- Guests can use 80% of the shared AI budget until App Check is set to `enforce`.
- A diagnosis or farmer profile record has no size limit of its own beyond the database's 1 MB.
- The morning text can still say "can spray today" in the evening. The lights on Home then say "not at night".
- A second change made while a save is on its way can put back another phone's older value for a few seconds. The next save corrects it.
- With two tabs open, advice sheets kept for their owner can be lost if the owner signs in from a guest visit in the other tab.
- In live video and voice the AI is told not to give doses, but speech cannot be filtered.

**Order of release**
1. Merge and release the app.
2. Then publish `firestore.rules` and `firestore.indexes.json`. The app works before and after.

## Built
The main file is almost at its limit: the next feature must move something out of it first.
`git log --reverse c25f1e0..adversarial-improvements` lists every step. Tests: 3,112 pass. Main file: 444.9 kB (limit 445).
