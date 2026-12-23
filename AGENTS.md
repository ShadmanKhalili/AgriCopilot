# Rules for anyone, person or AI tool, who changes this project

Farmers act on what this app says. Follow these rules even when a task seems small.

## Before you start
1. Get the latest `main` from GitHub first (`git pull`). Old copies have overwritten newer work before.
2. Work on a new branch. **Never push to `main` directly.** Open a pull request and let the checks finish.
3. The owner decides when a pull request is merged.
4. `main` is locked on GitHub. If your tool can only push to `main`, stop and tell the owner. Do not work around the lock.

## Before you open a pull request
Run all of these. The same checks run on GitHub, and a failed one means nothing can be released.

| Command | What it checks |
|---|---|
| `npm ci` | `package.json` and `package-lock.json` agree. After adding a package, commit both files. |
| `npm run lint` | The types are right. |
| `npm test` | All tests pass. |
| `npm run build` | The app builds. Keep the main script (`index-*.js`) under 445 kB. |

## Never
- **Never invent data.** No sample prices, random numbers or "typical" readings shown as real. When a source is down, show the last real value with its date, or say it is not available.
- **Never label an estimate as measured, live, official or verified.**
- **Never let the AI give pesticide doses, mixing rates or brand names.** Name the active ingredient and point to the packet label and the agriculture officer.
- **Never put keys, passwords or farmers' details in the code.** This repository is public.
- Never weaken the database rules, sign-in checks or spending limits to make something work.

## Screens
- Bangla first, in plain words, with Bangla numerals. English is the second language.
- Text at least 14px, buttons at least 48px, and it must work at 375px wide and in dark mode.
- Farmers see the Simple view. Technical detail belongs in the Full view.

## Where things are
- `src/`: the app. `netlify/functions/`: the server. Shared server code is in `netlify/functions/_shared/`.
- `server.ts` is for local testing only and runs the same Netlify functions. Do not add separate route code there.
- `firestore.rules`: who may read and write the database. Changes go live only after `firebase deploy --only firestore`.
- `.env.example`: every setting the code reads. Keep optional ones commented out (`# NAME=`). Real values go in Netlify, never in this file.
- `docs/`: setup guides, feature specs and the last audit.
