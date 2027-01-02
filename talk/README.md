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

The deploy workflow (`.github/workflows/deploy-ovh-talk.yml`) builds with `--base=/talk/` and uploads the output to `/home/filenyb/www/talk` over SFTP, on every push to main that touches `talk/`, `deploy/ovh-talk/` or the workflow itself; manual dispatch is also available. Deploy failures open an issue with the log tails.

## Relay (optional, soft-fail)

Real-time delivery between devices goes through an optional WebSocket relay that only routes sealed AES-GCM envelopes: the server never sees plaintext and membership lives in RAM. Without it Talk still works locally. The production build connects to `wss://www.opendpe.net/filenymous-signal/talk`; override at build time with `VITE_TALK_RELAY_URL`. In dev, set `VITE_TALK_RELAY_URL` or keep a local `/api/talk` proxy (probed only in dev).
