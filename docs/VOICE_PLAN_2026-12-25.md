# Voice for farmers who cannot read: check and plan (25 December 2026)

Checked on the live app, signed out, Bangla, Simple view, 375px, with every word hidden. Phones were pretended (no real phone, nothing listened to). Not checked: signed-in screens, a photo result, real farmers.

## What was found
1. **Nothing to listen to when these open:** assistant, crop doctor, profit, expert, profile, and weather before an area is chosen. Government help, farm record, Home prices and Market prices have a Listen button.
2. **The assistant does not speak its answer.** A farmer asks by voice and gets writing; they must know to tap Listen under it.
3. **A phone with no Bangla voice** shows a written message telling the farmer to open the phone's settings.
4. **A phone that lists no voices** can stay silent while the button shows "Stop" (still so after 11 seconds). Nothing tells the farmer it failed.
5. **Prices are sent to the voice as symbols** (`৳৮০–৯০`), not as words. How each phone says this is unknown.
6. **Messages that pop up** (about 160 error messages in the code) are written only.

## Plan
**Step 1. Make the voice we have work.** No new service, no AI, no cost. **Built 25 December 2026** (branch `voice-for-non-readers`), tried only on pretend phones: no real phone, no signed-in chat, nobody has listened to it yet. A phone counts as silent when no sound has begun after 5 seconds.
- A question asked by voice is answered by voice, with a big Stop button. Typed questions stay quiet.
- One Listen button at the top of each screen in point 1: what this screen does and what to tap.
- Prices, dates and units turned into words before they are spoken, in one place (`utils/speech.ts`).
- If no sound starts, the button goes back and shows a "no sound" picture with the 16123 call button.
- When the farmer is using voice, microphone and answer errors are spoken too.

**Step 2. Recorded lines** for phones with no Bangla voice: about 40 fixed lines (screen guides, warnings, errors) read by a Bangladeshi person, saved on the phone after first use. Needs someone to record. Cannot cover answers or prices that change.

**Step 3. Talk with the assistant** as in a phone call: the Live feature already in the app, without the camera. Its voice comes from Google, so the phone needs no Bangla voice. Uses internet data and Google's free allowance; try it with one phone before building.

Order: 1, then a real phone test, then choose 2 or 3 by what the phones do.

Left out: Google Cloud voice (needs a billing card), Gemini read-aloud (10 a day per model for all farmers), voice files inside the app (77 MB). See `free-tools-2026-12-25/notes/09-bangla-voice.md`.
