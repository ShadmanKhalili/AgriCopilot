# AgriCopilot

A Bangla-first farming helper for farmers in Bangladesh. It runs in the phone's browser and can be installed like an app.

Live site: https://agri-copilot.netlify.app

## What it does
- Answers farming questions by text, voice, photo or live video.
- Checks a crop photo for likely disease.
- Shows today's weather advice for spraying, watering and fertiliser.
- Shows the government's daily market prices (Department of Agricultural Marketing).
- Keeps a season plan, task list and farm record.
- Warns farmers when several nearby farms report the same problem.

It gives advice, not official prescriptions. It does not give pesticide doses.

## Run it on your computer
You need Node.js 22.12 or newer.

1. `npm ci`
2. Copy `.env.example` to `.env` and fill in the keys you have. The app also starts without them, with those features off.
3. `npm run dev`, then open http://localhost:3000

## Turn features on
The live site needs keys that only the owner can add in Netlify.

| To turn on | Add | Guide |
|---|---|---|
| AI answers | `GEMINI_API_KEY` | `.env.example` |
| Area warnings, local prices, farm score, AI spending cap | `FIREBASE_SERVICE_ACCOUNT` | [docs/PHASE6_SETUP.md](docs/PHASE6_SETUP.md) |
| Phone alerts | The four VAPID settings (and the key above) | [docs/PHASE6_SETUP.md](docs/PHASE6_SETUP.md) |
| Real satellite readings | `SENTINEL_HUB_CLIENT_ID` and `SENTINEL_HUB_CLIENT_SECRET` | `.env.example` |
| Blocking requests from outside the app | App Check | [docs/APP_CHECK_SETUP.md](docs/APP_CHECK_SETUP.md) |

To see what is on, open `/api/config-status` on the live site. It shows yes or no for some of these and never shows a key.

## Data sources
- Upazila positions: [Bangladesh - Subnational Administrative Boundaries](https://data.humdata.org/dataset/cod-ab-bgd), OCHA with the Bangladesh Bureau of Statistics, [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). Changed: only the upazila towns are used, matched to the app's own place names. Six upazilas are not in it and still use their district's position.

## Change it
Read [AGENTS.md](AGENTS.md) first. In short: work on a branch, open a pull request, and never show made-up data.
