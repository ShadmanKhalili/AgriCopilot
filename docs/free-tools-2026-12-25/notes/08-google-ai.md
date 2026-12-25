# 08. Google's free AI offer for this app (checked 24 Dec 2026)

Marks: OPENED = page read; CODE = read in the repo (read-only); UNVERIFIED. No Google API was called, so nothing here is TESTED.

## Headline facts
- The app's photo check and "second check" both run on gemini-3.5-flash-lite (500/day). "Advanced" (premium only) uses 3.6 Flash (20/day). CODE src/services/ai.ts 319-322, 672, 826.
- gemini-3.1-flash-lite (a separate 500/day) is used nowhere in the repo. CODE. The photo fallback list becomes [3.5-flash-lite, 3.5-flash-lite] (ai-proxy.ts 183-195), so there is no real fallback. A Netlify env override could not be seen.
- Daily quota resets at midnight Pacific = 14:00 Dhaka in December. OPENED rate-limits. The 05:30 briefing and morning checks draw on what is left from the previous afternoon.
- One signed-in account may use 100 AI calls a day = 20% of the Flash Lite pool (usage-quota.ts 69-74; AI_FREE_DAILY_LIMIT). CODE.
- Terms (effective 23 Mar 2026), unpaid services: "Do not submit sensitive, confidential, or personal information". Google may use inputs and human reviewers may read them. Farmer photos, voice and farm context go there now. Also "18 years of age or older", including apps "likely to be accessed by" under-18s. No clause bans crop advice; the ban is on medical advice. https://aistudio.google.com/docs/terms (OPENED). Bangladesh is an available region: https://aistudio.google.com/docs/available-regions (OPENED).

## Ranked picks (scores 0-5: farmer value / confidence / low effort / no clutter)

### 1. Use the second Flash Lite pool and share it fairly (5/4/5/5), effort S
- Farmer notices: the photo check stops failing by mid-morning. Screen: Crop doctor.
- Do: allow 3.1 Flash Lite in AI_TEXT_MODELS and in the fallback chain (code change in getCandidateModels too); lower AI_FREE_DAILY_LIMIT (e.g. 20); log usageMetadata.
- Free: 500/day each (brief). Price page: free tier yes. https://aistudio.google.com/docs/pricing (OPENED). No ads/fees clause found in the API terms (read in full).
- Limits: 3.1 Flash Lite quality on these diseases is UNVERIFIED. Run the same 20-30 real photos through both first.

### 2. Free photo gate with Gemini Decision 2 (4/3/3/5), effort M
- What: new Decisions API; reads images; answers yes/no, choice, score with probabilities. Free: 200 requests/min, 50,000 tokens/min, 10,000/day. https://aistudio.google.com/docs/decisions-api and /rate-limits (OPENED).
- Farmer notices: "take a closer photo" at once, before a scarce check is spent. Screen: Crop doctor upload (no new screen).
- Questions: is this a real plant; is the affected part sharp and close; which of the app's crops.
- About 1,120 tokens per image, so roughly 30-40 images a minute.
- Cautions: not in the owner's quota list, so availability on this key is UNVERIFIED. No Bangla or plant accuracy evidence. Call by REST (docs want SDK 3.2+, app has @google/genai ^1.29). Never let it block a farmer for good: offer "send anyway". Do not use it to name diseases.

### 3. When photo pools are used up, offer the existing Live session with the same photo (4/3/3/4), effort M
- Farmer notices: instead of "try tomorrow", a spoken Bangla answer about the photo. Screen: Crop doctor error state.
- Can it: yes technically. gemini-3.8-live takes text, images, audio; output audio and text transcripts; function calling. https://aistudio.google.com/docs/models/gemini-3.8-live (OPENED). 4 Live and Live 1 list video too.
- Should it be the MAIN check: no. No response schema, so the app's 3-candidate, confidence and dose filters cannot be applied to speech before the farmer hears it. No accuracy comparison. Keep the photo check primary.
- Limits: without compression 15 min audio / 2 min audio-video; app already sets compression (CODE). 3.8 Live free RPM/TPM/RPD and concurrent sessions are not on the public rate page (UNVERIFIED; owner sees "no daily limit"). gemini-4-live free: 65,000 tokens/min. Do NOT switch to gemini-live-1: free tier 5 concurrent and 20 requests/day. Duplex: 1 session, 5/day, English-optimised.
- Arithmetic (estimate): the app sets MEDIA_RESOLUTION_HIGH = 280 tokens per frame at 1 frame/s = 16,800/min + audio 1,500/min = 18,300/min. Against 65,000 TPM that is about 3 farmers streaming at once. LOW/MEDIUM = 70 per frame = 5,700/min, about 11. Frames pause while anyone speaks, so real use is lower. Accuracy effect of lower resolution UNVERIFIED. https://aistudio.google.com/docs/media-resolution (OPENED).

### 4. Gemma 4 for text-only light jobs, after a Bangla test (3/3/3/5), effort M
- What: gemma-4-31b-it and gemma-4-26b-a4b-it on the same API; image input, function calling, system instructions; thinking only "high" or "minimal". Free tier only (no paid). https://gemma.ai/deployment/gemini-api/ , /docs/pricing (OPENED). 14,400/day (brief).
- Farmer notices: nothing directly; summaries, translation and briefing wording stop eating photo quota. Screens: briefing, live summary, translation.
- Evidence: model card MMMLU (multilingual) 31B 88.4, 26B 86.3, against Gemma 3 27B 70.7; MMMU Pro (vision) 76.9 / 73.8. https://gemma.ai/models/gemma-4/model-card/ (OPENED). NO Bangla-only figure and NO plant-disease figure found. Not ready to be the photo fallback; test on labelled Bangladeshi photos first.
- Code blocks: proxy regex accepts only /^gemini-/; thinking config and safety settings need handling.
- UNVERIFIED: Gemma tokens/minute on free tier (forum posts say anything from 16K to unlimited), latency inside Netlify's ~22 s budget, responseSchema support.
- Benchmarks on general models for plant disease warn: LeafBench (arXiv 2602.13662, abstract OPENED) finds healthy/diseased >90% but fine pathogen ID below 65% on 12 VLMs (abstract does not show Gemma 4).

