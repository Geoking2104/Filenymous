# Filenymous Talk

Source of the circle messenger. Standalone Vite app (React + TanStack Router), served at `https://filenymous.eu/talk/`.

## Files

- `src/lib/talk/` — model, i18n, relay, retention, archive, access guards
- `src/components/talk/` — shell, inbox, circle desk
- `src/routes/` — cercle, profil, rejoindre, nouveau
- `public/sw.js` — service worker (empty “Talk” notifications)

## Development

`npm install` then `npm run dev`.

## Tests

`npm test` runs the vitest suite (jsdom environment), covering the circle access guards (`guards.ts`, `guarded.ts`) and their interaction with the model. CI runs the suite and the standalone build on every change under `talk/` (`.github/workflows/talk-ci.yml`).

## Build

`npm run build -- --base=/talk/` produces the static site in `talk/dist`.

The deploy workflow (`.github/workflows/deploy-ovh-talk.yml`, manual) builds with `--base=/talk/` and uploads the output to `/home/filenyb/www/talk` over SFTP. Until `talk/package-lock.json` is committed, the install step falls back from `npm ci` to `npm install`.
