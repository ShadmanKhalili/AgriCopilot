# 02 - Photo diagnosis: accuracy, speed, weak internet (researched 24 Dec 2026)
Marks: OPENED = page/metadata read; TESTED = endpoint called; UNVERIFIED = not confirmed. Page reads via WebFetch are a small model's summary of the page.

## Answer
1. Measure first: a small Bangladesh field-photo test set run against the real prompt.
2. Repair the disease reference (it has real errors), then add reference photos where the test shows gain.
No free on-device model is good enough to show a farmer an answer.

## What the code does now (read)
- diagnoseCrop: gemini-3.5-flash-lite (advanced 3.6-flash), high media resolution, up to 5 photos + auto crop, KB text for the chosen crop. No reference images. No accuracy test found.
- Offline: handleDiagnose just refuses ("try again when connected"). Photos are held in component/parent state; I saw no on-disk save.
- Comment in diseaseKb.ts/ai.ts cites 45.9% -> 88.9%. That study was six tomato diseases, PlantVillage; same method on in-the-wild PlantSeg: 77.3% (OPENED via Europe PMC XML, PMC12709970; Gemini alone there 56.1% lab). Do not expect 88.9% in a field.

## KB faults seen in src/data/diseaseKb.ts (code read; plant-pathology judgement from general knowledge, check with BRRI/BARI)
- Chili anthracnose (fungus): management names Chlorantraniliprole, an insecticide (lines 271, 273). Fix now.
- Mustard Alternaria blight: Bangla name is "অ্যানথ্রাকনোজ" (anthracnose).
- Sheath blight: Bangla name "ধানের পাতা পোড়া" (reads as leaf blight; usual term খোলপোড়া).
- Brown spot text mentions false smut (a different disease).
- Maize: turcicum blight and "northern leaf blight" are the same disease, listed as look-alikes.
- Sugarcane smut pathogen is Sporisorium scitamineum, not S. reilianum.
- Wheat blast head symptom ("black powdery mass replaces grain") looks wrong; typical sign is bleached spike.
- Much Bangla text is garbled (e.g. leaf curl "পাতা পেঁয়ে আক্রান্ত"). Needs a native agronomist.
- Missing: rice tungro, stem borer, planthopper, leaf folder, false smut; potato viruses; maize fall armyworm. Early detection fails when the pest is not on the list.

## (1) Datasets (Mendeley public API / pages). All CC BY 4.0 = allowed with or without ads, attribution needed
| Crop | Dataset | Size / classes | Background |
|---|---|---|---|
| Rice | data.mendeley.com/datasets/86s4jzj2m4 v3 OPENED | 9,769; healthy, blast, brown spot, leaf smut, tungro, sheath blight; severity + growth stage metadata | field, Gazipur |
| Rice | /kx9rx8p2mz OPENED | 1,555; healthy, BLB, brown spot, tungro | field per page |
| Brinjal | /nft66vt53x v2 OPENED | 2,206 original; 11 | field |
| Potato | /d5b3fzpw3g OPENED | 804 original; 6 | field, one BARI station |
| Chilli | /tm3v4zmh7c OPENED | 8,814; 6 | from fields |
| Tomato | /jttrv2w27r OPENED | 2,995; 7 (incl. Mg deficiency, leaf miner) | diverse |
| Tomato | /74zvtzx9pr OPENED | 1,007; 9 | field, cropped to leaf |
| Maize | /3myfctrgk3 OPENED | 1,996; blight, fall armyworm, grey spot, healthy | field, Jhenaidah |
| Jute | /5294gb7b5p OPENED | 900; Cercospora, golden mosaic, healthy | "real-world" |
| Betel | /g7fpgj57wc OPENED | 1,000 original; healthy, dried, bacterial, fungal | unstated |
| Lentil | /7vb77bz2st OPENED | 4 classes | country UNVERIFIED |
- Not found: mustard, onion, wheat field disease sets from Bangladesh (DataCite title search + web search; absence not proven). Cucumber, sugarcane: none found. Watermelon /ntzym554jp exists, not opened.
- Background field vs lab is as the authors state; I viewed no images. The Kaggle/Hugging Face side gave little (HF Project-AgML: tea, papaya, cotton, okra Bangladesh sets, CC BY 4.0, TESTED list only).

## (2) Models for the phone
- onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX: int8 2.7 MB, transformers.js, licence "other", trained on PlantVillage (38 classes, 95.4% lab) (OPENED/TESTED). No rice, brinjal, chilli, onion, jute, mustard. REJECT.
- HF rice models (apache-2.0 tags): DINOv2/ViT/Swin sizes, one MobileNetV2 tflite; no field evidence (list only).
- Lab-to-field: Bangladesh rice cross-dataset study arxiv.org/html/2609.31709 (OPENED, preprint): in-dataset macro-F1 0.719, across datasets 0.436; field sets in-dataset only 0.62-0.64. So a self-trained on-phone classifier would be wrong very often. REJECT for diagnosis. (Photo-quality check can be done without any model.)

