// Async relay (FR-01) tests: node --test (in-process, in-memory KV, temp dirs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, mkdir, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAsync, asyncConfig, AsyncMemoryKV, FRAME_MAX } from "./async.js";
import { SECURITY_HEADERS } from "./vault.js";

const IP = "203.0.113.77";
const UA = "UA-SECRET-123";
const logs = [];
for (const k of ["log", "error", "warn", "info"]) {
  const orig = console[k];
  console[k] = (...a) => { logs.push(a.join(" ")); orig(...a); };
}

const servers = [];
test.after(() => { for (const s of servers) { s.srv.closeAllConnections?.(); s.srv.close(); s.api.close(); } });

async function relay(over = {}) {
  const dir = over.dir ?? await mkdtemp(join(tmpdir(), "fn-async-"));
  const kv = over.kv ?? new AsyncMemoryKV();
  const config = { ...asyncConfig(), enabled: true, dir, sweepMs: 3_600_000, ...over, kv: undefined };
  delete config.kv;
  const api = createAsync({ kv, config, securityHeaders: SECURITY_HEADERS, clientIp: req => req.headers["x-forwarded-for"] || req.socket.remoteAddress });
  await api.ready();
  const srv = createServer((req, res) => {
    api.handle(req, res, req.url.split("?")[0], {}).then(h => { if (!h) { res.writeHead(404); res.end(); } });
  });
  await new Promise(ok => srv.listen(0, "127.0.0.1", ok));
  servers.push({ srv, api });
  const base = `http://127.0.0.1:${srv.address().port}/api/async`;
  const H = (extra = {}, ip = IP) => ({ "x-forwarded-for": ip, "user-agent": UA, referer: "https://example.org/secret-page", ...extra });
  const c = {
    api, kv, dir, base,
    post: (p, body, extra, ip) => fetch(base + p, { method: "POST", headers: H({ "content-type": "application/json", ...extra }, ip), body: JSON.stringify(body ?? {}) }),
    get: (p, extra, ip) => fetch(base + p, { headers: H(extra, ip) }),
    put: (p, buf, extra) => fetch(base + p, { method: "PUT", headers: H({ "content-type": "application/octet-stream", ...extra }), body: buf }),
    del: (p, extra) => fetch(base + p, { method: "DELETE", headers: H(extra) }),
  };
  c.create = async (body = {}, ip) => {
    const r = await c.post("/shares", { v: 1, chunkCount: 3, ttl: 3600, maxDownloads: 1, ...body }, undefined, ip);
    return { r, j: await r.json() };
  };
  c.upload = async (body = {}) => {
    const { r, j } = await c.create(body);
    assert.equal(r.status, 201, JSON.stringify(j));
    const auth = { authorization: `Bearer ${j.ownerToken}` };
    const n = body.chunkCount ?? 3;
    const chunks = Array.from({ length: n }, (_, i) => randomBytes(i === n - 1 ? 100 : FRAME_MAX));
    for (let i = 0; i < n; i++) assert.equal((await c.put(`/shares/${j.id}/chunks/${i}`, chunks[i], auth)).status, 201);
    const man = randomBytes(200).toString("base64url");
    const done = await c.post(`/shares/${j.id}/complete`, { manifest: man }, auth);
    assert.equal(done.status, 200);
    return { ...j, auth, chunks, man };
  };
  c.open = async (id, body) => {
    const r = await c.post(`/shares/${id}/open`, body ?? {});
    return { r, j: await r.json() };
  };
  return c;
}

const bearer = t => ({ authorization: `Bearer ${t}` });

