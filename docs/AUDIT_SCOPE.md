# External security audit — scope (draft for auditors)

Status: **draft, no audit commissioned yet** (spec FR-07.1, Phase 0).
Repository: <https://github.com/Geoking2104/Filenymous> · License: MIT ·
Live: <https://filenymous.eu/app/>. Audit a tagged commit; the tag is fixed
when the audit is booked.

## 1. Goal

Independent review of the cryptography, protocols and server-side handling
that back Filenymous' promises: no account, no file storage by default,
end-to-end encryption, key only in the link fragment. Output: a report we can
publish (redacted if needed) with findings, severity and fix verification
(FR-07.2, FR-07.6).

## 2. In scope (priority order)

| # | Area | Code | What to look at |
| --- | --- | --- | --- |
| 1 | Direct transfer / streaming | `ui/src/p2p/protocol.ts`, `session.ts`, `stream.ts`, `sink.ts` | HKDF-SHA256 file key from the 128-bit link secret; AES-256-GCM per 64 KiB chunk, IV = fileIndex ‖ chunkIndex, header as AAD; password gate (PBKDF2-SHA256 310 000 it., HMAC challenge-response, mix into the key, lock after 5 attempts); expiry bound into the key; code-only flow (secret wrapped with PBKDF2(code, 120 000)); manifest parsing and peer-supplied file names. |
| 2 | Integrity, resume, receipts (Phase 1) | `ui/src/protocol/integrity.ts`, `receipt.ts`, `resume.ts`, `webhook.ts`, `canonical.ts`; `session.ts` (features, `start.from`, `retry`, `receipt`); spec in `docs/PROTOCOL-PHASE1.md` | Whole-file hash chain, resume position validation and same-share check, re-auth on resume, retry/resync dropping stale frames, fail-closed behaviour, receipt HMAC key derivation and canonical form, webhook HMAC. Confirm no new primitive is introduced. |
| 3 | One-time secret | `ui/src/vault/crypto.ts`, `api.ts`, `p2p-signal/vault.js` | 64 KiB limit, atomic read-and-delete (Lua), token hashing, non-consuming `meta` (preview safety), TTL bounds, rate limiting. |
| 4 | Whistleblowing channel | `ui/src/report/*`, `p2p-signal/reports.js` | ECDH P-256 + HKDF + AES-256-GCM sealing, follow-up key, EXIF/GPS/PDF metadata stripping, retention (90 d / 365 d), HMAC-rotated rate limiting, no-log nginx block. |
| 5 | Sharewall | `ui/src/wall/*`, `p2p-signal/server.js` (`/wall`) | Star topology, per-direction keys, password proof, destroy semantics, AI-agent opt-in and banner, item limits. |
| 6 | Dropzone | `ui/src/p2p/dropzone/*` | Per-contributor keys, owner secret, expiry. |
| 7 | Coffre-fort (vault) | `ui/src/safe/*`, `docs/VAULT.md` | Argon2id KEK, DEK wrapping, recovery phrase, passkey PRF, AAD binding, item sharing (role, expiry, revoke), vector-clock conflicts. Future: device pairing (Phase 4). |
| 8 | Relay and deployment | `p2p-signal/*.js`, `p2p-signal/nginx-opendpe-location.conf`, `docs/DEPLOYMENT.md` | Input validation, room isolation, TURN credential minting (`use-auth-secret`, 1 h), CORS, rate limits, Redis usage, which endpoints are logged. |
| 9 | Web delivery | `ui/index.html`, `deploy/ovh-root/.htaccess`, `ui/public/sw.js` | Umami guard (never sends fragment or query, off on sensitive pages), CSP on secret pages, service worker (push only, no fetch cache). |
| 10 | Async relay (Phase 2) | `p2p-signal/async.js`, `p2p-signal/nginx-async-location.conf`, `ui/src/async/core.ts`, `ui/src/async/AsyncPanels.tsx`, `cli/src/asyncRelay.ts`; spec in `docs/PROTOCOL-ASYNC.md` (flag `ASYNC_RELAY_ENABLED`, off by default) | Manifest and receipt sealing (random-IV AES-GCM under the file key), chunk header checks, password verifier (offline brute force by the operator is a documented limit), download-slot accounting and tokens, path handling of ids, deletion on revoke / expiry / exhaustion / lockout, orphan reconciliation after Redis loss, quotas and rate limits, no IP/UA logging. Must be audited before it goes to 100 %. |

Also in scope: the `filenymous` CLI (`cli/`, bundles `ui/src/p2p`) and the
extension (`extension/`, same protocol), for interoperability and key handling.

## 3. Out of scope

Holochain desktop app (`dnas/`, `src-tauri/`), legacy magic-link flow,
messenger M1 (local only), Document editor (local only), volumetric DoS,
OVH / OVHcloud infrastructure, third-party STUN.

## 4. Known limits to confirm, not rediscover

- Peers see each other's IP (WebRTC); Tor Browser has no WebRTC.
- Code-only receivers: the relay knows the code, so a malicious relay can
  unwrap the secret (full link / QR are not affected).
- P2P manifest (file names, sizes, message) is protected by DTLS only; DTLS
  fingerprints transit the relay.
- Served JavaScript is not signed (trust on each visit).
- Receipts are HMACs keyed from the link: any link holder (sender included)
  can produce one; they are integrity attestations, not third-party proof.
- Redis runs without persistence today (secrets/reports lost on restart).

## 5. Deliverables expected

1. Report with findings, CVSS-like severity, reproduction steps, fixes.
2. Re-test of critical / high fixes.
3. A public summary we can link from the security and transparency pages.

## 6. Practical

- Test environment: run `p2p-signal` locally (`node p2p-signal/server.js`,
  in-memory store without `REDIS_URL`) and `npm run dev` in `ui/`.
- Contacts and disclosure: see [SECURITY.md](../SECURITY.md).
- Estimated effort: 8–12 auditor-days for areas 1–5 and 8; +3–5 days for the
  async relay once built.
