# Contributing

Thank you for considering a contribution.

## Setup

- Node.js 22.6 or later (24 is fine)
- `npm ci` (or `npm install`)
- `npm test`, `npm run typecheck`, and `npm run build` must pass

## Guidelines

- Do not commit `dist/`, `node_modules/`, `.env`, or secrets.
- Do not hardcode production hostnames or signing keys. Use `BREAKOUT_PLAN_URL` at build time for a fallback plan API.
- Keep changes small. Add or update tests in `tests/lib.test.ts` when you change plan parsing, matching, tokens, or GraphQL payloads.
- The plugin must keep working if the server rejects a newer `breakoutRoomCreate` shape (`src/lib/payload.ts` fallbacks).
- UI text lives in `src/i18n/locales.ts`. Do not write user-facing strings in components. When you add or change a key, update every language: the type check fails on a missing key, and the tests fail when a placeholder like `{count}` differs from the Turkish text.
- To add a language, add an object to `src/i18n/locales.ts` and register its BBB locale code (for example `es`) in `LOCALES`.

## Pull requests

Open a PR against `main` with a short description of what changed and why. Do not include recordings, tokens, or screenshots that show live meeting data.