## (3) Identification services
- Pl@ntNet diseases: free 500/day, "Commercial use is allowed as long as you stay within 500 identifications per day", diseases included, credit optional (OPENED my.plantnet.org/pricing). Docs: "only a limited list of species and pathologies" (OPENED /doc/api/diseases). /v2/_status 200, /v2/diseases 401 without key (TESTED). Coverage of these crops UNVERIFIED; no field accuracy found. Sends farmer photos to a new party. Only: owner gets key, list /v2/diseases, run the test set; adopt only if it beats Gemini.
- Kindwise crop.health: 100 one-off credits then paid (search summary, UNVERIFIED). REJECT.

## (4) Cheap measurement
- About 25 photos per class is too many for all; start with 150-200 photos: rice, potato, brinjal, chilli, tomato; 8-10 per class; include healthy, one "not in KB" class, and mild/early cases (RiceLeafDiseaseBD has severity metadata).
- Script calls the same prompt builder as the app; record top-1, top-3, confidence when wrong, healthy called diseased. Label crop as the farmer would. Repeat per change.
- 200 calls on 3.5 Flash Lite fits 500/day but that pool is shared with farmers: use a separate project key (owner creates it) or run across quiet days. Also worth trying Gemma 4 (14,400/day) as a comparison.
- Limits: public photos are cleaner than farmers' photos and may have been in model training, so scores are optimistic. Later add consented real photos with SAAO/expert labels (app already has expert consultation and feedback).

## (5) Prompt methods, evidence
- Reference images: arxiv.org/html/2605.09768 (OPENED first 100k chars; Claude Sonnet, not Gemini; lab/field not split): references alone +1.3 / +5.1 / +10.0 points at k=1/4/8 per class; symptom text alone +4.5; both +7.1 / +12.1 / +16.2. Uneven by crop (tomato 52.3 -> 76.1; mango already high).
- LeafBench arxiv.org/html/2602.13662 (OPENED): Gemini 2.5 Pro 78.5% disease identification on multiple-choice; not open-ended, not comparable to our app.
- gemini-embedding-2 takes images, max 6 per request (OPENED aistudio.google.com/docs/embeddings). Retrieval by embedding is possible but I found no plant evidence; do fixed per-crop references first.
- Two questions to the farmer: no direct agriculture evidence found. Plausible (clinical text added to images helps, search summary only). UNVERIFIED; test with the set if tried.
- Several photos: no measured field evidence found; app already takes 5. Better: guide the 2nd photo (leaf underside / whole plant). UNVERIFIED.
- Plantix in India: first answer right in just over 51% of 900 expert cases, 2019, early version (search summary, UNVERIFIED). Useful as humility marker.

## Gemini free-tier terms (OPENED aistudio.google.com/docs/terms)
"Do not submit sensitive, confidential, or personal information to the Unpaid Services." Reviewers may see inputs. The app's photos/notes go there now; owner should know.

## Picks (value / confidence / low effort / no clutter, 0-5)
1. Field test set + score script. 5/5/3/5. M (1-3 days). Farmer notices nothing directly. Improves Crop doctor. Risk: optimistic scores.
2. Repair and extend the disease reference (BRRI/BARI as sources), agronomist review. 5/4/3/5. S for the errors, M for pests. Farmer notices right names and pests. knowledgebank-brri.org answered 200 (TESTED, content and reuse terms not read).
3. Reference photos (CC BY), attached on the server, only for crops where the test shows gain; show one matching photo in the result "does yours look like this?" (helps non-readers). 4/3/3/4. M. Risk: farmer trusts a look-alike; keep "likely"; token cost and speed; never send from phone.
4. Save photos on the phone when there is no signal and send when it returns (same button). 4/4/3/5. S-M. Not a free-resource item; answer must show the photo date.

## Rejected
- On-phone PlantVillage model: wrong crops, lab-trained.
- Self-trained on-phone classifier: field transfer too weak, L effort, large download on slow data.
- Pl@ntNet as second opinion now: coverage for these crops unknown.
- Kindwise: not free beyond trial.
- Embedding retrieval: untested, more machinery than fixed references.
- Forced farmer questionnaire: no evidence, adds friction.

## Not confirmed
Pl@ntNet crop list; any Gemini field accuracy on Bangladesh crops; gain of reference images on Gemini; images' real backgrounds; mustard/onion/wheat data; free-tier token-per-minute limit for reference images.
