# Direct Transfer — Phase 1 protocol additions (integrity, resume, receipt)

Backward compatible extension of the P2P protocol v2/v3/v4 (`ui/src/p2p/protocol.ts`).
No new cryptographic primitive: SHA-256, HKDF-SHA256 and HMAC-SHA256 from WebCrypto,
on top of the existing AES-256-GCM chunk sealing. No npm dependency (the CLI and the
extension bundle these files as-is).

## Capability advertisement

A Phase 1 sender adds `features: ["integrity-v1", "resume-v1", "receipt-v1"]` to its
manifest. A receiver uses a feature only if the sender listed it. Old receivers
ignore the field and the extra messages below are never sent to them (they are
only sent in reply to a receiver that used a feature). Checked against the published
CLI 0.6.0 in both directions.

## integrity-v1 — whole-file hash (`ui/src/protocol/integrity.ts`)

`sha256-chain-v1` over the plaintext, 64 KiB chunks:

```
h0 = 0^32 ; h(i+1) = SHA-256(h(i) ‖ SHA-256(chunk i)) ; final = SHA-256(h(n) ‖ u64be(bytes))
```

The sender sends it in `file-end.hash`. The receiver computes the same value while
writing and **fails closed** (`integrity-error`) on mismatch or a missing hash. Each
chunk was already authenticated by its GCM tag. The chain binds order, count and size
into one value that receipts reference and that `filenymous hash <file>` recomputes.

## resume-v1 (`ui/src/protocol/resume.ts`, `session.ts`)

- **Connection lost** (DataChannel closed, ICE failed, or 30 s without data) while
  receiving: the receiver keeps the sink and the hash state, enters `resuming`, and
  rejoins the signaling room. The sender re-offers on `peer-joined`. A password share
  is re-authenticated with the keys kept in memory (same salt required).
- On the new manifest the receiver checks it is **the same share**: same files
  (name, size, mime), same expiry, same secret. Otherwise it fails with
  `integrity-error`. It then sends `{"type":"start","from":{"file":f,"chunk":c}}`.
  The sender validates the position (`resumeOffset`), re-hashes the already-sent
  prefix from its local file, and streams from there.
- Window: 60 s, at most 5 reconnections per download. Same session only: a reloaded
  tab starts over, because the browser keeps no partial file.
- **Corrupted chunk**: GCM failure on the expected (file, chunk) → `{"type":"retry",file,chunk}`.
  Stale frames are dropped until the resent chunk arrives. After 3 failures on the
  same chunk the transfer stops (`chunk-failed`).

## receipt-v1 (`ui/src/protocol/receipt.ts`)

At `done`, after every file passed the integrity check, the receiver builds the
receipt and sends `{"type":"receipt","receipt":{…}}` **before** `ack`:

```
key       = HKDF-SHA256(ikm = link secret, salt = "filenymous-receipt-v1", info = code[|e<expires>])
signature = HMAC-SHA256(key, canonicalJson(receipt without signature))   (hex)
shareIdHash = SHA-256("filenymous-share-v1|" + code[|e<expires>] + "|" + secret)
```

Fields: `v, type, alg, integrity, shareIdHash, files[{size, hash}], totalSize,
startedAt, downloadedAt, downloaderEphemeralId (random), passwordProtected,
expires?, resumed, signature`. **No file name, IP or user agent.** The sender verifies
it against its link and its own hashes. Both sides can export JSON/PDF; the web sender
page and `filenymous receipt verify` check a receipt.

**Limit:** this is a symmetric MAC. Any link holder, the sender included, can forge
one. It proves consistency between the parties, not a third-party attestation.
Making it opposable needs an asymmetric signature by an identity (spec §11 decision).

## CLI webhooks (`ui/src/protocol/webhook.ts`, `cli/src/cli.ts`)

`X-Filenymous-Signature: t=<unix>,v1=hex(HMAC-SHA256(secret, "<t>.<raw body>"))`,
`X-Filenymous-Event`, `X-Filenymous-Delivery`. New opt-in events (`--webhook-events`):
`download.started`, `download.failed`, `receipt.verified`. The default set is unchanged.
