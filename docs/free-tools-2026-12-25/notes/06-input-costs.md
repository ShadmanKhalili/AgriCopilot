# 06 Input costs: free resources that cut cost without cutting yield (checked 24 Dec 2026)
Marks: OPENED = page read; TESTED = called from here; UNVERIFIED = search summary or not read.
1 bigha = 33 decimals = about 1/7.49 ha (arithmetic mine).

## What the repo has (read only)
- cropBenchmarks.ts: "typical" per-bigha costs, no source given. Boro fertiliser Tk 4,800, irrigation Tk 5,500; potato fertiliser Tk 8,500.
- cropCalendars.ts: fertiliser tasks by timing, no amounts except "1/3 dose". Boro text says keep 2-3 cm and 5-7 cm water; no AWD there (ClimateResilienceGuide mentions AWD).
- farm-actions.ts: irrigate/fertilise lights from rain and modelled soil moisture; no crop, stage or irrigation-payment type.
- soil-properties.ts + WeatherAdvisory.tsx ~l.551/1392: shows SoilGrids pH, nitrogen (mean only) for the location. PlantingAdviceCard uses clay/sand/silt for a soil class.
- DosageCalculator.tsx: spray calculator, farmer types the label rate; the app suggests none. Leave as is.
- AI prompts already forbid fertiliser doses (assistant-core, live-instructions, ai.ts, briefing-model).
- seedSchemes.ts l.26: Farmers' Card "50% discount on fertilizers". I found NO source for this (see Finding A).

## Picks

