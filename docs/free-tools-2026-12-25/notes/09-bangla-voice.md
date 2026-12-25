# Free Bangla speech for farmers who cannot read (checked 24 December 2026)

Marks: OPENED = page read. TESTED = called from here. UNVERIFIED = snippet, inference or not checked.
Nothing was listened to. No sound-quality claim here is mine.

## 0. What the code does today (read: src/utils/speech.ts, ListenButton.tsx, src/services/ai.ts)
- Phone voice only, `bn-BD`, rate 0.95. No Bangla voice: a written toast. A non-reader cannot read it.
- If the voice list stays empty after 1 s, it speaks anyway and reports "started". It may be silent. There is no `onstart` watchdog.
- ConsultationRoom.tsx calls `speakWithBrowser` directly; a failure is not handled there.
- AgriCopilot.tsx (diagnosis) already calls Gemini TTS (`generateSpeech`, voice Kore), then falls back to the phone. Brief says 10 requests per TTS model per day, shared by all farmers.
- About 20 places use ListenButton or speakChecked, so one change in speech.ts reaches them all.

## 1. Phone voice on cheap Android
- Google lists Bangla (Bangladesh) among TalkBack / Google TTS languages. OPENED https://support.google.com/accessibility/android/answer/11101402
- Engine varies by device (Google, maker's own, third party); extra voice data must be installed by hand. OPENED https://support.google.com/accessibility/android/answer/6006983
- Samsung: languages depend on downloaded voice data and chosen engine. No Bangla statement. OPENED https://www.samsung.com/in/support/mobile-devices/how-to-use-the-text-to-speech-feature-on-your-galaxy-phone-or-tablet/
- Chrome on Android fills getVoices() late, and may list languages that are not installed (Chromium issue 331977824; page needs JavaScript, seen only as a search summary). UNVERIFIED
- How many cheap phones in Bangladesh have a Bangla voice: NO DATA FOUND. Measure it: count `speakChecked` results ('started' / 'no-voice' / silent), no personal data.

## 2. Open Bangla text-to-speech
| Model | Licence | Size / where it runs | Verdict |
|---|---|---|---|
| Piper bn_BD-google-medium (16 speakers) | voice data CC BY-SA 4.0 (OpenSLR 37) + CMU licence; engine GPL-3.0 | 76.8 MB ONNX, CPU | Good for making clips on a PC. Too heavy for the farmer's phone. OPENED https://huggingface.co/rhasspy/piper-voices/raw/main/bn/bn_BD/google/medium/MODEL_CARD ; samples at https://huggingface.co/rhasspy/piper-voices/tree/main/bn/bn_BD/google/medium/samples |
| Meta MMS-TTS ben | CC BY-NC 4.0 | small VITS | Out: not for an app with ads or fees. OPENED https://huggingface.co/facebook/mms-tts-ben |
| AI4Bharat Indic Parler-TTS | Apache 2.0 | large, needs GPU for speed (speed UNVERIFIED) | Out: no free host. OPENED https://huggingface.co/ai4bharat/indic-parler-tts |
| AI4Bharat IndicF5 | MIT (API tag, TESTED) | large, GPU (UNVERIFIED) | Out: same. A Bangladeshi fine-tune (ehzawad) is non-commercial (search only) |
| EMTIAZZ Bangladeshi VITS | Apache 2.0 | 998 MB checkpoint | Unknown quality and data rights. OPENED model card |
| Kokoro-82M | Apache 2.0 | small | No Bengali voice. TESTED VOICES.md |
| sanoTTS (tiny, browser) | GPL-3.0 | KB to MB | No Bengali in its language list. OPENED |
| sherpa-onnx in browser | - | - | Bengali web build not confirmed (GitHub API rate limit, 404). UNVERIFIED |
| Coqui XTTS-v2, F5-TTS | non-commercial / restricted | GPU | Out. Licence tags TESTED |
| Government "লেখা থেকে কথা" read.bangla.gov.bd | no terms or API seen | web page, answers (TESTED 200) | A JavaScript page; no documented API. Ask EBLICT before any use. UNVERIFIED |

Hugging Face Spaces: Gradio/Docker spaces now need a paid plan to create (PRO), and free hardware sleeps. OPENED https://huggingface.co/docs/hub/spaces-overview . So "run an open model on a free Space" is no longer free.

## 3. Cloud free allowances
- Google Cloud TTS. "You must enable billing"; charged automatically above free use. Free per month: Chirp 3 HD 1M characters; Standard 4M; WaveNet 4M (page shows the two sharing one SKU); Neural2 1M. OPENED/TESTED https://cloud.google.com/text-to-speech/pricing
  - Bangla voices listed: bn-IN only (30 Chirp3 HD, 4 Standard, 4 WaveNet). No bn-BD Chirp/Standard. TESTED https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types
  - Gemini-TTS on Cloud lists bn-BD, but is priced per token with no free allowance in the table. OPENED
  - Commercial use: normal paid Cloud service, so ads or paid plan are fine (terms not separately read).
  - The repo's .env.example has GOOGLE_MAPS_API_KEY and a weather key, so a billing account probably exists. UNVERIFIED
- Gemini API (AI Studio) TTS: Bangla supported, free of charge, small daily limit. Unpaid service: Google may use content and humans may review it. "won't claim ownership" of output. OPENED https://ai.google.dev/gemini-api/terms , https://ai.google.dev/gemini-api/docs/speech-generation . Fine for fixed lines (no farmer data).
- Azure: bn-BD-NabanitaNeural (female), bn-BD-PradeepNeural (male). F0: 0.5M neural characters per month. OPENED https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts and https://azure.microsoft.com/en-us/pricing/details/speech/ . Sign-up needs phone and card (verification hold), new account, new third party. OPENED https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account . Whether free services last past 30 days without moving to pay-as-you-go: UNVERIFIED, check first.
- Independent test (Dhaka company, Oct-Nov 2026, 211 sentences): naturalness of 5: ElevenLabs 4.71, Gemini 3.8 Flash TTS 4.51, others lower (Azure among them). OPENED https://github.com/riverbornai/bangla-text-to-speech-benchmark . Google Chirp3 HD was not clearly in the model list.

## 4. Speech to text (voice input)
- App today: browser SpeechRecognition bn-BD. Audio may go to the browser maker's server; then needs internet. OPENED MDN "Using the Web Speech API".
- Google Cloud STT V1: 60 free minutes a month; V2 table shows no free band. bn-BD in chirp_2 / chirp_3. Billing needed. TESTED pricing and language pages.
- AI4Bharat IndicConformer: MIT, gated (must share HF details), 600M multilingual, server only. OPENED
- Rural dialects are poor everywhere: a model fine-tuned on 10 dialects still had WER 74.1% on RegSpeech12 (search summary of https://arxiv.org/abs/2510.06188; abstract OPENED, figure UNVERIFIED). Adapted Omnilingual ASR: 72.97% WER on 12 dialects (undergraduate thesis, UNVERIFIED).
- No open Bangla dialect leaderboard worth trusting: the one found uses 10 clips. OPENED
- Verdict: add no new ASR. Keep browser input plus Gemini voice chat. Always show big picture choices and read back what was heard before saving anything.

## 5. Designing for people who cannot read
- Text interfaces "unusable by first-time low-literacy users"; graphical UI had highest task completion; spoken dialog faster for those who understood it; live operator far more accurate. Medhi et al, TOCHI 2011. OPENED https://www.microsoft.com/en-us/research/?p=161317
- VideoKheti, 20 farmers in rural India: speech + pictures + touch still left low-literate users well behind. OPENED https://cutrell.org/papers/Cuendet-CHI2013-VideoKheti-Final.pdf
- Avaaj Otalo (phone voice forum, Gujarat): farmers already learn by ear; 7-month pilot, 51 farmers. OPENED PDF (collablab.northwestern.edu copy). Randomised trial: advice changed practices (input choices); J-PAL page OPENED https://www.povertyactionlab.org/evaluation/mobile-phone-based-agricultural-extension-india . Yield/profit effect not confirmed here.
- Digital Green: locally made video with a human mediator, 7x adoption vs classic extension in an early controlled comparison. UNVERIFIED (search). Lesson: a familiar local voice and a person matter.
- No Bangladesh smartphone study of non-reading farmers found.

## Recommended setup (simplest)
Order of playback: recorded clip -> phone Bangla voice -> server voice (cached) -> picture + "call a person".

### Pick 1. Recorded Bangla lines shipped with the app
- What: about 80-150 fixed lines (screen guides, the three OK/wait lights, warning frames, errors, crop and disease names from the hand-written reference, next step) plus number words 0-99, hundred, thousand, lakh, taka.
- Best voice: one Bangladeshi person records them (free, natural, can use plain rural wording). Second: generate once with Gemini TTS bn-BD (free daily limit) or Piper on a PC, then a native speaker checks every clip.
- Size (estimate): 24-32 kbps MP3 = 3-4 KB per second; 250 clips of 1-6 s = about 1.5-2.5 MB. Do not precache all; fetch on first use and cache, or only a 300 KB core set.
- Cost: 0. Any phone that plays audio. Works offline once cached.
- Screens: Home (lights, warning strip, price strip), Crop doctor, error toasts.
- Limits: stitched numbers sound choppy; stale clip if screen wording changes (key clips by the exact text, so a changed line falls through to the other voices). Never stitch a sentence whose meaning changes with a missing clip.
- Effort M. Scores value 5, works 5, effort 3, clutter 5.

### Pick 2. One server read-aloud for changing text
- What: /api/speak -> Google Cloud TTS, returns MP3, cached on the phone by hash of text. Used only when the phone has no Bangla voice (or for the diagnosis result).
- Why Google: no new third party, billing probably already there, paid-tier privacy rather than the free AI Studio path, no 10-a-day cap.
- Free: 1M characters Chirp 3 HD (bn-IN) or 4M Standard/WaveNet a month. A 600-character diagnosis: about 1,600 reads (Chirp) or 6,600 (Standard) a month, more with cache. About 12-14 Bangla characters per second, so roughly 180 KB per long read (estimate).
- Must do: sign-in check, per-user and monthly character cap in the server below the free line, Cloud quota cap. Without caps it bills.
- Honest limit: Indian Bangla accent. Owner and 3-5 farmers should compare bn-IN voices with the phone voice before building. If rejected: Azure bn-BD (0.5M, card, new party).
- Netlify free: 300 credits, bandwidth 20 credits per GB, shared with the whole site. OPENED https://www.netlify.com/pricing/
- Effort M. Scores 5, 4, 3, 5.

### Pick 3. Make failure audible, and Listen impossible to miss (speech.ts, ListenButton.tsx)
- Add an onstart watchdog (about 1.5 s); silent or no voice -> pick 1 / pick 2 automatically. Remove the written "install a voice" message as the only answer.
- On the diagnosis result: one large speaker button first; read short (problem, what to do today, who to ask), not the whole report. Replay and stop. Do not autoplay without a tap.
- Keep picture + voice together and a call-a-person button.
- Effort S. Scores 4, 5, 5, 5.

## Rejected
- Piper / any neural TTS in the phone browser: 77 MB model plus runtime on slow data and cheap phones.
- Meta MMS-TTS, XTTS, F5-TTS: non-commercial licences.
- Indic Parler, IndicF5: need a GPU; no free one.
- Hugging Face Space host: compute Spaces now need a paid plan.
- Gemini API free TTS for live reading: 10 a day per model for all farmers; data may be used.
- Azure as first choice: new account, card, new third party (keep as the bn-BD fallback).
- ElevenLabs, Sarvam and similar: paid beyond small trials, new third parties (terms not read).
- New speech-recognition model: dialect error is very high and nothing beats the current path for free.
- Translate-site TTS link (unofficial endpoint): not a permitted API.
- "Install the Bangla voice" guide as the fix: a non-reader cannot follow it.

## Could not confirm
Share of cheap phones with a Bangla voice; how any voice sounds; default engine on Samsung / Symphony / Walton / Tecno phones; read.bangla.gov.bd terms or API; whether Google's billing account is live; Azure free-tier duration; Cloud TTS output storage/caching terms (not read); browser recognition accuracy for rural speakers.