test("flag off: every async route answers 404 async-disabled and nothing is created on disk", async () => {
  const dir = join(tmpdir(), `fn-async-off-${randomBytes(4).toString("hex")}`);
  const c = await relay({ enabled: false, dir });
  for (const [m, p] of [["POST", "/shares"], ["GET", "/shares/AAAAAAAAAAAAAAAAAAAAAA"], ["PUT", "/shares/AAAAAAAAAAAAAAAAAAAAAA/chunks/0"]]) {
    const r = await fetch(c.base + p, { method: m, headers: { "content-type": "application/json" }, body: m === "GET" ? undefined : "{}" });
    assert.equal(r.status, 404);
    assert.equal((await r.json()).error, "async-disabled");
  }
  assert.equal(existsSync(dir), false);
  assert.equal(c.api.enabled(), false);
});

test("upload, close the tab, download later with byte-identical chunks, then delete after the last download", async () => {
  const c = await relay();
  const s = await c.upload();
  // The sender is gone; only the link remains.
  const meta = await c.get(`/shares/${s.id}`);
  assert.equal(meta.status, 200);
  const m = await meta.json();
  assert.equal(m.state, "ready");
  assert.equal(m.remaining, 1);
  assert.equal(m.pw, null);
  assert.equal(meta.headers.get("cache-control"), "no-store");
  const { r, j } = await c.open(s.id);
  assert.equal(r.status, 200);
  assert.equal(j.remaining, 0);
  const auth = bearer(j.token);
  const man = await c.get(`/shares/${s.id}/manifest`, auth);
  assert.equal(Buffer.from(await man.arrayBuffer()).toString("base64url"), s.man);
  for (let i = 0; i < s.chunks.length; i++) {
    const g = await c.get(`/shares/${s.id}/chunks/${i}`, auth);
    assert.equal(g.status, 200);
    assert.deepEqual(Buffer.from(await g.arrayBuffer()), s.chunks[i]);
  }
  // Resume: the same token can refetch a chunk until done.
  assert.equal((await c.get(`/shares/${s.id}/chunks/0`, auth)).status, 200);
  assert.equal((await c.get(`/shares/${s.id}/chunks/0`, bearer(randomBytes(32).toString("base64url")))).status, 403);
  // A second recipient cannot open a 1-download share.
  assert.equal((await c.open(s.id)).r.status, 404);
  const receipt = randomBytes(300).toString("base64url");
  const d = await c.post(`/shares/${s.id}/done`, { receipt }, auth);
  assert.deepEqual(await d.json(), { deleted: true });
  assert.equal(existsSync(join(c.dir, s.id)), false, "files deleted");
  assert.equal(await c.kv.get(`async:meta:${s.id}`), null, "record deleted");
  assert.equal((await c.get(`/shares/${s.id}`)).status, 404);
});

test("max downloads: 2 recipients then gone; owner sees counts and sealed receipts; unlimited keeps the share", async () => {
  const c = await relay();
  const s = await c.upload({ maxDownloads: 2 });
  for (let k = 0; k < 2; k++) {
    const { r, j } = await c.open(s.id);
    assert.equal(r.status, 200);
    assert.equal(j.remaining, 1 - k);
    if (k === 0) {
      const d = await c.post(`/shares/${s.id}/done`, { receipt: "cmVjZWlwdA" }, bearer(j.token));
      assert.equal((await d.json()).deleted, false);
      const o = await (await c.get(`/shares/${s.id}/owner`, s.auth)).json();
      assert.equal(o.downloads, 1);
      assert.deepEqual(o.receipts, ["cmVjZWlwdA"]);
      assert.equal(o.remaining, 1);
    } else {
      assert.equal((await c.open(s.id)).r.status, 404, "third recipient refused");
      assert.equal((await c.post(`/shares/${s.id}/done`, {}, bearer(j.token))).status, 200);
    }
  }
  assert.equal(existsSync(join(c.dir, s.id)), false);
  const u = await c.upload({ maxDownloads: 0 });
  for (let k = 0; k < 3; k++) {
    const { j } = await c.open(u.id);
    assert.equal(j.remaining, null);
    assert.equal((await (await c.post(`/shares/${u.id}/done`, {}, bearer(j.token))).json()).deleted, false);
  }
  assert.equal(existsSync(join(c.dir, u.id)), true);
});

