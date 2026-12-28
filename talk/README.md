# Filenymous Talk

Source of the circle messenger. The full app lives in the workspace (TanStack Start).

## Files

- `src/lib/talk/` — model, i18n, relay, retention, archive
- `src/components/talk/` — shell, inbox, circle desk
- `src/routes/` — cercle, profil, rejoindre, nouveau
- `public/sw.js` — service worker (empty “Talk” notifications)

## Build

The deploy workflow expects a static build at `talk/dist` or `talk/.output/public` with base `/talk/`.

To produce it from the workspace:

```bash
npm run build -- --base=/talk/
```

Then copy the output into `talk/dist` before running the deploy workflow.

## Status

This directory holds the source files. The build step is still manual until the workspace is configured for a standalone static export.
