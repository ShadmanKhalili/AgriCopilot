# 03 Satellite: what free satellite data can honestly add (24 December 2026)

Marks: OPENED = I read the page. TESTED = I called it. SEARCH = search summary only, a lead. UNVERIFIED = not confirmed.

## Verdict
Satellites must NOT be sold to the farmer as disease detection. At 10 m and a few usable looks a month, they can at most say "this spot changed, go and look". The camera (crop doctor) and area reports are the early-detection tools. The app's current satellite screen is already honest about this.

## Plot size arithmetic (own calculation)
| Plot | Square side | 10 m pixels nominal | Pixels safely inside (roughly) | 20 m pixels (red edge, SWIR/NDMI) |
|---|---|---|---|---|
| 0.1 ha | 32 m | 10 | 1 to 4 | 2.5 |
| 0.2 ha | 45 m | 20 | 4 to 9 | 5 |
| 0.3 ha | 55 m | 30 | 9 to 16 | 7.5 |
Real plots are often narrow strips, which is worse. A farmer's holding is several such plots. Landsat thermal is 100 m native (one pixel = 1 ha, 3 to 10 plots); ECOSTRESS 70 m (about 0.5 ha). Odisha RCT: plots about 0.1 ha on average, VI yield prediction still usable over thousands of plots (OPENED), which is research use, not single-plot diagnosis.
The app reads a square of about 220 x 205 m (about 4.5 ha) around a GPS point: netlify/functions/sentinel.ts, HALF_SIDE_DEG 0.001. So it is a neighbourhood reading.

## Sentinel-1 radar
- TESTED (CDSE catalogue, IW GRD, points at Jashore 23.17/89.21, Sylhet, Rangpur, Barisal area, Chattogram): since Nov 2026 only Sentinel-1D appears. No Sentinel-1C product over Jashore since June 2025. Sentinel-1A stopped appearing after 29 June 2026.
- TESTED: each orbit track repeats every 12 days; two tracks overlap most points, giving looks about 3 and 9 days apart (e.g. Jashore 6, 9, 18, 21 Dec). Some points may have only one track or three; only five points checked.
- OPENED https://sentiwiki.copernicus.eu/web/s1-mission : C/D pair "will be" the constellation; 6-day repeat is the design, not what Bangladesh gets today.
- IW GRD is about 20 x 22 m resolution on 10 m pixels (general knowledge, UNVERIFIED here), plus speckle. A single small plot is not reliably readable.
- Flood vs transplanting: standing water at transplanting looks the same to radar as flood (SEARCH; physics is well known). Boro transplanting Jan-Feb, Aman Jul-Aug, so Aman transplanting coincides with flood season. Needs a before/after change test plus a rice calendar. Not validated per plot. Singha et al. PDF not readable (expired certificate, PMC bot check).
- A flash flood can rise and fall between two passes.
- PU cost small (bands 2/3 x orthorectification 2 x speckle 2, 0.01 minimum). Cost is not the problem; value is.

