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

## Status when work paused (24 December 2026, usage limit)
- Four of five agents reported. The farmer-experience agent (C) was stopped before it reported and must be run again.
- "Checked" below means the finding was read and confirmed by hand in the code. E findings still need that check.
- Built so far: see "Built" at the end. Everything else is open.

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
| D1 | High | `LiveExpertCall.tsx` `playAudioChunk` | AI voice call plays no voice: two audio contexts are mixed. | Yes |
| D2 | High | `Profile.tsx` | "Sign in" as a guest switches account and leaves the guest's data behind. | Yes |
| D3 | High | `ErrorBoundary.tsx` | One missing screen file reloads the whole app, even offline, and loses the photo and chat. | Yes |
| D4 | High | `LiveVideoCopilot.tsx`, `LiveExpertCall.tsx` | Camera and microphone keep running after leaving the screen. | Yes |
| D5 | High | `useTodayWeather.ts`, `useActiveSeason.ts`, `WeatherAdvisory.tsx` | Yesterday's advice shows as today's when the app stays open. New season or cost does not reach Home. | Yes |
| D6 | Medium | `deviceRecordMove.ts` callers | The phone's record moves to the account only when Profit or Farm record opens. | Yes |
| D7 | Medium | `farmProfile.ts` merge | Two phones overwrite each other's crop and area. | Yes |
| D8 | Medium | `vite.config.ts` | App does not open offline after a single visit. | Config only |
| D9 | Medium | `push-daily.ts` | Reminders stop partway for many farmers, with no second pass. | Yes |
| D10 | Low | `_shared/briefing-job.ts` | Same farmers missed each day once there are several hundred. | No |
| D11 | Low | `seasons.ts`, `farmRecord.ts` | "Saved" is shown even when the phone's storage is full. | Yes |
| E1 | High | `_shared/farm-record-model.ts`, `lenderView.ts` | Loss shown while most of the crop is unsold. | Agent's script |
| E2 | High | `ExpertRequestWizard.tsx` | A phone number typed in Bangla digits is deleted. | No |
| E3 | High | `_shared/money-model.ts` | A failed crop (harvest 0) is forecast as a profit. | Agent's script |
| E4 | Medium | `ConsultationRoom.tsx` | Expired consent is shown as "you withdrew consent". | No |
| E5 | Medium | `_shared/assistant-actions.ts` | Amounts said in words are refused if any digit is nearby. | Agent's script |
| E6 | Medium | `LiveMandiTicker.tsx` | Eggs are priced per kg; it is per hali (4). | No |
| E7 | Medium | `seasonMath.ts` | Land is rounded to 1 decimal (1.25 becomes 1.3). | Agent's script |
| E8 | Medium | `seedSchemes.ts`, `UserGuide.tsx`, wizard | 16123 is called both free and charged. Owner must confirm. | No |
| E9 | Medium | `PricingModal.tsx` | Sells features that do not exist, in English only. | No |
| E10 | Medium | `seedSchemes.ts` | Says fertiliser subsidy needs a Farmer Card; no source found. Owner or expert must confirm. | No |
| E11 | Low | `KrishiProfitCalculator.tsx` | Reopened plan loses the lease cost line. | No |
| E12 | Low | `TactileStepper.tsx` | Bangla digits cannot be typed in the full editor. | No |

## Phases
Each item gets a test and its own commit.

1. **Wrong or unsafe advice, and lost data:** A1 to A5, D1 to D4, E1 to E4.
2. **Money, privacy and freshness:** B1 to B4, D5, D6, D11, E5 to E7, E11.
3. **Consistency:** A6 to A9, D7, E8 and E9 (wording only until the owner confirms), E12, B6 (inbox limit).
4. **Scale and offline:** D8, D9, D10, and a rules file for B5 to B7, prepared but not published.
5. **Second round:** agents over the whole app again (with the farmer-experience area), check, fix, re-check.

Needs an agronomist, not code: separate Boro, Aman and Aus calendars, disease and planting texts.

## Not tested
- Nothing here has been tried on a real phone, with a real AI answer or a real voice call.

## Built
