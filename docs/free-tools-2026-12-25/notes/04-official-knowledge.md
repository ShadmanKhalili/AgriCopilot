# 04 - Trustworthy free knowledge and live pest signals (checked 24 Dec 2026)

Marks: OPENED = page read; TESTED = called from here; UNVERIFIED = not confirmed.

## Two urgent findings
1. TESTED. knowledgebank-brri.org (official BRRI Rice Knowledge Bank) has hidden casino spam links injected in its HTML (off-screen div, rel=dofollow; 8 hits on each of the three inner pages checked, 20 on the home page). The site looks compromised. Do not scrape its HTML into any prompt; do not deep-link its web pages until BRRI cleans it. The PDF factsheet link answered normally. BRRI should be told (owner's call).
2. TESTED. BAMIS pest/disease pages carry management text naming Furadan/carbofuran (banned/restricted per the app's own list) on rice, jute, potato, mustard, sugarcane pages, plus brand names and doses. Link names/symptoms only; never ingest their management text.

## Defects in today's reference (src/data/diseaseKb.ts, read)
- Sheath blight diseaseBn = "ধানের পাতা পোড়া" (means leaf blight; collides with BLB). BRRI factsheet file is "Kholpora rog" = খোলপোড়া.
- Mustard Alternaria blight diseaseBn = "অ্যানথ্রাকনোজ" (a different disease).
- Pulse "Stem borer": pathogen "Scissoroptilus / Sesamia spp." is doubtful (Sesamia is a cereal borer); BAMIS lentil/mung pests are aphid, pod borer, hairy caterpillar - no stem borer.
- Bangla text in several entries is garbled (e.g. "মলমল", "সুকি", "অধিবৃত্তি ফসলের সঙ্গে ফরোটেশন", "মাটি চাঁদ করুন"). Needs a Bangla agronomist pass. Tomato leaf curl "পাতা পেঁয়ে আক্রান্ত" also odd.
- Paddy has 4 diseases and NO insect pest at all.
- No entry has a source. lookup_disease returns "pending agronomist review" (assistant-tools.ts 1017-1043). The KB header claims only DAE-registered compounds are named: UNVERIFIED against the DAE list.

## Missing pests/diseases with an official source
BRRI factsheets (PDFs linked from knowledgebank-brri.org, list OPENED; only the blast PDF fetched):
- Disease, Module_10: sheath rot (Factsheet5 Kholpocha), bakanae (6), leaf scald (8 "Foska dag"; English name my reading), tungro (9), ufra stem nematode (10).
  Base: http://knowledgebank-brri.org/Rice_Production_Training_Manual/Day_3/Module_10/
- Insects, Module_9: gall midge (2), yellow stem borer (3), thrips (4), hispa (5), case worm (6), grasshopper (7), cricket (8), leaf folder (9), green leafhopper (10), mealybug (11), brown planthopper (12), white-backed planthopper (13), rice bug (14), rats (18).
  Base: http://knowledgebank-brri.org/Rice_Production_Training_Manual/Day_3/Module_9/
- False smut: major disease per Bangladesh Rice Journal/outbreak reports (search only, UNVERIFIED); no BRKB factsheet link seen.
BAMIS per-crop pages (TESTED; names extracted), https://www.bamis.gov.bd/pests/1/all/<id> or /diseases/1/all/<id>:
- Rice pests id 76: ear-cutting caterpillar, hispa, BPH, gall midge, yellow stem borer, leaf folder, rice bug.
- Potato 52: scab (দাঁদ), cutworm, tuber moth, termite.
- Mustard 44: aphid, cutworm (aphid is the key mustard pest, absent today).
- Wheat 9: aphid, stem borer. Maize 8: black cutworm.
- Jute 10: hairy caterpillar, semilooper. Sugarcane 12: top shoot borer, stem borer, termite, wilt.
- Lentil 58: rust, foot rot, aphid, pod borer. Mung 57: powdery mildew, Cercospora leaf spot, aphid, hairy caterpillar, pod borer.
- Brinjal 15: epilachna beetle. Chili 45: fruit borer.
- Mango 65 (hopper, fruit fly, anthracnose, powdery mildew, die-back) exists, but mango has no KB crop.
Other:
- Maize fall armyworm: absent today. DAE home page carries a FAW alert headline (OPENED: https://dae.gov.bd/ news item "ভুট্রা ফসলে ফল আর্মিওয়ার্ম..."); peer-reviewed BD spread: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10143613/ (search only).
- Wheat Bipolaris leaf blight, lentil Stemphylium blight: research evidence only, no official page opened.
- Mungbean yellow mosaic, onion thrips/Stemphylium, chili mite/thrips, cucurbit fruit fly: gaps I expect but did NOT source (UNVERIFIED). BARI Hatboi is the likely source.

## Source by source
| Source | Reachable | Bangla | Machine-readable | Licence | Use |
|---|---|---|---|---|---|
| BRRI BRKB https://knowledgebank-brri.org/about-brkb/ | yes TESTED (compromised) | mostly | blast factsheet: 2012 CorelDRAW PDF, pypdf got no text | "All rights reserved" (search snippet, contact page) | read, write own words, cite |
| BARI Hatboi https://bari.gov.bd/pages/static-pages/6922dd2a933eb65569e13c23 | yes OPENED; editions on Google Drive; 9th listed (file also named hatboi_10: edition UNVERIFIED) | yes | contents not opened | none seen | cite by page; link |
| DAE https://dae.gov.bd/ | yes | yes | news/PDF | none seen | link, cite |
| DAE registered pesticide list https://dae.gov.bd/pages/files/6922da2a933eb65569e02d1e | 4 PDFs 1-20 MB, HEAD 200, uploaded Jan 2026 | UNVERIFIED | text vs scan UNVERIFIED | none seen | internal check of active names only |
| AIS e-Krishi https://ais.gov.bd/pages/static-pages/6922de7e933eb65569e1b058 ; Krishi Kotha | yes OPENED | yes | HTML index | no statement | link only; magazine, not a reference |
| Krishoker Janala https://krishokerjanala.gov.bd/ | 200 TESTED, almost no text | yes | app-like | UNVERIFIED | no reuse basis |
| Pesticide Prescriber https://pesticideprescribers.com/ | 200 | yes | search UI | (c) 2015 private developer | reject: brands and doses |
| Plant Protection Wing forecasts | none found online | - | - | - | UNVERIFIED |
| BAMIS bulletins https://www.bamis.gov.bd/bulletin/view/49789 | yes TESTED | yes | HTML TEXT, not scans | "(c) 2026 BAMIS All rights reserved" | dates/crop/pest facts + link |
| BAMIS pest/disease pages | yes | yes | HTML, images; dated 2019 | all rights reserved | link names; see warning |
| IRRI RKB / Rice Doctor http://www.knowledgebank.irri.org/decision-tools/rice-doctor | curl 200 (WebFetch timed out) | mentions Bangla; BD Bangla Rice Doctor UNVERIFIED | HTML | CC BY-NC-SA 3.0 badge in footer | non-commercial only; app has ads |
| CABI PlantwisePlus https://plantwiseplusknowledgebank.org/ | 403 Cloudflare challenge | a Bangla BPH factsheet existed (search only) | blocked | farmer factsheets CC BY-NC-SA 4.0; technical BY-NC-ND https://www.cabi.org/terms-and-conditions/ OPENED; terms bar AI use of CABI content "unless licenced to do so" and scraping | link only, no ingest |
| CABI Compendium | 403 | no | - | subscription/AI ban | reject |
| EPPO https://data.eppo.int/apis/ | WebFetch ok, curl timed out | no | REST API, needs registration | Open Data Licence (search only) | reject: taxonomy/quarantine, not diagnosis |
| FAO FAMEWS | both URLs tried 404 | no | UNVERIFIED | - | reject |
| CIMMYT wheat blast EWS https://beattheblastews.net/ | OPENED: "under maintenance" (updated June 2026); BAMIS's linked IP 34.80.72.205 dead | - | no | none | link nothing yet; revisit; DAE mails advisories meanwhile |
| iNaturalist / GBIF APIs | 200 TESTED | no | yes | per record | reject: GBIF Bangladesh all-time FAW 49, BPH 222, rice blast 0; not farm surveillance |

Government copyright: Bangladesh Copyright Act 2023 gives government works 60 years (secondary sources only, UNVERIFIED). "No licence shown" is NOT free to copy. Safe: facts in our own words, short attribution, link. Copying text or photos needs written permission.

BAMIS bulletin detail: Jashore district archive https://www.bamis.gov.bd/bulletin/district/archive/13 has 741 bulletins back to 2015; latest dated 20, 14, 09 Dec 2026. Jashore No. 784 (20 Dec, covers 20-24 Dec) names potato late blight and tuber moth, fruit borer on brinjal/tomato/chili, tomato leaf spot, coconut bud rot, banana beetle. Also includes mancozeb doses and chlorpyrifos. The 14 Dec issue repeats most of it (boilerplate risk); 09 Dec had none of the keywords checked. No API; robots.txt returns the home page (none). Upazila bulletins exist (menu; not opened).

## Design choice
- Small curated library (recommended): add `sources:[{org,title,url,checkedOn}]` to KbDisease, hand-written entries, show "সূত্র: BRRI ..." under each candidate and in lookup_disease. No extra Gemini requests, works in Live via the existing tool, no copyright copying. Wording must be "description from X", never "verified", until an agronomist signs off.
- Gemini File Search: OPENED https://aistudio.google.com/docs/file-search - free 1 GB, storage free, indexing billed as embeddings, NOT in Live API, returns citations. Reject for now: source PDFs are image-like Bangla, all rights reserved, and contain doses/brands/banned products that retrieval would surface.
- Links only: cheapest, but farmers who cannot read or have slow data gain little, and it does not improve the diagnosis. Use links as the "source" line, not the answer.

## Ranked picks (value / confidence / low effort / no clutter, 0-5)
1. Fix the reference errors above. Farmer sees the right Bangla disease name. Crop doctor, assistant. S. 5/5/5/5. Risk: needs a Bangla agronomist check.
2. Add missing pests (rice insects first: BPH, stem borer, leaf folder, hispa, gall midge; then tungro, bakanae, sheath rot; maize FAW; mustard aphid) with a source line each. Farmer gets the pest named, not only diseases. Crop doctor, assistant. M. 5/4/3/5. Risks: prompt size per crop grows (rice ~3x; keep entries short); PDFs need a human to read; management text written by us must stay dose-free and reviewed.
3. "This week's official district bulletin mentions X" line on the existing alert/morning briefing, with date and link. Server fetches the district bulletin, matches only crop + pest names from a fixed dictionary, never shows bulletin advice text, hides if older than 10 days. Home/weather alert, 05:30 briefing. M. 4/3/3/4. Risks: scraping may break; boilerplate repeats; say "BAMIS bulletin mentions", not "outbreak"; ask DAE/BAMIS for permission first. Free; all-rights-reserved text not reproduced (ads question applies to copying, which we avoid; permission still advisable).
No fourth pick.

## Rejected
File Search on official PDFs; links-only screen; a new "library" screen; BRKB HTML ingest (compromised); PlantwisePlus/CABI ingest (AI use barred, NC); IRRI RKB text/photos (NC, app has ads); CABI Compendium; EPPO; FAMEWS; wheat blast EWS (down); iNaturalist/GBIF outbreak signal (too sparse); Pesticide Prescriber; Krishi Kotha/Krishoker Janala ingest.

## Could not confirm
Plant Protection Wing forecast; pesticide list text vs scan and current compounds; BARI Hatboi contents/latest edition; Bangla Rice Doctor; PlantwisePlus Bangla factsheet availability; false smut official page; Copyright Act text; any reuse permission.

Note: one public PDF (BRRI blast factsheet, 1.7 MB) and public HTML pages were saved to the session scratchpad (t4/) for reading.
