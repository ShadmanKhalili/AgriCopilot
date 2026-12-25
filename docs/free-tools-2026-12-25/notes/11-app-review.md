# App review (from the code; nothing run in a browser)
- Photo check from Home: about 5 taps, no required choices. Nothing queued offline; photos lost on reload (AgriCopilot.tsx:1354).
- Standard diagnosis: 3.5 Flash Lite only (ai-proxy.ts:191-192 pairs it with itself) -- being verified.
- Recovery tracker hidden under More details (AgriCopilot.tsx:2684,2730); 3-day reminder needs a tap (2591).
- Current disease alert: humidity + dew point now, same for every crop (weathernext-3.ts:84-89, 457-470).
- Early-warning plug-in: gatherFacts in _shared/briefing-job.ts ~395 has season + hourly feed; dayFactsFromFeed (farm-feeds.ts:110); buildWarning/pickHead (briefing-model.ts:695,927). Feed is forecast only (48 h).
- cropCalendars.ts riskBn per stage is shown only in CropLifecycleCalendar.tsx:279; the briefing drops it (briefing-model.ts:543-551).
- Overlaps: weather in 5 places, calendar in 5, disease in 6. All services: Simple view hides nothing.
- Candidates to cut: MicroclimateRadarSimulator (WeatherAdvisory.tsx:1505), DualModelComparison (985-997), investorDemoPresets data in farmer chunks, wb-indicators (no caller).
- Weather screen waits for last year's day (535) and SoilGrids (554) before showing (578).

# Checked by the main session (code read, 24 Dec)
- CONFIRMED: normal photo check always asks for gemini-3.5-flash-lite (ai.ts:319-322, ai-proxy.ts:183-196). Deep check is hard-coded to the same model (ai.ts, deepDiagnoseCrop). 'Advanced' toggle (3.6 Flash) is premium only.
- CONFIRMED: when the farmer does not pick a crop (the default), the disease notes are NOT sent at all: crop '' -> cropName undefined -> buildCropKnowledge returns '' (AgriCopilot.tsx:557,1374; diseaseKb.ts). Both basic and deep check.
- CONFIRMED wrong advice in diseaseKb.ts: insecticide for non-insect problems: chilli anthracnose (fungus) -> chlorantraniliprole; paddy bacterial leaf blight (bacteria) -> cartap. Wrong Bangla names: mustard Alternaria = anthracnose; leaf curl = garbled; sheath blight = generic leaf blight. Paddy has 4 diseases, no insects or tungro; maize has no fall armyworm.
- The same notes feed the assistant (assistant-tools.ts:50) and area-warning keys (diseaseKey.ts:9), so names must be changed with care.
- CONFIRMED (tested 24 Dec): the price source market.dam.gov.bd/market_daily_price_report is frozen. 56 of 57 number cells identical to Internet Archive copies of Sep 2024, Jan 2026 and Jun 2026 (the only difference is the visitor counter). DAM's home page menu calls it "daily price (until June 2023)". The app serves it with today's read time, bulletinDate null, all 22 items 0% change. Green chilli 218-237.
- CONFIRMED in code: seedSchemes.ts:26 says the Farmers' Card gives 50% off fertiliser; whether farmers see it live is not checked. Default weather cap 3,000 lookups/day x 3 Google calls (weather-budget.ts:12); free is 10,000 calls/month.
