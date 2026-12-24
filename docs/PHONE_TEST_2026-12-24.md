# First test on a real phone, 24 December 2026

The owner tried the live app on an Android phone. What was found, why, and what changed.

| Found | Why | Change |
|---|---|---|
| The assistant gave no answer, by voice or text | Google now refuses a request with a time limit under 10 seconds; ours was 4 to 5 | `geminiDeadlineMs` for all Gemini calls on the server. The assistant may take 18 s, the phone waits 28 s |
| The daily summary was "made from the rules" every day | Probably the same limit (6 s) | Same fix |
| No upazila to pick in Dhaka city | The list held upazilas only, and no upazila covers five cities | Dhaka North, Dhaka South, Chattogram, Khulna and Rajshahi added from the UN list; the area window opens on the saved district |
| Photos only from the gallery | Newer Android phones do not offer the camera for a plain photo input | "ছবি তুলুন" and "গ্যালারি থেকে নিন" as two buttons on every screen that takes a photo |
| Live video buttons under the bottom menu | The page content had its own layer below the menu | Layer removed; this also frees the other full-screen windows. Video buttons are 48 px or more, with names |
| Screens never opened do not open without internet | On purpose, to save data: only the farm record is fetched ahead | None |

Not tested yet: a real answer from the assistant and the camera button on a real phone. Both need this version to be live.