test("revoke deletes files and record immediately; only the owner token can revoke", async () => {
  const c = await relay();
  const s = await c.upload({ maxDownloads: 0 });
  assert.equal((await c.del(`/shares/${s.id}`, bearer(randomBytes(32).toString("base64url")))).status, 403);
  const r = await c.del(`/shares/${s.id}`, s.auth);
  assert.deepEqual(await r.json(), { deleted: true });
  assert.equal(existsSync(join(c.dir, s.id)), false);
  assert.equal(await c.kv.get(`async:meta:${s.id}`), null);
  assert.equal((await c.open(s.id)).r.status, 404);
  assert.equal((await c.get(`/shares/${s.id}/owner`, s.auth)).status, 404);
});

test("expiry: the share disappears at its deadline and the sweeper removes the files", async () => {
  const c = await relay({ minTtlS: 1 });
  const s = await c.upload({ ttl: 1 });
  assert.equal((await c.get(`/shares/${s.id}`)).status, 200);
  await new Promise(r => setTimeout(r, 1200));
  assert.equal((await c.get(`/shares/${s.id}`)).status, 404);
  assert.equal((await c.open(s.id)).r.status, 404);
  const { removed } = await c.api.sweep();
  assert.ok(removed >= 1);
  assert.equal(existsSync(join(c.dir, s.id)), false);
});

test("an upload that never completes is removed after the upload window", async () => {
  const c = await relay({ uploadWindowS: 1 });
  const { j } = await c.create();
  await c.put(`/shares/${j.id}/chunks/0`, randomBytes(100), bearer(j.ownerToken));
  await new Promise(r => setTimeout(r, 1100));
  assert.equal((await c.post(`/shares/${j.id}/complete`, { manifest: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }, bearer(j.ownerToken))).status, 404);
  await c.api.sweep();
  assert.equal(existsSync(join(c.dir, j.id)), false);
});

test("upload validation: owner token, index bounds, frame size, complete needs every chunk", async () => {
  const c = await relay();
  const { j } = await c.create({ chunkCount: 2 });
  const auth = bearer(j.ownerToken);
  assert.equal((await c.put(`/shares/${j.id}/chunks/0`, randomBytes(100), bearer(randomBytes(32).toString("base64url")))).status, 403);
  assert.equal((await c.put(`/shares/${j.id}/chunks/2`, randomBytes(100), auth)).status, 400);
  assert.equal((await c.put(`/shares/${j.id}/chunks/0`, randomBytes(FRAME_MAX + 1), auth)).status, 413);
  assert.equal((await c.put(`/shares/${j.id}/chunks/0`, randomBytes(10), auth)).status, 400);
  assert.equal((await c.put(`/shares/${j.id}/chunks/0`, randomBytes(100), auth)).status, 201);
  // Retrying a chunk overwrites it.
  assert.equal((await c.put(`/shares/${j.id}/chunks/0`, randomBytes(100), auth)).status, 201);
  const miss = await c.post(`/shares/${j.id}/complete`, { manifest: randomBytes(64).toString("base64url") }, auth);
  assert.equal(miss.status, 409);
  assert.equal((await c.get(`/shares/${j.id}`)).status, 404, "not downloadable before complete");
  for (const bad of [{}, { v: 2, chunkCount: 1 }, { v: 1, chunkCount: 0 }, { v: 1, chunkCount: 1, ttl: 99999999 }, { v: 1, chunkCount: 1, maxDownloads: -1 }, { v: 1, chunkCount: 1, extra: 1 }, { v: 1, chunkCount: 1, pw: { salt: "x", iter: 1, verifier: "y" } }]) {
    assert.equal((await c.post("/shares", bad)).status, 400, JSON.stringify(bad));
  }
});