## Rejected
- Live session as the main disease check: unstructured speech, unproven, TPM-bound.
- Embeddings / File Search: the disease reference is small and picked exactly by crop name; File Search (1 GB free, OPENED) only worth it if many official PDFs are added.
- Batch API: not on the free tier (price page).
- Explicit context caching: saves money, not free requests. Implicit caching is automatic (4,096-token minimum for the Flash models listed); once paying, put the fixed text before the photos (app now puts photos first). https://aistudio.google.com/docs/caching
- Chrome built-in AI / Prompt API: Chrome for Android "not yet supported". https://developer.chrome.com/docs/ai/prompt-api (OPENED).
- ML Kit / Gemini Nano: native Android apps on selected newer phones, not a web app. https://developers.google.com/ml-kit/genai (OPENED).
- Gemma 4 E2B in browser (LiteRT-LM): 2.6 GB file, about 1.8 GB GPU memory even on a Mac in the published web test. https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm (OPENED). Impossible on cheap phones and slow data.
- Firebase AI Logic: the app already has its own server proxy; "free-of-charge" wrapper adds nothing.
- App Check: already in the code (src/appCheck.ts). Just confirm it is enforced.
- Crashlytics: no web support. Remote Config (100,000 fetches/day free): env vars already do the job. Performance Monitoring: free, but adds code near the bundle limit. https://firebase.google.com/pricing (OPENED).
- $300 Google Cloud trial for AI: "can't be used towards the Gemini API". https://aistudio.google.com/docs/billing
- AI Futures Fund: equity investment programme, rolling; not a free-quota source. https://labs.google/aifuturesfund/ (OPENED). No country rule shown.
- Google.org: no open agriculture call found (search only; UNVERIFIED that none exists).

## How many farmers per day (estimate; one farmer-day assumed = 1 photo check + 0.3 second check + 3 chat/summary/briefing calls = 4.3 Flash Lite calls)
- Today: 500 / 4.3 = about 115 farmers. Photo checks alone: at most 500 (retries reduce this).
- With pick 1: 1,000 / 4.3 = about 230 farmers. Photo checks alone: at most 1,000.
- With Gemma doing the 3 text calls (pick 4): 1,000 / 1.3 = about 770.
- Per-minute limits for Flash Lite are only in the owner's AI Studio dashboard (UNVERIFIED); a morning rush may hit them first.
- Read-aloud: TTS is 10 + 10 requests/day, a much tighter limit than any above for non-readers.

## When to pay and what it costs
- Pay when Flash Lite 429 errors appear on ordinary days (roughly 100-200 daily active farmers), or sooner for privacy: paid data is not used to improve products.
- Tier 1 = billing + "minimum Prepay purchase (usually $5)"; cap $250. Card payment from Bangladesh UNVERIFIED.
- Assumed per photo check: 4 images x 1,120 + about 3,500 text = about 8,000 input tokens; about 2,500 output including thinking. These are estimates, not measured.
  - 3.1 Flash Lite ($0.25 / $1.50): about $6 per 1,000 checks.
  - 3.5 Flash Lite ($0.30 / $2.50): about $9 per 1,000 checks (10 images: about $11).
  - 3.6 Flash from 1 Jan 2027 ($1.50 / $7.50; half that until 31 Dec): about $31 per 1,000.
  - A second check is another call, roughly doubling that farmer's cost.
  - 3.8 Live: $0.005/min audio in, $0.018/min audio out, $0.002/min video; a 3-minute session is about $0.05 = about $50 per 1,000 (estimate; context re-reading can raise it).
- https://aistudio.google.com/docs/pricing (OPENED)

## Free credits for a solo builder in Bangladesh
- Google for Startups Cloud, Start tier $2,000: startups founded in the past 2 years, working MVP, business model, "plans to seek venture funding soon"; website with matching email domain; no nonprofits or dev shops; Google's discretion. https://cloud.google.com/startup , /startup/faq (OPENED). A solo social-good app without a company is unlikely to qualify. Bangladesh eligibility not stated beyond "region where Google Cloud is available". Whether these credits pay Gemini API: UNVERIFIED (some Cloud credits can, only after a Prepay purchase).
- $300 trial: not for Gemini API; can pay other Cloud/Maps services.
- Maps Platform: Weather Essentials 10,000 free calls/month, then $0.15 per 1,000; credits for eligible nonprofits/startups through Google for Nonprofits or the startup programme. https://developers.google.com/maps/billing-and-pricing/pricing and /public-programs (OPENED).

## Other findings worth passing on
- The price page shows free tiers for newer gemini-helium and gemini-4-hydrogen. Their free daily numbers are only in the dashboard; owner should look (they may be a better second check). UNVERIFIED for this key.
- Google Search grounding shows "Not available" free for 3.6 Flash; the app still sends it to 3.6 (ai-proxy.ts 160), then retries without. Possible wasted calls after each cold start. CODE.
- gemini-3.8-live and 4-live: "No shutdown date announced". https://aistudio.google.com/docs/deprecations
