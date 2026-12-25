# 05 - Free resources to help a farmer sell for more (checked 24 Dec 2026)

Marks: OPENED = page read. TESTED = endpoint called from here. UNVERIFIED = search result or news summary only.

## 0. URGENT FINDING: the app's "government price" is from September 2023

- The app reads https://market.dam.gov.bd/market_daily_price_report (TESTED, HTTP 200, about 6 s).
- DAM's own current site links that address as "daily market price (until June 2023)" (দৈনিক বাজার দর (জুন ২০২৩ পর্যন্ত)): menu on https://dam.gov.bd/ (TESTED).
- The values are the same as Internet Archive copies of 27 Sep 2023, 8 Sep 2024 and 16 Jun 2026 (TESTED), e.g. deshi onion 60-64, coarse Boro rice 47-49, red egg 47-48 per hali, fine Aman rice 72-75. From 2024 on every change arrow reads 0.00%. The page prints no date for the list.
  - https://web.archive.org/web/20230927151736/https://market.dam.gov.bd/market_daily_price_report
- Current official DAM sheet dated 24.12.2026, Dhaka (TESTED, text PDF): old deshi onion retail Tk 40-60 (a week ago 50-65), new (muri kata) onion retail 35-50. A year-ago column shows old onion at 100-130.
- News of 19 Dec 2026: green chilli Tk 60-100/kg retail in Dhaka (OPENED, https://www.dinajpurtv.com/economy/46816). The old ticker says 218-237.
- FAO FPMA (DAM-sourced, weekly to 27 Nov 2026): retail soybean oil 192/litre against 163-165 on the old page (TESTED).

What this means in the code (read only):
- OfficialPriceCard shows these as "Government price" with "list date not known, fetched <today>".
- price-snapshot.ts stores them daily; dropFrozenDays + STALE_DAYS will only hide the trend, and SellTimingCard then says the latest price is from the first stored day, which is also wrong.
- The AI market note, the assistant and LiveMandiTicker get the same bulletin (docs/audit/AI_AND_DATA_TODAY.md).
- The "not listed" text says the government list has no potato. The current DAM sheets do carry potato, and tomato.
- This breaks the hard rule "never label ... official" for stale data. A chilli grower could hold or plan on a price 2-3 times too high.

Do first (S): stop showing that bulletin (or label it "2023 list, not current"), and do not use the stored priceHistory for trends.

## Pick 1. Switch the price card to DAM's current daily sheets  (THE one improvement)
- Links (all TESTED):
  - Onion and potato, wholesale + retail, Dhaka, daily, 24 Dec present: https://dam.gov.bd/pages/monthly-reports/wholesale-and-retail-market-prices-of-onions-and-potatoes-zeq0oi-6a69c79926a072a44ede0379
  - Divisional city retail, 8 divisions, daily, 24 Dec present: https://dam.gov.bd/pages/static-pages/6922e0d1933eb65569e28b21 (Khulna sheet read: dated 24-12-2026, has potato, green chilli, tomato, onion, rice, etc. with month-ago and year-ago columns)
- Listing pages are plain server HTML with PDF links on Oracle object storage; no key, no login. PDFs have real text (pdftotext worked), not scans. Layout is messy: mixed Bangla and Latin digits, wrapped cells, columns shift. Parser must reject doubtful rows. Read numbers only after checking against the printed sheet.
- Terms: no open licence or reuse statement found (UNVERIFIED). Public government price notices; show source, date and link. Same for ad-free or ad app, as far as found: none stated.
- Also: DAM new portal https://moa-services.com/market-directory/market-daily-price-report (TESTED 200, JavaScript app; its script lists a grower-price report). API not found. DAM Android app "বাজারদর" exists (link seen only).
- Farmer notices: today's real price, dated, for their division, including potato and tomato. Screen: Market price card + sell-timing card.
- Effort: M (days). Risk: PDF layout changes; a wrong column shows a wrong price; retail is not what the farmer gets.
- Scores: value 5, confidence 4, low effort 3, no clutter 5.

## Pick 2. Show the farm-gate / wholesale price beside retail
- https://dam.gov.bd/pages/static-pages/6922dc0f933eb65569e0e38c "কৃষকপ্রাপ্ত গড় বাজারদর": annual files 2024, 2025, 2026; page updated 1 Oct 2026 (TESTED listing; files NOT opened).
- District monthly wholesale and retail for 271 items, Nov 2026 listed, updated 10 Dec: https://dam.gov.bd/pages/static-pages/6922e0ca933eb65569e2899a (TESTED listing; files NOT opened).
- Farmer notices: "farmers got about X last month, shops sell at Y", which is the number to bargain with. Screen: price card.
- Monthly, so never call it today's price. Effort M (after Pick 1's parser). Terms as above.
- Scores: value 4, confidence 2 (content unread), effort 2, clutter 4.

