// Optional async relay (FR-01): the sender uploads already-encrypted chunks,
// closes the tab, and the recipient downloads them later. OFF unless
// ASYNC_RELAY_ENABLED=1.
//
// Zero-knowledge: chunks are AES-256-GCM frames sealed in the sender's browser
// with a key that lives only in the link fragment; the manifest (file names,
// sizes, hashes) and receipts are sealed blobs too. The relay stores opaque
// bytes and a small metadata record, nothing else.
//
// Storage (prod Redis has 256 MB and no persistence):
// - ciphertext on DISK: <ASYNC_STORAGE_DIR>/<id>/{<index>.bin, manifest.bin};
// - metadata in Redis `async:meta:<id>` (JSON, TTL = share expiry + grace);
// - a sweeper deletes expired / exhausted / abandoned shares, and at startup
//   any directory whose metadata is missing (Redis lost it = expired: fail safe).
// Delete means delete: revoke, expiry, max downloads, 5 wrong passwords and an
// unfinished upload all remove the files and the record.
//
// Privacy: no IP, User-Agent or Referer is stored or logged. Rate limits use
// HMAC(ip, in-memory key rotated every 10 min), like reports.js. Log lines
// carry an error class only. nginx must disable access_log for /api/async/
// (see nginx-async-location.conf).
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const env = (k, d) => (process.env[k] === undefined || process.env[k] === "" ? d : Number(process.env[k]));
export function asyncConfig() {
  return {
    enabled: /^(1|true|yes)$/i.test(process.env.ASYNC_RELAY_ENABLED || ""),
    dir: process.env.ASYNC_STORAGE_DIR || "/var/lib/filenymous-async",
    maxShareBytes: env("ASYNC_MAX_SHARE_BYTES", 2 * 1024 ** 3),
    maxTotalBytes: env("ASYNC_MAX_TOTAL_BYTES", 10 * 1024 ** 3),
    maxTtlS: env("ASYNC_MAX_TTL_S", 7 * 24 * 3600),
    defaultTtlS: env("ASYNC_DEFAULT_TTL_S", 24 * 3600),
    minTtlS: env("ASYNC_MIN_TTL_S", 60),
    uploadWindowS: env("ASYNC_UPLOAD_WINDOW_S", 3600),
    dlTokenTtlS: env("ASYNC_DL_TOKEN_TTL_S", 6 * 3600),
    maxManifestBytes: env("ASYNC_MAX_MANIFEST_BYTES", 512 * 1024),
    maxReceiptBytes: env("ASYNC_MAX_RECEIPT_BYTES", 8 * 1024),
    maxReceipts: env("ASYNC_MAX_RECEIPTS", 20),
    maxOpenTokens: env("ASYNC_MAX_OPEN_DOWNLOADS", 20),
    maxDownloadsCap: env("ASYNC_MAX_DOWNLOADS", 100),
    maxPwAttempts: env("ASYNC_MAX_PW_ATTEMPTS", 5),
    createPerHour: env("ASYNC_CREATE_PER_HOUR", 20),
    putPerMin: env("ASYNC_CHUNK_PUT_PER_MIN", 6000),
    getPerMin: env("ASYNC_CHUNK_GET_PER_MIN", 12000),
    readPerMin: env("ASYNC_READ_PER_MIN", 120),
    authPerMin: env("ASYNC_AUTH_PER_MIN", 20),
    sweepMs: env("ASYNC_SWEEP_MS", 60_000),
    rateKeyRotateMs: env("ASYNC_RATE_KEY_ROTATE_MS", 10 * 60 * 1000),
  };
}

/** Plaintext chunk size of the P2P protocol; a stored frame adds header (8) + GCM tag (16). */
export const CHUNK_PLAIN = 64 * 1024;
export const FRAME_MAX = CHUNK_PLAIN + 8 + 16;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const HEX64 = /^[a-f0-9]{64}$/;
const sha256hex = s => createHash("sha256").update(s).digest("hex");
const tokenHash = t => sha256hex(Buffer.from(t, "base64url"));
function sameHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** In-memory KV (dev / tests). */
export class AsyncMemoryKV {
  constructor() { this.m = new Map(); }
  live(k) {
    const e = this.m.get(k);
    if (!e) return null;
    if (e.exp <= Date.now()) return this.m.delete(k), null;
    return e;
  }
  async get(k) { return this.live(k)?.v ?? null; }
  async set(k, v, ttlS) { this.m.set(k, { v, exp: Date.now() + Math.max(1, ttlS) * 1000 }); }
  async setNX(k, v, ttlS) { if (this.live(k)) return false; await this.set(k, v, ttlS); return true; }
  async del(k) { this.m.delete(k); }
  async keys(prefix) { return [...this.m.keys()].filter(k => k.startsWith(prefix) && this.live(k)); }
  /** Test helper: drop everything (simulates a Redis restart without persistence). */
  flush() { this.m.clear(); }
  dump() { return JSON.stringify([...this.m]); }
}