test("quota: per-share cap and total storage cap", async () => {
  const c = await relay({ maxShareBytes: 1024 * 1024, maxTotalBytes: 40 * FRAME_MAX });
  assert.equal((await c.create({ chunkCount: 5000 })).r.status, 400, "over the per-share chunk cap");
  const a = await c.create({ chunkCount: 30 });
  assert.equal(a.r.status, 201);
  const b = await c.create({ chunkCount: 20 });
  assert.equal(b.r.status, 507);
  assert.equal(b.j.error, "storage-full");
  await c.del(`/shares/${a.j.id}`, bearer(a.j.ownerToken));
  assert.equal((await c.create({ chunkCount: 20 })).r.status, 201, "space released by delete");
});

test("rate limit: share creation per client", async () => {
  const c = await relay({ createPerHour: 3 });
  for (let i = 0; i < 3; i++) assert.equal((await c.create({}, "198.51.100.9")).r.status, 201);
  assert.equal((await c.create({}, "198.51.100.9")).r.status, 429);
  assert.equal((await c.create({}, "198.51.100.10")).r.status, 201, "other clients unaffected");
});

test("password: server checks the proof, 5 wrong attempts delete the share", async () => {
  const c = await relay();
  const verifier = randomBytes(32);
  const pw = { salt: randomBytes(16).toString("base64url"), iter: 310_000, verifier: verifier.toString("base64url") };
  const s = await c.upload({ pw, maxDownloads: 0 });
  const m = await (await c.get(`/shares/${s.id}`)).json();
  assert.deepEqual(m.pw, { salt: pw.salt, iter: pw.iter }, "verifier never exposed");
  assert.equal((await c.open(s.id)).r.status, 400, "challenge required");
  const proof = (key, nonce) => createHmac("sha256", key).update(`filenymous-p2p-auth-v3:${s.id}:${nonce}`).digest("base64url");
  const nonce = async () => (await (await c.post(`/shares/${s.id}/challenge`)).json()).nonce;
  const n1 = await nonce();
  const ok = await c.open(s.id, { nonce: n1, proof: proof(verifier, n1) });
  assert.equal(ok.r.status, 200);
  assert.equal((await c.open(s.id, { nonce: n1, proof: proof(verifier, n1) })).r.status, 400, "nonce single use");
  for (let k = 1; k <= 5; k++) {
    const n = await nonce();
    const bad = await c.open(s.id, { nonce: n, proof: proof(randomBytes(32), n) });
    assert.equal(bad.r.status, 403);
    assert.equal(bad.j.remaining, 5 - k);
  }
  assert.equal(existsSync(join(c.dir, s.id)), false, "locked out = deleted");
  assert.equal((await c.get(`/shares/${s.id}`)).status, 404);
});

test("orphans: startup reconciliation deletes files whose record is gone (Redis lost) and records without files", async () => {
  const kv = new AsyncMemoryKV();
  const dir = await mkdtemp(join(tmpdir(), "fn-async-orphan-"));
  const c = await relay({ kv, dir });
  const s = await c.upload({ maxDownloads: 0 });
  const t = await c.upload({ maxDownloads: 0 });
  const orphan = randomBytes(16).toString("base64url");
  await mkdir(join(dir, orphan));
  await writeFile(join(dir, orphan, "0.bin"), randomBytes(50));
  await writeFile(join(dir, "README-not-a-share"), "keep");
  // Redis restarted without persistence: s and t records gone. Re-create t's record but remove its dir.
  const tRec = await kv.get(`async:meta:${t.id}`);
  kv.flush();
  await kv.set(`async:meta:${t.id}`, tRec, 3600);
  const { rm } = await import("node:fs/promises");
  await rm(join(dir, t.id), { recursive: true });
  // New process: reconciliation runs at startup.
  const c2 = await relay({ kv, dir });
  assert.equal(existsSync(join(dir, s.id)), false);
  assert.equal(existsSync(join(dir, orphan)), false);
  assert.equal(await kv.get(`async:meta:${t.id}`), null);
  assert.equal(existsSync(join(dir, "README-not-a-share")), true, "unrelated files untouched");
  assert.deepEqual(c2.api.usage(), { shares: 0, reservedBytes: 0 });
});