## Pick 3. One dated line on government buying, paddy only
- Aman 2026-27: paddy Tk 35/kg (Tk 1,400 a mon), 14 Nov 2026 to 28 Feb 2027, 3 lakh tonnes (OPENED https://www.tbsnews.net/bangladesh/govt-procure-aman-paddy-tk35-kg-rice-tk49-1596201).
- Apply through Krishoker App, DG Food; registration with NID; official paddy and wheat procurement (OPENED listing, updated 30 Jul 2025: https://play.google.com/store/apps/details?id=com.dgf.gov.farmer).
- Food department pages for Aman / Boro / wheat: https://dgfood.gov.bd/pages/static-pages/6922e0ad933eb65569e2822f (TESTED 200).
- Honest limits: selection by lottery, small share gets picked (e.g. 140 of 4,474 in Keshabpur, UNVERIFIED news); application windows differ by upazila and several closed 3-12 Dec (UNVERIFIED); moisture 14% max (UNVERIFIED). One report says open market Tk 1,050-1,100 a mon in Hatibandha (UNVERIFIED), so the gap can be Tk 300 a mon when selected.
- Screen: Market, paddy selected (also a task reminder when Boro opens, about May). Effort S, hand-edited with an end date. Risk: stale line after season; raising false hope.
- Scores: value 4, confidence 4, effort 5, clutter 4.

## Pick 4. Potato: the legal cold-storage rent cap
- DAM order of 31 Aug 2026 on maximum potato cold-storage rent (OPENED title page: https://dam.gov.bd/pages/go-ultimates/6a9557b80181787383884485; the PDF not opened).
- Amount Tk 6/kg (down from 6.75) per news (UNVERIFIED); one source says valid to 31 Dec, another 31 Oct. Stores reported charging more (UNVERIFIED).
- Farmer notices: "the government maximum is X; do not pay more". Screen: sell-timing card, potato. Effort S. Check the order before showing any figure; add the 2027 rate when issued.
- Scores: value 3, confidence 2, effort 5, clutter 4.

## Evidence: does price information raise farmers' prices?
- India, Maharashtra, SMS prices, randomised, about 1,000 farmers: NO significant price effect; some changed market (OPENED https://web.stanford.edu/~fafchamp/rml.pdf).
- West Bengal potato, randomised: average farm-gate price unaffected; pass-through from wholesale rose (UNVERIFIED search summary, Mitra et al. 2018, REStat; the BU page had an expired certificate).
- Ghana, weekly price alerts for local and urban markets: +9% on yam, through bargaining, and only for some crops (OPENED https://www.yawnyarko.com/assets/publications/21.01.15_Price%20Information,%20Inter-Village%20Networks.pdf). That paper cites Uganda/Peru +13-15%, Colombia null (secondary).
- Goyal 2010, India: +1.6% (secondary, cited in the RML paper).
- Bangladesh: no causal study of price information found. A small PalliNet case study: 34% moved produce (UNVERIFIED).
- Grouping: Bangladesh (Dinajpur) collective marketing raised sales volume and income with extension, quasi-experimental; no price premium figure found (UNVERIFIED).
- Storage timing: no study checked.
- Honest conclusion: expect 0 to a few percent from information; it helps most when the farmer sells to a village trader and can use the number to bargain. Show a nearby comparison and date; promise nothing.

## Other sources checked
- TCB daily Dhaka retail: https://tcb.gov.bd/pages/daily-rmps (TESTED 200, PDFs on object storage; old /pages/daily-rmp is 404). Essentials basket, Dhaka consumer prices. Cross-check only.
- WFP on HDX: https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-bangladesh (TESTED): CC BY-IGO; data to 15 Nov 2026, file updated 13 Dec; monthly. CSV not downloaded; commodities unverified (HTML page 403 to fetch).
- FAO FPMA API: https://fpma.fao.org/giews/v4/global/price_module/api/v1/FpmaSerie/?iso3_country_code=BGD (TESTED): 29 series, rice, wheat, oil; national average wholesale and retail; weekly to 27 Nov; source DAM. FAO terms CC BY 4.0 by default, "shall not be used ... promotion of a commercial enterprise" (OPENED https://www.fao.org/contact-us/terms/db-terms-of-use). Good as an automatic sanity check on the DAM parser.
- World Bank monthly food price estimates: catalog answers (TESTED); machine-learned estimates, only lentils, oil, rice, wheat flour.
- India Agmarknet: 403 from here. api.data.gov.in: connection failed (TESTED).
- DAM grain-store loan (শস্য গুদাম): menu link goes to a login page; current status unknown.
- "Smart Agriculture Market" government platform: announced April 2026 as a plan (UNVERIFIED).

## Rejected
- WFP/HDX feed in the app: a month or more old, no better than DAM which is its source.
- FPMA in the UI: national averages of rice, wheat, oil; not the farmer's crops.
- World Bank estimates: estimates, not prices; almost no farm crops.
- TCB in the UI: Dhaka consumer prices; adds confusion.
- Indian border prices: unreachable here, and hard to explain honestly.
- Online selling platforms (iFarmer, AgroMukam, Fashol): no proof a smallholder can sell produce through them now (UNVERIFIED); looks like endorsement.
- New screen, buyer marketplace, price forecast: clutter, and a forecast would mislead.
- Warehouse-loan feature: could not confirm it operates.

## Not confirmed
- Licence for DAM material. DAM's API behind moa-services.com. Contents of the farmer-price and district files. Cold-storage rent figure and end date. 2027 potato rent. Boro 2027 price. Whether the divisional PDF layout is stable day to day (only two sheets read).
- Note: two DAM PDFs were saved automatically by the page reader into the session tool-results folder. No dataset or archive was downloaded. No form was submitted.