/** Redis KV with short timeouts: a Redis outage must answer 503 quickly, never hang. */
export class AsyncRedisKV {
  constructor(url, timeoutMs = 3000) { this.url = url; this.c = null; this.connecting = null; this.timeoutMs = timeoutMs; }
  timed(p) {
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error("redis-timeout")), this.timeoutMs); })]).finally(() => clearTimeout(t));
  }
  async conn() {
    if (this.c) return this.c;
    if (!this.connecting) {
      this.connecting = (async () => {
        const { createClient } = await import("redis");
        const c = createClient({ url: this.url, disableOfflineQueue: true, socket: { connectTimeout: this.timeoutMs, reconnectStrategy: n => Math.min(n * 200, 5000) } });
        c.on("error", () => console.error("async: redis error"));
        await this.timed(c.connect()).catch(e => { c.disconnect().catch(() => {}); throw e; });
        this.c = c;
        return c;
      })().finally(() => { this.connecting = null; });
    }
    return this.connecting;
  }
  async get(k) { return this.timed((await this.conn()).get(k)); }
  async set(k, v, ttlS) { await this.timed((await this.conn()).set(k, v, { EX: Math.max(1, Math.ceil(ttlS)) })); }
  async setNX(k, v, ttlS) { return (await this.timed((await this.conn()).set(k, v, { EX: Math.max(1, Math.ceil(ttlS)), NX: true }))) === "OK"; }
  async del(k) { await this.timed((await this.conn()).del(k)); }
  async keys(prefix) {
    const c = await this.conn();
    return this.timed((async () => {
      const out = [];
      for await (const k of c.scanIterator({ MATCH: `${prefix}*`, COUNT: 200 })) out.push(...(Array.isArray(k) ? k : [k]));
      return out;
    })());
  }
}

function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on("data", c => {
      size += c.length;
      if (size <= max) parts.push(c);
    });
    req.on("end", () => (size > max ? reject(Object.assign(new Error("too-large"), { status: 413 })) : resolve(Buffer.concat(parts))));
    req.on("error", reject);
  });
}

async function readJson(req, max) {
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw Object.assign(new Error("json-required"), { status: 415 });
  const raw = await readRaw(req, max);
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw Object.assign(new Error("invalid-json"), { status: 400 });
  }
}

const bearer = req => {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || "");
  return m ? m[1] : null;
};

/**
 * @param {{ clientIp: (req) => string, securityHeaders?: object, kv?: object, config?: object }} opts
 */