## Sentinel-2 (already used)
- TESTED: Jashore tile T45QYF had passes on 17 of the last 30 days (S2A, S2B, S2C; two overlapping orbits; catalogue listing).
- TESTED: dates with whole-tile cloud <= 30% (the app's maxCloudCoverage filter): June 2026 2 of 14, July 0 of 13, August 0 of 15, 1-23 Dec 8 of 11. So the current filter leaves the screen empty in monsoon, even where the farmer's own 200 m was clear on a cloudy tile. The code already masks cloud per pixel (SCL 3, 8, 9, 10) and requires half the square clear. How many monsoon days that would recover: UNVERIFIED (needs a key).
- Red edge / NDRE: 20 m, i.e. 2.5 to 7.5 pixels per plot. Relates to chlorophyll, not to any particular disease. SEARCH: a Portugal rice study found NDRE useful for non-uniformity; no Bangladesh smallholder advisory evidence found. No thresholds to speak to a farmer with.
- Neighbour comparison: neighbours grow other crops at other dates; a difference has many innocent causes. Past season comparison: needs crop history and plot boundary; clouds in monsoon.
- Cloud-free composites (e.g. monthly mosaic): mixes dates; worse for "what is happening now".

## Disease early detection evidence
- OPENED https://www.mdpi.com/2077-0472/15/24/2560 : Spain rice blast, Sentinel-2 + ML, one variety, one area, fields about 2 to 4 ha; classes are yield tertiles not disease scores; no lead time in days; possible pixel leakage between train and test; transfer not shown. Its "before symptoms" claim should not be relied on.
- OPENED (preprint text; published Sci Rep 28 Oct 2026, doi 10.1038/s41598-026-77529-y, published version not read) Ethiopia wheat stem rust, CIMMYT: paid very-high-resolution SkySat/Pleiades Neo on research plots; early detection possible "under moderate disease pressure" by correlation. Not free data, not farmer plots.
- No study found showing free 10 m data detects disease early in small mixed smallholder plots.

## Other products
- NASA POWER. TESTED, HTTP 200, no key: T2M, rain, surface and root-zone wetness, radiation at Jashore. Rain and wetness ran to 21 Dec (3 days late), radiation to 19 Dec. Model grid of about 50 km (UNVERIFIED figure). Adds nothing over Open-Meteo / Google Weather for a farmer.
- SMAP. OPENED https://smap.jpl.nasa.gov/data/ : 9 km (some 3 km), top 5 cm only; root zone is modelled. Useless for one plot's irrigation.
- GPM IMERG. OPENED https://gpm.nasa.gov/data/imerg : early run about 4 h latency; about 11 km grid (UNVERIFIED on that page); registration needed. Possible "rain already fell" input, but weather APIs already cover it.
- HLS. SEARCH: 30 m, revisit 1.4 to 3 days, L30 carries thermal resampled from 100 m. Earthdata page returned 403. Same cloud problem as Sentinel-2.
- Landsat thermal. OPENED https://www.usgs.gov/landsat-missions/landsat-9 : TIRS 100 m, 8-day with Landsat 8.
- ECOSTRESS. OPENED https://ecostress.jpl.nasa.gov/ : 70 m; irregular ISS times; operating status beyond FY2026 not confirmed.
- Dynamic World. OPENED https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1 : CC BY 4.0, 10 m, but access shown only through Earth Engine (non-commercial); says nothing about crop type ("crops" is one class).
- AlphaEarth embeddings. OPENED https://developers.google.com/earth-engine/guides/aef_on_gcs_readme : CC BY 4.0, "provider pays" since July 2026, annual layers only (2017-2025, SEARCH). Needs labelled Bangladesh plots and heavy processing. Not for this app.
- Bangladesh crop maps. OPENED https://zenodo.org/records/18905953 : Open-SARice-10, CC BY 4.0, rice cropping frequency, 2021, no accuracy stated. SEARCH: Singha et al. 2019 rice maps for 2017. Old; not useful to a farmer who knows their crop.
- Planet NICFI. SEARCH: free NICFI tropical basemaps ended with the contract (January 2025); successor Tropical Forest Observatory is paid and for forests. Treat as not available. planet.com pages not opened.

## Terms and quota (Copernicus)
- OPENED https://documentation.dataspace.copernicus.eu/Quotas.html : general users 10,000 requests and 10,000 PU a month, 300 a minute.
- OPENED https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Overview/ProcessingUnit.html : 0.01 PU minimum for Statistical API; factors for bands, 32-bit float (x2), data samples.
- Own estimate: one uncached lookup today costs about 0.03 to 0.35 PU (400 px, 4 bands, float, up to about 17 dated samples). The 10,000 REQUESTS a month (about 330 a day, all farmers) bind first. Function caches 6 h per 100 m.
- OPENED https://forum.dataspace.copernicus.eu/t/commercial-use-of-the-data-from-api/736 : staff, 10 June 2024: "you can use the services and the data for commercial purposes as well" (with credit). So with or without ads: allowed. It is a forum answer, not the terms. The portal terms page says other portal content is for non-commercial use.
- OPENED legal notice https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice : "free, full and open access". Required wording for modified data: "Contains modified Copernicus Sentinel data [Year]". The screen says only "Source: Sentinel-2 satellite".

## Ranked picks
| # | Pick | Farmer notices | Screen | Effort | Value | Confidence | Ease | No clutter |
|---|---|---|---|---|---|---|---|---|
| 1 | Judge cloud at the field, not the tile (raise maxCloudCoverage to about 90, keep per-pixel SCL mask, raise clear share to about 0.8, also mask SCL 7 and 1) | "no picture" less often | Satellite | S | 2 | 4 | 5 | 5 |
| 2 | One line of change: compare newest clear picture with an earlier one of the same spot (same request, 60 days); only on a clear drop in growing/flowering stage: "less green than on <date>, go and look; photograph any problem" with crop doctor button | a reason to walk the field | Satellite | M | 2 | 2 | 4 | 5 |
| 3 | Delete the invented NDVI/NDMI estimate from sentinel.ts (return only the reason) and add the Copernicus credit line | nothing visible; no false number can ever leak | Satellite | S | 1 | 5 | 5 | 5 |

Risks: 1, thin cloud or haze lowers NDVI and looks like crop damage; ship with the stricter clear share, test on monsoon dates with the key. 2, harvest, weeding, flood, haze or a neighbour's plot can cause the drop; never push it as an alert; never name a cause; test thresholds before shipping; skip if unsure. 3, tests in netlify/functions/__tests__ may expect the estimate.
Pick 4: nothing. No new screen, no radar, no new source.

## Rejected
- Satellite disease detection or disease risk maps: no evidence at this plot size.
- Sentinel-1 plot flood alert: 12-day repeat per track, only 1D seen, confusion with transplanting, river and weather warnings are the better channel.
- NDRE / more indices: nothing actionable to say; clutter.
- Neighbour or past-season comparison: innocent differences; needs plot boundaries and history.
- Cloud-free composites: stale.
- SMAP, POWER, GPM: kilometres wide or already covered by weather.
- Landsat / HLS / ECOSTRESS thermal: pixel bigger than plot.
- Dynamic World: Earth Engine non-commercial; no crop types.
- AlphaEarth, free crop maps: annual or years old; research tools.
- Planet NICFI: ended.

## Could not confirm
Gain from pick 1 (needs key); whether ESA's plan will add S1C over Bangladesh; current formal CDSE clause on commercial use; HLS latency; NICFI status on Planet's own pages; any Bangladesh field trial of satellite advisory to smallholders. No page tried to instruct me.
