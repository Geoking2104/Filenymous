# Deploying Filenymous Talk

Talk is a separate app. It is served at `https://filenymous.eu/talk/`.

## Source

Place the Talk app at `talk/` in this repo (TanStack Start / Vite). The deploy workflow expects `talk/package.json` and a `build` script that accepts `--base=/talk/`.

## Deploy

1. Push the Talk source to `talk/` on `main`.
2. Run the **Deploy Talk → OVH** workflow (`.github/workflows/deploy-ovh-talk.yml`).
3. It builds with `--base=/talk/` and uploads the static output to `/home/filenyb/www/talk` over SFTP.

The workflow is manual (`workflow_dispatch`). It uses the same `OVH_SFTP_PASS` secret as the UI deploy.

## Link from the app

The home card opens `#talk`, which shows `TalkPanel`. The button links to `/talk/`.

## Notes

- Talk is local-first. The static build does not need a server for the core experience.
- The WebSocket relay is optional and fails soft in production if not configured.
- Do not deploy Talk inside `/app/`. It has its own base path.