export function createAsync({ clientIp, securityHeaders = {}, kv, config = asyncConfig() }) {
  const cfg = config;
  const store = kv ?? (process.env.REDIS_URL ? new AsyncRedisKV(process.env.REDIS_URL) : new AsyncMemoryKV());
  const metaKey = id => `async:meta:${id}`;
  const shareDir = id => join(cfg.dir, id);
  /** Reserved bytes per live share (chunkCount × FRAME_MAX), for the total quota. */
  const reserved = new Map();
  const reservedTotal = () => [...reserved.values()].reduce((a, b) => a + b, 0);
  let storageOk = false;
  let ready = null;

  // Privacy-preserving rate limiting (same pattern as reports.js).
  let rateKey = randomBytes(32);
  const timers = [];
  const buckets = new Map();
  function hit(key, max, windowMs) {
    const t = Date.now();
    let b = buckets.get(key);
    if (!b || t > b.resetAt) b = { resetAt: t + windowMs, count: 0 };
    b.count++;
    buckets.set(key, b);
    return b.count > max;
  }
  const limited = (req, kind, max, windowMs = 60_000) =>
    hit(`${kind}:${createHmac("sha256", rateKey).update(String(clientIp(req))).digest("base64url").slice(0, 16)}`, max, windowMs);

  // One in-process lock per share for read-modify-write of the metadata
  // (single relay instance; the async:lock key of the spec is not needed).
  const locks = new Map();
  async function withLock(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    let release;
    const next = new Promise(r => (release = r));
    locks.set(id, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(id) === next || locks.size > 10_000) locks.delete(id);
    }
  }

  // Password challenges: in memory, 2 minutes.
  const nonces = new Map();

  async function getMeta(id) {
    const raw = await store.get(metaKey(id));
    if (!raw) return null;
    const m = JSON.parse(raw);
    if (m.expiresAt <= Date.now()) return null;
    if (m.state === "uploading" && m.createdAt + cfg.uploadWindowS * 1000 <= Date.now()) return null;
    return m;
  }
  async function putMeta(m) {
    const ttl = (m.expiresAt - Date.now()) / 1000 + 60;
    await store.set(metaKey(m.id), JSON.stringify(m), ttl);
  }

  /** Delete everything for a share (files + record). Idempotent. */
  async function wipe(id) {
    reserved.delete(id);
    nonces.delete(id);
    await store.del(metaKey(id)).catch(() => console.error("async: wipe meta failed"));
    await rm(shareDir(id), { recursive: true, force: true }).catch(() => console.error("async: wipe dir failed"));
  }

  const liveTokens = m => m.tokens.filter(t => t.exp > Date.now());
  function exhausted(m) {
    return m.maxDownloads > 0 && m.remaining === 0 && !liveTokens(m).some(t => !t.done);
  }

  /** Sweep + reconciliation: missing / expired / exhausted / abandoned → delete. */
  async function sweep() {
    if (!storageOk) return { removed: 0 };
    let removed = 0;
    let entries = [];
    try {
      entries = await readdir(cfg.dir, { withFileTypes: true });
    } catch {
      return { removed };
    }
    const onDisk = new Set();
    for (const e of entries) {
      if (!e.isDirectory() || !ID_RE.test(e.name)) continue;
      onDisk.add(e.name);
      let m;
      try {
        m = await getMeta(e.name);
      } catch {
        continue; // Redis unreachable: retry next sweep, never delete blindly on an error.
      }
      if (!m || exhausted(m)) {
        await withLock(e.name, () => wipe(e.name));
        removed++;
      } else {
        reserved.set(e.name, m.chunkCount * FRAME_MAX);
      }
    }
    // Records whose files vanished: unusable, drop them.
    try {
      for (const k of await store.keys("async:meta:")) {
        const id = k.slice("async:meta:".length);
        if (ID_RE.test(id) && !onDisk.has(id)) {
          await withLock(id, () => wipe(id));
          removed++;
        }
      }
    } catch {
      /* Redis down: next time */
    }
    for (const id of reserved.keys()) if (!onDisk.has(id)) reserved.delete(id);
    const t = Date.now();
    for (const [k, b] of buckets) if (b.resetAt < t) buckets.delete(k);
    for (const [id, n] of nonces) for (const [v, exp] of n) if (exp < t) n.delete(v), n.size || nonces.delete(id);
    return { removed };
  }

  async function init() {
    if (!cfg.enabled) return;
    try {
      await mkdir(cfg.dir, { recursive: true, mode: 0o700 });
      const probe = join(cfg.dir, `.probe-${process.pid}`);
      await writeFile(probe, "ok");
      await rm(probe, { force: true });
      storageOk = true;
    } catch {
      console.error("async: storage directory not writable, async relay disabled");
      return;
    }
    await sweep().catch(() => console.error("async: startup reconciliation failed"));
    const t1 = setInterval(() => void sweep().catch(() => console.error("async: sweep failed")), cfg.sweepMs);
    const t2 = setInterval(() => { rateKey = randomBytes(32); }, cfg.rateKeyRotateMs);
    t1.unref?.();
    t2.unref?.();
    timers.push(t1, t2);
  }
  ready = init();

  function close() {
    for (const t of timers) clearInterval(t);
  }

  function validCreate(b) {
    if (!b || typeof b !== "object" || Array.isArray(b)) return null;
    if (!Object.keys(b).every(k => ["v", "chunkCount", "ttl", "maxDownloads", "pw"].includes(k))) return null;
    if (b.v !== 1) return null;
    const maxChunks = Math.ceil(cfg.maxShareBytes / CHUNK_PLAIN) + 1000;
    if (!Number.isSafeInteger(b.chunkCount) || b.chunkCount < 1 || b.chunkCount > maxChunks) return null;
    const ttl = b.ttl === undefined ? cfg.defaultTtlS : b.ttl;
    if (!Number.isSafeInteger(ttl) || ttl < cfg.minTtlS || ttl > cfg.maxTtlS) return null;
    const maxDownloads = b.maxDownloads === undefined ? 1 : b.maxDownloads;
    if (!Number.isSafeInteger(maxDownloads) || maxDownloads < 0 || maxDownloads > cfg.maxDownloadsCap) return null;
    let pw = null;
    if (b.pw !== undefined && b.pw !== null) {
      const p = b.pw;
      if (!p || typeof p !== "object" || !Object.keys(p).every(k => ["salt", "iter", "verifier"].includes(k))) return null;
      if (typeof p.salt !== "string" || !B64URL.test(p.salt) || p.salt.length < 16 || p.salt.length > 64) return null;
      if (!Number.isSafeInteger(p.iter) || p.iter < 100_000 || p.iter > 5_000_000) return null;
      if (typeof p.verifier !== "string" || !B64URL.test(p.verifier) || p.verifier.length !== 43) return null;
      pw = { salt: p.salt, iter: p.iter, verifier: p.verifier };
    }
    return { chunkCount: b.chunkCount, ttl, maxDownloads, pw };
  }

  const publicMeta = m => ({
    state: m.state,
    chunkCount: m.chunkCount,
    expiresAt: m.expiresAt,
    maxDownloads: m.maxDownloads,
    remaining: m.maxDownloads > 0 ? m.remaining : null,
    pw: m.pw ? { salt: m.pw.salt, iter: m.pw.iter } : null,
  });

  /** Returns true when the request was handled. */
  async function handle(req, res, path, baseHeaders) {
    if (!path.startsWith("/api/async")) return false;
    const headers = { ...baseHeaders, ...securityHeaders, "content-type": "application/json", "cache-control": "no-store" };
    if (headers["access-control-allow-origin"]) {
      headers["access-control-allow-methods"] = "GET, POST, PUT, DELETE, OPTIONS";
      headers["access-control-allow-headers"] = "content-type, authorization";
      headers["access-control-max-age"] = "600";
    }
    const reply = (status, body) => {
      res.writeHead(status, headers);
      res.end(body === undefined ? "" : JSON.stringify(body));
      return true;
    };
    const bytes = (buf) => {
      res.writeHead(200, { ...headers, "content-type": "application/octet-stream", "content-length": String(buf.length) });
      res.end(buf);
      return true;
    };
    if (req.method === "OPTIONS") return reply(204);
    if (!cfg.enabled) return reply(404, { error: "async-disabled" });
    await ready;
    if (!storageOk) return reply(503, { error: "async-unavailable" });

    try {
      if (path === "/api/async/shares" && req.method === "POST") {
        if (limited(req, "create", cfg.createPerHour, 3_600_000)) return reply(429, { error: "rate-limited" });
        const b = validCreate(await readJson(req, 4096));
        if (!b) return reply(400, { error: "invalid" });
        const need = b.chunkCount * FRAME_MAX;
        if (need > cfg.maxShareBytes + 1000 * FRAME_MAX) return reply(413, { error: "too-large" });
        if (reservedTotal() + need > cfg.maxTotalBytes) return reply(507, { error: "storage-full" });
        const id = randomBytes(16).toString("base64url");
        const ownerToken = randomBytes(32).toString("base64url");
        const now = Date.now();
        const m = {
          v: 1, id, state: "uploading", chunkCount: b.chunkCount, createdAt: now,
          expiresAt: now + b.ttl * 1000, maxDownloads: b.maxDownloads, remaining: b.maxDownloads,
          owner: tokenHash(ownerToken), pw: b.pw, attempts: 0, tokens: [], downloads: 0, receipts: [],
        };
        reserved.set(id, need);
        try {
          await mkdir(shareDir(id), { mode: 0o700 });
          await putMeta(m);
        } catch (e) {
          await wipe(id);
          throw e;
        }
        return reply(201, { id, ownerToken, expiresAt: m.expiresAt, uploadDeadline: now + cfg.uploadWindowS * 1000 });
      }

      const mm = path.match(/^\/api\/async\/shares\/([^/]+)(?:\/(chunks|manifest|complete|challenge|open|done|owner)(?:\/(\d{1,9}))?)?$/);
      if (!mm) return reply(404, { error: "not-found" });
      const [, id, action, idxStr] = mm;
      if (!ID_RE.test(id)) return reply(404, { error: "gone" });
      const idx = idxStr === undefined ? null : Number(idxStr);

      // --- sender (owner token) ---------------------------------------------------
      if (action === "chunks" && req.method === "PUT") {
        if (limited(req, "put", cfg.putPerMin)) return reply(429, { error: "rate-limited" });
        const tok = bearer(req);
        const m = await getMeta(id);
        if (!m) return reply(404, { error: "gone" });
        if (!tok || !sameHex(tokenHash(tok), m.owner)) return reply(403, { error: "denied" });
        if (m.state !== "uploading") return reply(409, { error: "not-uploading" });
        if (idx === null || idx >= m.chunkCount) return reply(400, { error: "bad-index" });
        const body = await readRaw(req, FRAME_MAX);
        if (body.length < 8 + 16) return reply(400, { error: "bad-frame" });
        const file = join(shareDir(id), `${idx}.bin`);
        const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
        await writeFile(tmp, body);
        await rename(tmp, file);
        return reply(201, { index: idx, stored: true, sha256: sha256hex(body) });
      }
      if (action === "complete" && req.method === "POST") {
        const tok = bearer(req);
        const body = await readJson(req, Math.ceil(cfg.maxManifestBytes * 4 / 3) + 1024);
        return await withLock(id, async () => {
          const m = await getMeta(id);
          if (!m) return reply(404, { error: "gone" });
          if (!tok || !sameHex(tokenHash(tok), m.owner)) return reply(403, { error: "denied" });
          if (m.state !== "uploading") return reply(409, { error: "not-uploading" });
          const man = body?.manifest;
          if (typeof man !== "string" || !B64URL.test(man) || !man.length) return reply(400, { error: "invalid" });
          const manBuf = Buffer.from(man, "base64url");
          if (manBuf.length > cfg.maxManifestBytes || manBuf.length < 12 + 16) return reply(413, { error: "too-large" });
          const names = new Set(await readdir(shareDir(id)));
          for (let i = 0; i < m.chunkCount; i++) if (!names.has(`${i}.bin`)) return reply(409, { error: "missing-chunks", missing: i });
          await writeFile(join(shareDir(id), "manifest.bin"), manBuf);
          m.state = "ready";
          await putMeta(m);
          return reply(200, { ready: true, expiresAt: m.expiresAt });
        });
      }
      if (action === "owner" && req.method === "GET") {
        if (limited(req, "read", cfg.readPerMin)) return reply(429, { error: "rate-limited" });
        const tok = bearer(req);
        const m = await getMeta(id);
        if (!m) return reply(404, { error: "gone" });
        if (!tok || !sameHex(tokenHash(tok), m.owner)) return reply(403, { error: "denied" });
        let uploaded = m.chunkCount;
        if (m.state === "uploading") uploaded = (await readdir(shareDir(id))).filter(n => /^\d+\.bin$/.test(n)).length;
        return reply(200, { ...publicMeta(m), uploaded, downloads: m.downloads, receipts: m.receipts });
      }
      if (action === undefined && req.method === "DELETE") {
        const tok = bearer(req);
        return await withLock(id, async () => {
          const m = await getMeta(id);
          if (!m) return reply(404, { error: "gone" });
          if (!tok || !sameHex(tokenHash(tok), m.owner)) return reply(403, { error: "denied" });
          await wipe(id);
          return reply(200, { deleted: true });
        });
      }

      // --- recipient --------------------------------------------------------------
      if (action === undefined && req.method === "GET") {
        if (limited(req, "read", cfg.readPerMin)) return reply(429, { error: "rate-limited" });
        const m = await getMeta(id);
        if (!m || m.state !== "ready" || (m.maxDownloads > 0 && m.remaining === 0)) return reply(404, { error: "gone" });
        return reply(200, publicMeta(m));
      }
      if (action === "challenge" && req.method === "POST") {
        if (limited(req, "auth", cfg.authPerMin)) return reply(429, { error: "rate-limited" });
        const m = await getMeta(id);
        if (!m || m.state !== "ready") return reply(404, { error: "gone" });
        if (!m.pw) return reply(400, { error: "no-password" });
        const nonce = randomBytes(16).toString("base64url");
        const n = nonces.get(id) || new Map();
        if (n.size > 50) n.clear();
        n.set(nonce, Date.now() + 120_000);
        nonces.set(id, n);
        return reply(200, { nonce });
      }
      if (action === "open" && req.method === "POST") {
        if (limited(req, "auth", cfg.authPerMin)) return reply(429, { error: "rate-limited" });
        const body = await readJson(req, 2048);
        return await withLock(id, async () => {
          const m = await getMeta(id);
          if (!m || m.state !== "ready") return reply(404, { error: "gone" });
          if (m.maxDownloads > 0 && m.remaining === 0) return reply(404, { error: "gone" });
          if (m.pw) {
            const { nonce, proof } = body || {};
            const n = nonces.get(id);
            const exp = typeof nonce === "string" ? n?.get(nonce) : undefined;
            if (!exp || exp < Date.now()) return reply(400, { error: "challenge-expired" });
            n.delete(nonce);
            const expected = createHmac("sha256", Buffer.from(m.pw.verifier, "base64url"))
              .update(`filenymous-p2p-auth-v3:${id}:${nonce}`)
              .digest("base64url");
            const ok = typeof proof === "string" && proof.length === expected.length && timingSafeEqual(Buffer.from(proof), Buffer.from(expected));
            if (!ok) {
              m.attempts += 1;
              if (m.attempts >= cfg.maxPwAttempts) {
                await wipe(id);
                return reply(403, { error: "locked", remaining: 0 });
              }
              await putMeta(m);
              return reply(403, { error: "denied", remaining: cfg.maxPwAttempts - m.attempts });
            }
          }
          m.tokens = liveTokens(m).filter(t => !t.done);
          if (m.tokens.length >= cfg.maxOpenTokens) return reply(429, { error: "busy" });
          const token = randomBytes(32).toString("base64url");
          const exp = Math.min(m.expiresAt, Date.now() + cfg.dlTokenTtlS * 1000);
          m.tokens.push({ h: tokenHash(token), exp, done: false });
          if (m.maxDownloads > 0) m.remaining -= 1;
          await putMeta(m);
          return reply(200, { token, tokenExpiresAt: exp, remaining: m.maxDownloads > 0 ? m.remaining : null, chunkCount: m.chunkCount });
        });
      }
      if ((action === "manifest" || action === "chunks") && req.method === "GET") {
        if (limited(req, "get", cfg.getPerMin)) return reply(429, { error: "rate-limited" });
        const tok = bearer(req);
        const m = await getMeta(id);
        if (!m || m.state !== "ready") return reply(404, { error: "gone" });
        const h = tok && tokenHash(tok);
        if (!h || !liveTokens(m).some(t => sameHex(t.h, h))) return reply(403, { error: "denied" });
        if (action === "manifest") return bytes(await readFile(join(shareDir(id), "manifest.bin")));
        if (idx === null || idx >= m.chunkCount) return reply(400, { error: "bad-index" });
        return bytes(await readFile(join(shareDir(id), `${idx}.bin`)));
      }
      if (action === "done" && req.method === "POST") {
        const tok = bearer(req);
        const body = await readJson(req, Math.ceil(cfg.maxReceiptBytes * 4 / 3) + 512);
        return await withLock(id, async () => {
          const m = await getMeta(id);
          if (!m) return reply(404, { error: "gone" });
          const h = tok && tokenHash(tok);
          const t = h && liveTokens(m).find(x => sameHex(x.h, h));
          if (!t) return reply(403, { error: "denied" });
          if (!t.done) {
            t.done = true;
            m.downloads += 1;
            const r = body?.receipt;
            if (typeof r === "string" && B64URL.test(r) && Buffer.from(r, "base64url").length <= cfg.maxReceiptBytes && m.receipts.length < cfg.maxReceipts) m.receipts.push(r);
          }
          if (exhausted(m)) {
            await wipe(id);
            return reply(200, { deleted: true });
          }
          await putMeta(m);
          return reply(200, { deleted: false, remaining: m.maxDownloads > 0 ? m.remaining : null });
        });
      }
      return reply(405, { error: "method-not-allowed" });
    } catch (e) {
      if (e?.status) return reply(e.status, { error: e.message });
      console.error("async: request failed:", e?.code || e?.name || "error");
      return reply(503, { error: "async-unavailable" });
    }
  }

  return { handle, sweep, close, ready: () => ready, enabled: () => cfg.enabled && storageOk, usage: () => ({ shares: reserved.size, reservedBytes: reservedTotal() }), store, cfg };
}