### 1. Khamari hand-off on fertiliser tasks (BARC, free government app)
- Link OPENED: https://cropzoning.gov.bd/khamari-app ; Play: https://play.google.com/store/apps/details?id=barc.crop.khamari2 (OPENED: 100K+ downloads, 4.0 stars, 462 reviews, updated 15 Dec 2026).
- Terms: free app. No public API found (/api 404; portal mentions none) UNVERIFIED that none exists. Portal copyright policy (OPENED https://portal.cropzoning.gov.bd/copyrightPolicy): "may be reproduced free of charge in any format or media", accurate, source "prominently acknowledged". No ads/paid restriction stated. That policy is for portal material; reuse of Khamari's own numbers/maps should be confirmed with BARC.
- Coverage: plot fertiliser (urea, TSP, MoP, gypsum) from SRDI upazila soil guide data sampled about every 200 ha, under BARC guide. Site answered (TESTED 200).
- Farmer notices: on "urea/TSP day" a button "আপনার জমির সারের হিসাব (সরকারি খামারি অ্যাপ)". Screen: calendar/home task, planting advice card. No new screen.
- Evidence: Rahman et al. 2026, AJASET 10(1):36-49, OPENED http://cropzoning.gov.bd/assets/Effectiveness-of-the-Khamari-Mobile-App-in-Enhancing-Fertilizer-Efficiency.pdf . 48 demos, 14 non-rice crops: fertiliser cost -28%, yield +6.7% vs farmer practice. Fertiliser saving per bigha (converted from Tk/ha): potato ~2,850; onion ~2,440; jute ~490; mustard ~310; wheat costs ~220 MORE; maize ~420 MORE (yield up 24% / 12%). Rice (same paper citing Chowdhury 2025): Aman 34 sites fertiliser cost -34%, yield +7%; Boro 60 sites -18%, +6%, total gain Tk 16,222/ha = ~Tk 2,170/bigha incl. yield.
- Limits: authors are the BARC project team; 10-15 decimal demo plots; 1-6 per non-rice crop; low-tier journal. Not independent.
- REALISTIC saving, boro: about Tk 500-900 fertiliser per bigha (18% of the app's Tk 4,800 typical = ~860; agriculture minister said ~Tk 1,000, FE 3 Nov 2023, OPENED https://thefinancialexpress.com.bd/national/khamari-app-launched-to-reduce-fertiliser-costs-boost-crop-yields ). Zero or negative for a farmer already under-applying.
- Effort S. Risks: second app is hard for non-readers and cheap phones; Play data safety says data not encrypted and cannot be deleted; do not copy numbers into our app as ours. Label "general guide unless soil tested".
- Scores: value 4, confidence 3, low effort 5, no clutter 4.

### 2. Government fertiliser price next to fertiliser cost and tasks
- Official farmer price Tk/kg: urea 27, TSP 27, MoP 20 (OPENED Prothom Alo 26 Aug 2026 https://en.prothomalo.com/bangladesh/local-news/0105a0re99 ); DAP 21 (UNVERIFIED, search; some outlets differ). Dealer commission change Sept 2026 left farmer prices unchanged (OPENED https://www.dhakatimes24.com/2026/09/15/412824 ; that page says new dealer terms from 1 July 2027, check).
- I did NOT open the government gazette. Must get it (or confirm with DAE) before the app says "government price". USDA report returned 403.
- Market: farmers paying Tk 30-35 urea/TSP, 24-26 MoP (same Prothom Alo).
- Farmer notices: "সরকারি দাম: ইউরিয়া ২৭ টাকা কেজি। বেশি চাইলে রশিদ নিন, কৃষি অফিস / ১৬১২৩" with date. Screen: profit calculator fertiliser line, fertiliser task, assistant answer.
- Saving: Tk 150-400 per 50 kg sack where overcharged (arithmetic). Per boro bigha ~Tk 170-450 IF ~55 kg of these bought (quantity from research-trial rates, search summary, UNVERIFIED) and IF the farmer can actually get the official price. Shortage may mean he cannot.
- Free terms: a public fact; no API; hand-updated constant with "as of" date. Allowed in any app.
- Effort S. Risk: stale price. Show date, expire after e.g. 6 months. Scores 4, 3, 5, 5.

### 3. AWD line on Boro irrigation (timely: Boro is being planted now)
- IRRI OPENED (curl) https://ghgmitigation.irri.org/mitigation-technologies/alternate-wetting-and-drying : drain to 15 cm below surface then reflood, via perforated pipe; ~30% less water, no yield penalty.
- Bangladesh RCT (Chakravorty, Dar, Emerick; AEJ Applied 2023), J-PAL summary OPENED https://www.povertyactionlab.org/print/pdf/node/3594477?lang=en : 4,000 farmers, 400 villages. Where water is paid by hour/volume: 19% less water, water cost -BDT 931/acre (~Tk 310/bigha), profit +BDT 1,870/acre (~Tk 620/bigha). Where a FLAT seasonal fee per area is paid: no effect on water or profit. Most of Rangpur/Mymensingh in study paid flat.
- Other: demonstration reports of 23-28% irrigation cost saving (UNVERIFIED).
- Farmer notices: one question "সেচের টাকা কীভাবে দেন?" ; if per hour or own diesel/electric pump, the Boro irrigation task says pipe method with a picture. Flat fee: show nothing. Screen: calendar Boro tasks + irrigate light (and fix "maintain 5-7 cm" wording).
- Limits: needs level field and water on demand; keep water at flowering and follow BRRI timing (BRRI rule page not opened, get agronomist sign-off). Effort S-M. Scores 4, 4, 4, 4.

### 4. 4% crop loan entry in the schemes list
- 4% concessional loan for pulses, oilseeds, spices (onion, chili included as spices) and maize continues in FY2026-27: OPENED BSS budget report https://www.bssnews.net/national-budget-2026-2027/394960 . Mechanism from 2022 circular: OPENED https://www.tbsnews.net/economy/banking/banks-give-more-4-interest-loans-import-substitution-crops-424842 . Bangladesh Bank's current circular not opened; eligibility, collateral, sharecroppers unconfirmed.
- Not the same as the July 2026 Tk 3,000 cr fund (4% to banks, up to 9% to borrowers, Rajshahi/Rangpur) OPENED https://www.bssnews.net/business/403063 .
- Farmer notices: when planning maize/onion/chili/mustard/lentil, one card "৪% সুদে ঋণ: ব্যাংকে জিজ্ঞেস করুন". Screen: GovSchemes "For you", planting card.
- Saving: Tk 500 per Tk 10,000 per year vs a 9% loan; much more vs costlier informal credit (no rate source). Banks may refuse; say so.
- Effort S. Scores 3, 3, 5, 5.

## Findings that are fixes, not new features
A. seedSchemes.ts "50% discount on fertilizers" for Farmers' Card: not found on https://farmerscard.gov.bd/ (OPENED, says only fair-price inputs) or in searches, which mention Tk 2,500/year cash to landless/marginal/small (UNVERIFIED). Verify or delete. Check Firestore copy too.
B. SoilGrids display: TESTED https://rest.isric.org/soilgrids/v2.0/properties/query (200) at Jashore point, 0-5 cm: clay mean 28% with 90% range 0.4-94%; pH 6.0, range 4.5-8.0; N 1.9 g/kg, range 0.4-4.9. These cannot guide any field decision. Recommend removing the pH/nitrogen line from the weather screen (or labelling "rough global model estimate, not your soil"). No Bangladesh validation found. ISRIC licence/fair-use page not confirmed this run (CC BY 4.0 from memory, UNVERIFIED).
C. BARC Fertilizer Recommendation Guide 2024: https://apps.barc.gov.bd/fertilizer_recommendation/FRG%20English%2030.10.2024.pdf (TESTED HEAD 200 with TLS check off: certificate EXPIRED; 48 MB; not opened or downloaded). This is the official source if the owner ever wants built-in general amounts; needs an agronomist to extract tables. Do not let the AI do it.
D. cropBenchmarks.ts costs have no stated source; fine while labelled "typical".

## Rejected
- SRDI Online Fertilizer Recommendation System: frs-srdi.gov.bd does not resolve; frs-bd.com (linked from srdi.gov.bd) timed out (TESTED). Khamari covers it.
- Embedding Khamari maps/API or scraping dashboard.cropzoning.gov.bd: no public API, permission needed.
- IRRI/BRRI Rice Crop Manager: page answers (200) but looks old (2013); current use unconfirmed; rice only.
- Leaf colour chart by phone photo: no validated phone version; lighting/camera spoil it. The physical chart works (RCT: 8% less urea, OPENED https://povertyactionlab.org/node/1875 ) but saves only ~1 kg urea per bigha per application; at most one line "use the leaf colour chart before urea" in the rice task.
- Urea deep placement: yield gain ~5% and less N in trials (UNVERIFIED), but needs briquette supply and extra labour; current supply unconfirmed.
- FAO-56 crop water calculator: free method, but needs stage, soil, rain at field, pump rate; false precision; flat water fees remove the gain.
- OpenLandMap / other soil layers: same global-model weakness; OpenLandMap point query gave errors for my guesses (TESTED).
- Dealer lists: no official machine-readable list found.
- BADC seed price list: no 2026-27 per-kg prices found; seasonal, stock-limited, would go stale.
- Crop insurance: only pilots; budget says government "plans to introduce" it. Nothing to offer a farmer.
- Farmer Card screen/application flow: pilot, offline registration; existing scheme card is enough.
- Labour and spray savings tools: no trustworthy free resource found beyond existing spray lights; machinery subsidy already listed.

## Do nothing option
If only one thing: fix A and B (honesty), then add pick 2 and the Khamari button.
