# 07 Weather, flood, storm, lightning, cold: free and allowed data (checked 24 Dec 2026)

Marks: OPENED = page read; TESTED = endpoint called; CODE = read in the repo; UNVERIFIED = lead or inference.

## A. Faults found in the existing weather function (netlify/functions/weathernext-3.ts)
1. CODE + OPENED: asks Google for `hours: 48` with no pageSize/pageToken. pageSize max and default is 24, so only about 24 hours arrive. Anything called "48 h" (rain total, spray window, "next 2 days" alert) rests on 24.
   https://developers.google.com/maps/documentation/weather/reference/rest/v1/forecast.hours/lookup
2. OPENED: Google public alerts do not cover Bangladesh (current, hourly, daily do). The publicAlerts call is one of three calls per lookup and returns nothing useful; it is an Essentials SKU trigger "successful request" (whether BD returns a billable success is UNVERIFIED).
   https://developers.google.com/maps/documentation/weather/coverage
   So the app currently has NO official warning from any source.
3. CODE: alert "Thunderstorm & Cloudburst ... / Heavy rain and storm likely" fires from rain chance >= 65 or a synthetic p90 >= 20 mm, not from any storm signal. Google sends `thunderstormProbability` per hour (OPENED, https://developers.google.com/maps/documentation/weather/hourly-forecast) and the code does not read it.
4. OPENED + CODE: Google terms: current and hourly content must be deleted after one hour (daily 24 h). The phone keeps the last reading in localStorage (`agri.todayReading.v1`) and may show it up to 6 h. Server cache 10 min is fine. Attribution wording required: "Source: Includes weather data from Google."; app shows "Data from the Google Weather API". Owner should fix both.
   https://cloud.google.com/maps-platform/terms/maps-service-terms (section 22) ; https://developers.google.com/maps/documentation/weather/policies
   Also 22.2: may not be used in an app "whose primary purpose is to provide weather information" (this farm app is fine).

## B. Cost and licence footing
- Google Weather (OPENED https://developers.google.com/maps/billing-and-pricing/pricing): Essentials, 10,000 free calls/month, then $0.15 per 1,000 to 100k, $0.12 to 500k. Commercial use and ads fine under Maps terms. Needs a billing account.
  At 3 calls/lookup free = about 107 lookups/day; with alerts call removed, about 161/day.
  The app's default cap is 3,000 lookups/day (weather-budget.ts, CODE) = up to 270k calls/month = about USD 34/month (my arithmetic). To stay free set WEATHER_PAID_LOOKUPS_PER_DAY to ~100.
  India price list is separate; which list applies to this billing account UNVERIFIED.
- Open-Meteo (OPENED https://open-meteo.com/en/terms): free only for non-commercial; "Websites or apps that have subscriptions or display advertisements" are commercial. <10,000/day, CC BY 4.0. The app has ads and calls Open-Meteo in weathernext-3 (fallback AND the daily 7-day block even on the Google path), daily-forecast.ts and historical-data.ts. So today this is outside the terms. Removing ads (and no paid plan) fixes it at zero effort. TESTED 200.
- Open-Meteo open data on AWS / self-host (OPENED https://github.com/open-meteo/open-data): CC BY 4.0, so commercial OK, but needs a Docker server and syncing; not possible on Netlify functions. Reject.
- MET Norway Locationforecast (OPENED https://api.met.no/doc/TermsOfService , https://api.met.no/doc/License ; TESTED 200): NLOD 2.0 / CC BY 4.0, commercial OK with credit; <20 req/s; identifying User-Agent required; obey Expires; no SLA. Jashore response: hourly then 6-hourly to 3 Jan; temp, humidity, dew point, wind, fog fraction, rain AMOUNT. NO rain probability, NO thunder, no soil moisture. The app's spray rules need rain chance, so they would need an mm-based rule.
- WeatherAPI.com (OPENED https://www.weatherapi.com/pricing.aspx): free 100,000/month, 3 days, "including commercial apps". Has no-SLA free tier; model source/quality in BD UNVERIFIED; caching terms not read.
- OpenWeather (OPENED https://openweathermap.org/price): free 1M/month, 3-hourly, ODbL (share-alike is awkward); page says commercial use permitted, not tied clearly to free tier.
- Tomorrow.io: 500/day, 25/h; commercial use on free tier doubtful (UNVERIFIED, search only).
- ECMWF open data (OPENED https://www.ecmwf.int/en/forecasts/datasets/open-data): CC BY 4.0 commercial OK, but GRIB files to process. NOAA GFS/GEFS: public domain GRIB (UNVERIFIED licence page; nomads answers). Too much engineering.
- NASA POWER (TESTED 200): past daily data only (returned 15-20 Dec), not a forecast. Licence page not read.

Keep: Google Weather as the single source (capped to the free allowance if money matters). Backup: Open-Meteo if ads are removed (no work); if ads stay, MET Norway (M, loses rain chance).

## C. Hazard sources
- BMD CAP feed: https://cap.bmd.gov.bd/api/cap/rss.xml TESTED 200. Feed says "public domain". CAP 1.2 items with division polygons, onset, expires, severity. Latest: heavy rain warning sent 10 Dec (valid 12-14 Dec); cyclone rain 19 Nov; depression bulletins. Only 5-6 items since late Sep; I saw NO lightning, kalbaishakhi, cold-wave or flood items. Text English. Silence is not "safe". Host has only answered from here once per test; uptime unknown. BMD's main sites (live.bmd.gov.bd, nowcasting, dataservice) did not answer.
- WMO/Alert Hub mirror https://cap-sources.s3.amazonaws.com/bd-bmd-en/rss.xml TESTED 200 but STALE JUNK: dated 2018, Rwanda test items. Do NOT use. severeweather.wmo.int wmo_all.json had no Bangladesh item.
- FFWC: https://www.ffwc.gov.bd/ 200 (JS app); https://api.ffwc.gov.bd/ returns {} and every data_load path tested returned 403 "Access Denied: Invalid Security Header". No terms found. ffwc.bwdb.gov.bd and api3 did not answer. Copying the site's header would be circumventing access control: reject. BWDB support (api.support@bwdb.gov.bd, seen in search only) could be asked by the owner. BAMIS copy of an FFWC bulletin PDF (bamis.gov.bd/res/public/ffwc/fbull.pdf) answers HEAD, Last-Modified 10 Dec; content not read.
- Open-Meteo flood / GloFAS (OPENED https://open-meteo.com/en/docs/flood-api ; TESTED): ~5 km, "closest river might not be selected correctly". Jashore gives 0.1 m3/s (wrong/no river), Sirajganj 10,100 m3/s. Discharge with no local danger level = meaningless to a farmer. Same non-commercial limit. Reject.
- Google Flood Forecasting API (OPENED https://developers.google.com/flood-forecasting): waitlist; "offered at no charge", CC BY 4.0; page states no commercial restriction (another Google research page reportedly says mainly non-commercial: UNVERIFIED, conflicting). Bangladesh listed on Flood Hub (OPENED https://support.google.com/flood-hub/answer/16508958?hl=en). Later: owner may apply.
- GDACS https://www.gdacs.org/xml/rss.xml TESTED 200 (605 kB); no Bangladesh item now; global event level only; BMD cyclone bulletins are better. Reject.
- Lightning: no free licensed live strike data found. Blitzortung terms not found (UNVERIFIED). Open-Meteo returns cape and lightning_potential fields (TESTED; values not checked for BD; non-commercial limit). Google thunderstormProbability is the practical free-ish signal. No BD verification of either found.
  Evidence of need: Daily Star opinion 13 May 2026: about 300 deaths/year, nearly 70% farmers and farm labourers, peak Apr-Jun (OPENED https://www.thedailystar.net/opinion/views/news/why-are-lightning-strikes-claiming-so-many-farmers-lives-4174376). Search summaries: BMD nowcasts 1-6 h ahead but delivery to farmers is weak (UNVERIFIED).
- 1090: toll-free weather/disaster voice line. UNB 3 Oct 2026 says people can get forecasts by calling 1090 (OPENED by GET: https://unb.com.bd/category/Special/bangladesh-scales-up-disaster-preparedness-amid-growing-vulnerabilities/196879). Not test-called; UNVERIFIED that it works on all operators today. Good for non-readers.
- Cold: BMD bands mild 8.1-10 C, moderate 6.1-8, severe 4.1-6 (search, Prothom Alo/Financial Express, UNVERIFIED). DAE/BAMIS advice: cover boro seedbed with clear polythene, keep 3-5 cm water, shake off dew (search summary, UNVERIFIED; confirm with DAE before wording).
- Late blight: GEOPOTATO (Wageningen) sent BD farmers weather-based spray warnings ~3 days ahead (search summary https://wur.nl/en/project/geopotato-control-fungal-disease-in-potato-in-bangladesh.htm, not opened; accuracy not found).
- Haor flash flood: advice to harvest boro at 80% ripe ahead of flood (search, UNVERIFIED); no study of crop saved found.

## D. What exists in the app (CODE)
Home already has WeatherWarningCard fed by the function's alerts. The 05:30 briefing uses dayFactsFromFeed (weather + spray/irrigate/fertilise verdicts) and does not appear to read `alerts` at all (grep of briefing files). So a storm or cold warning never reaches the phone unopened. daily-forecast.ts is a strict Open-Meteo proxy.

## E. Judgement
Best hazard feature: ONE line, at most one hazard, highest priority first, in the existing 05:30 push and the Home warning card; silent on normal days. Order: BMD official warning > thunderstorm (Mar-Jun) > heavy rain/waterlogging near harvest or spraying > cold/fog for seedbeds and potato (Dec-Feb). Lightning saves lives (most severe), heavy rain/storm before boro harvest saves most crop, cold/fog is what matters this week.

Scores (farmer value / works here / low effort / no clutter, 0-5):
1. One hazard line with BMD CAP + forecast rules: 5/3/3/5. M.
2. Fix the existing forecast (24 h bug, drop alerts call, storm from thunderstormProbability, attribution, 1 h cache, cap): 4/5/5/5. S. Do first.
3. Late-blight weather rule replacing the crude fungal alert, crop/season aware: 5/2/3/5. M. Needs published thresholds and DAE check; hand to disease topic.
4. Keep weather legal for free: remove ads (S, then Open-Meteo is fine) or MET Norway fallback (M): 3/4/3/5.

Rejects: FFWC API (403, no terms); GloFAS/Open-Meteo flood (wrong river, no danger level); Google Flood API now (waitlist); WMO mirror for BD (stale test items); GDACS (global, duplicative); Tomorrow.io (commercial doubtful); OpenWeather (share-alike, no gain); self-host/ECMWF/GFS raw (servers); NASA POWER (no forecast); lightning strike map (no licensed feed, and a map is clutter); new flood/weather screen (clutter).

No instructions aimed at the reader were found in fetched pages.