test("storage failure: unwritable directory → async answers 503, nothing else breaks", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "fn-async-bad-")), "not-a-dir");
  await writeFile(file, "x");
  const c = await relay({ dir: join(file, "sub") });
  const r = await c.post("/shares", { v: 1, chunkCount: 1 });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, "async-unavailable");
  assert.equal(c.api.enabled(), false);
});

test("KV failure: Redis errors answer 503 without leaking details", async () => {
  const broken = { get: async () => { throw new Error("ECONNREFUSED 10.0.0.1"); }, set: async () => { throw new Error("x"); }, setNX: async () => false, del: async () => {}, keys: async () => { throw new Error("x"); } };
  const c = await relay({ kv: broken });
  const r = await c.post("/shares", { v: 1, chunkCount: 1 });
  assert.equal(r.status, 503);
  assert.doesNotMatch(await r.text(), /ECONN|10\.0\.0\.1/);
});

test("privacy: no IP, User-Agent or Referer in records, files or logs; security headers present", async () => {
  const c = await relay();
  const s = await c.upload({ maxDownloads: 3 });
  const { j } = await c.open(s.id);
  await c.post(`/shares/${s.id}/done`, {}, bearer(j.token));
  const dump = c.kv.dump();
  const disk = (await readdir(join(c.dir, s.id))).join(" ");
  for (const needle of [IP, UA, "example.org", "secret-page"]) {
    assert.ok(!dump.includes(needle), `kv contains ${needle}`);
    assert.ok(!disk.includes(needle));
    assert.ok(!logs.some(l => l.includes(needle)), `logs contain ${needle}`);
  }
  assert.ok(!dump.includes(s.ownerToken), "owner token stored hashed only");
  assert.ok(!dump.includes(j.token), "download token stored hashed only");
  const r = await c.get(`/shares/${s.id}`);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  const mode = (await stat(join(c.dir, s.id))).mode & 0o777;
  assert.equal(mode, 0o700);
});

test("server.js: async off by default (P2P health unaffected), on with ASYNC_RELAY_ENABLED=1", async () => {
  const run = async extra => {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const p = spawn(process.execPath, ["server.js"], { cwd: new URL(".", import.meta.url).pathname, env: { ...process.env, PORT: String(port), REDIS_URL: "", ...extra }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) {
      try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    return { p, base: `http://127.0.0.1:${port}` };
  };
  const off = await run({ ASYNC_RELAY_ENABLED: "" });
  try {
    const h = await (await fetch(`${off.base}/health`)).json();
    assert.equal(h.ok, true);
    assert.equal(h.async, false);
    assert.equal((await fetch(`${off.base}/filenymous-signal/api/async/shares`, { method: "POST" })).status, 404);
  } finally { off.p.kill(); }
  const dir = await mkdtemp(join(tmpdir(), "fn-async-srv-"));
  const on = await run({ ASYNC_RELAY_ENABLED: "1", ASYNC_STORAGE_DIR: dir });
  try {
    const r = await fetch(`${on.base}/filenymous-signal/api/async/shares`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ v: 1, chunkCount: 1 }) });
    assert.equal(r.status, 201);
    assert.equal((await (await fetch(`${on.base}/health`)).json()).async, true);
    const evil = await fetch(`${on.base}/api/async/shares`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    assert.ok([201, 400, 403].includes(evil.status));
  } finally { on.p.kill(); }
});

test("Redis unreachable: async answers 503 within seconds (no hang), files of the failed create removed", async () => {
  const { AsyncRedisKV } = await import("./async.js");
  const c = await relay({ kv: new AsyncRedisKV("redis://127.0.0.1:1", 500) });
  const t0 = Date.now();
  const r = await c.post("/shares", { v: 1, chunkCount: 1 });
  assert.equal(r.status, 503);
  assert.ok(Date.now() - t0 < 5000);
  assert.deepEqual(await readdir(c.dir), []);
});
