/** CLI sender → CLI receiver through a local p2p-signal relay (no external network). */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { firstJson, runCli, startRelay } from "./helpers.mjs";

let relay;
const dir = mkdtempSync(join(tmpdir(), "fncli-e2e-"));
const sha = (b) => createHash("sha256").update(b).digest("hex");
before(async () => (relay = await startRelay()));
after(() => relay?.stop());

const common = () => ["--signal", relay.url, "--app-url", "http://localhost:5173/"];

test("upload → receive, 2 downloads, webhook events", { timeout: 90_000 }, async () => {
  const hooks = [];
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => { hooks.push(JSON.parse(body)); res.end("ok"); });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const hook = `http://127.0.0.1:${srv.address().port}/hook`;
  const data = randomBytes(1_500_000 + 7);
  writeFileSync(join(dir, "app.zip"), data);
  const created = firstJson((o) => o.event === "share.created");
  const up = runCli(["upload", join(dir, "app.zip"), "--ttl", "60s", "--max-downloads", "2", "--json", "--webhook", hook, "--webhook-no-link", ...common()], { onLine: created.onLine });
  const { link, code } = await created.promise;
  assert.match(link, /^http:\/\/localhost:5173\/#p2p:\d{3}-\d{3}-[A-Z]{3}\/[A-Za-z0-9_-]{16,}$/);

  const r1 = await runCli(["receive", link, "-o", join(dir, "r1"), ...common()]).done;
  assert.equal(r1.code, 0, r1.stderr);
  assert.equal(sha(readFileSync(join(dir, "r1/app.zip"))), sha(data));
  // Second recipient with the typed code only (secret unwrapped over the channel).
  const r2 = await runCli(["receive", code, "-o", join(dir, "r2"), ...common()]).done;
  assert.equal(r2.code, 0, r2.stderr);
  assert.equal(sha(readFileSync(join(dir, "r2/app.zip"))), sha(data));

  const u = await up.done;
  assert.equal(u.code, 0, u.stderr);
  srv.close();
  assert.deepEqual(hooks.map((h) => h.event), ["share.created", "download.completed", "download.completed"]);
  for (const h of hooks) {
    assert.equal(h.link, undefined);
    assert.equal(h.code, undefined);
    assert.equal(h.file, "app.zip");
    assert.equal(h.size, data.length);
  }
});

test("password-protected share: wrong password fails, right one works", { timeout: 90_000 }, async () => {
  writeFileSync(join(dir, "secret.txt"), "top secret\n");
  const created = firstJson((o) => o.event === "share.created");
  const up = runCli(["upload", join(dir, "secret.txt"), "--ttl", "60s", "--json", ...common()], { env: { FILENYMOUS_PASSWORD: "correct horse" }, onLine: created.onLine });
  const { link, protected: prot } = await created.promise;
  assert.equal(prot, true);
  const bad = await runCli(["receive", link, "-o", join(dir, "p0"), "--password", "nope", ...common()]).done;
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /wrong password/);
  const good = await runCli(["receive", link, "-o", join(dir, "p1"), ...common()], { env: { FILENYMOUS_PASSWORD: "correct horse" } }).done;
  assert.equal(good.code, 0, good.stderr);
  assert.equal(readFileSync(join(dir, "p1/secret.txt"), "utf8"), "top secret\n");
  assert.equal((await up.done).code, 0);
});

test("TTL expiry with zero downloads exits 2, or 0 with --allow-empty", { timeout: 30_000 }, async () => {
  writeFileSync(join(dir, "x.bin"), "x");
  const a = await runCli(["upload", join(dir, "x.bin"), "--ttl", "2s", "--json", ...common()]).done;
  assert.equal(a.code, 2);
  assert.match(a.stdout, /"event":"share.expired"/);
  const b = await runCli(["upload", join(dir, "x.bin"), "--ttl", "2s", "--allow-empty", "-q", ...common()]).done;
  assert.equal(b.code, 0);
});

test("--expires: bound into the link; edited expiry fails; expired link refused", { timeout: 60_000 }, async () => {
  writeFileSync(join(dir, "exp.txt"), "expiring\n");
  const at = new Date(Date.now() + 8000).toISOString();
  const created = firstJson((o) => o.event === "share.created");
  const up = runCli(["upload", join(dir, "exp.txt"), "--expires", at, "--max-downloads", "3", "--json", ...common()], { onLine: created.onLine });
  const { link, expiresAt } = await created.promise;
  assert.match(link, /\/e[0-9a-z]+$/);
  assert.equal(new Date(expiresAt).getTime(), Math.floor(new Date(at).getTime() / 1000) * 1000);
  // Tampered expiry in the link → refused (integrity), file not written.
  const tampered = link.replace(/\/e([0-9a-z]+)$/, (_, e) => `/e${(parseInt(e, 36) + 3600).toString(36)}`);
  const bad = await runCli(["receive", tampered, "-o", join(dir, "e0"), ...common()]).done;
  assert.equal(bad.code, 1);
  const good = await runCli(["receive", link, "-o", join(dir, "e1"), ...common()]).done;
  assert.equal(good.code, 0, good.stderr);
  assert.equal(readFileSync(join(dir, "e1/exp.txt"), "utf8"), "expiring\n");
  const u = await up.done; // ends at expiry
  assert.equal(u.code, 0);
  assert.match(u.stdout, /"share.expired"/);
  const late = await runCli(["receive", link, "-o", join(dir, "e2"), ...common()]).done;
  assert.equal(late.code, 1);
  assert.match(late.stderr, /expired/);
});

test("phase 1: signed webhooks (all events), receipts on both sides, hash + receipt verify", { timeout: 90_000 }, async () => {
  const hooks = [];
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => { hooks.push({ body, headers: req.headers }); res.end("ok"); });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const hook = `http://127.0.0.1:${srv.address().port}/hook`;
  const data = randomBytes(300_000 + 3);
  const file = join(dir, "phase1.bin");
  writeFileSync(file, data);
  const receipts = join(dir, "receipts");
  const created = firstJson((o) => o.event === "share.created");
  const up = runCli(["upload", file, "--ttl", "60s", "--json", "--webhook", hook, "--webhook-events", "all", "--receipts", receipts, ...common()], {
    env: { FILENYMOUS_WEBHOOK_SECRET: "whsec_test" },
    onLine: created.onLine,
  });
  const { link } = await created.promise;
  const rFile = join(dir, "r-receipt.json");
  const r = await runCli(["receive", link, "-o", join(dir, "p1"), "--receipt", rFile, "--json", ...common()]).done;
  assert.equal(r.code, 0, r.stderr);
  assert.equal(sha(readFileSync(join(dir, "p1/phase1.bin"))), sha(data));
  assert.ok(r.stdout.split("\n").some((l) => l.includes('"event":"receipt"')));
  const u = await up.done;
  assert.equal(u.code, 0, u.stderr);
  srv.close();

  // Deliveries are concurrent: order by seq (the receipt may verify just after the ack).
  hooks.sort((a, b) => JSON.parse(a.body).seq - JSON.parse(b.body).seq);
  const events = hooks.map((h) => JSON.parse(h.body).event).filter((e) => e !== "download.failed");
  assert.deepEqual(events.slice(0, 2), ["share.created", "download.started"]);
  assert.deepEqual(events.slice(2).sort(), ["download.completed", "receipt.verified"]);
  for (const h of hooks) {
    const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(h.headers["x-filenymous-signature"]);
    assert.ok(m, "signature header");
    assert.equal(m[2], createHmac("sha256", "whsec_test").update(`${m[1]}.${h.body}`).digest("hex"));
    assert.equal(h.headers["x-filenymous-event"], JSON.parse(h.body).event);
    assert.match(h.headers["x-filenymous-delivery"], /^[0-9a-f-]{36}$/);
  }
  const seqs = hooks.map((h) => JSON.parse(h.body).seq);
  assert.equal(new Set(seqs).size, seqs.length);

  // Receipt: the receiver's file and the sender's copy are the same signed object.
  const receipt = JSON.parse(readFileSync(rFile, "utf8"));
  assert.equal(receipt.type, "filenymous-receipt");
  assert.equal(JSON.stringify(receipt).includes("phase1.bin"), false);
  const saved = readdirSync(receipts);
  assert.equal(saved.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(receipts, saved[0]), "utf8")), receipt);

  // `hash` matches the receipt; `receipt verify` accepts it with the link and the file, rejects tampering.
  const h = await runCli(["hash", file]).done;
  assert.equal(h.code, 0, h.stderr);
  assert.equal(h.stdout.split(" ")[0], receipt.files[0].hash);
  const ok = await runCli(["receipt", "verify", rFile, "--link", link, "--file", file]).done;
  assert.equal(ok.code, 0, ok.stderr);
  const bad = join(dir, "bad-receipt.json");
  writeFileSync(bad, JSON.stringify({ ...receipt, resumed: 3 }));
  const ko = await runCli(["receipt", "verify", bad, "--link", link]).done;
  assert.equal(ko.code, 1);
  assert.match(ko.stderr, /bad-signature/);
  const other = await runCli(["receipt", "verify", rFile, "--link", link, "--file", join(dir, "app.zip")]).done;
  assert.equal(other.code, 1);
  assert.match(other.stderr, /file-mismatch/);
});

test("--async: upload exits right away, receive later from the relay, status shows the receipt, revoke deletes", { timeout: 90_000 }, async () => {
  const { spawn } = await import("node:child_process");
  const { resolve: res, dirname: dn } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { existsSync } = await import("node:fs");
  const store = mkdtempSync(join(tmpdir(), "fncli-async-store-"));
  const port = 23000 + Math.floor(Math.random() * 3000);
  const proc = spawn(process.execPath, [res(dn(fileURLToPath(import.meta.url)), "../../p2p-signal/server.js")], { env: { ...process.env, PORT: String(port), STUN_URLS: "", REDIS_URL: "", ASYNC_RELAY_ENABLED: "1", ASYNC_STORAGE_DIR: store }, stdio: "pipe" });
  await new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error("relay did not start")), 10_000);
    proc.stdout.on("data", (d) => String(d).includes("listening") && (clearTimeout(t), ok()));
  });
  try {
    const sig = ["--signal", `ws://127.0.0.1:${port}`, "--app-url", "http://localhost:5173/"];
    const data = randomBytes(700_000 + 3);
    writeFileSync(join(dir, "async.bin"), data);
    const up = await runCli(["upload", "--async", join(dir, "async.bin"), "--ttl", "1h", "--max-downloads", "2", "--json", ...sig], { env: { FILENYMOUS_PASSWORD: "pw async" } }).done;
    assert.equal(up.code, 0, up.stderr);
    const created = JSON.parse(up.stdout.trim().split("\n").find((l) => l.includes("share.created")));
    assert.equal(created.mode, "async");
    assert.equal(created.protected, true);
    assert.match(created.link, /^http:\/\/localhost:5173\/#async:[A-Za-z0-9_-]{22}\/[A-Za-z0-9_-]{22}$/);
    assert.match(created.manageLink, /#async-manage:/);
    assert.ok(existsSync(join(store, created.id)), "ciphertext on the relay disk");
    // The uploader has exited; a recipient downloads later.
    const bad = await runCli(["receive", created.link, "-o", join(dir, "ra0"), "--password", "nope", ...sig]).done;
    assert.equal(bad.code, 1);
    assert.match(bad.stderr, /wrong password \(4 attempts left\)/);
    const r = await runCli(["receive", created.link, "-o", join(dir, "ra1"), "--receipt", join(dir, "ra1.json"), ...sig], { env: { FILENYMOUS_PASSWORD: "pw async" } }).done;
    assert.equal(r.code, 0, r.stderr);
    assert.equal(sha(readFileSync(join(dir, "ra1/async.bin"))), sha(data));
    const receipt = JSON.parse(readFileSync(join(dir, "ra1.json"), "utf8"));
    assert.equal(receipt.passwordProtected, true);
    assert.ok(!JSON.stringify(receipt).includes("async.bin"));
    const st = await runCli(["async", "status", created.manageLink, "--json", ...sig]).done;
    assert.equal(st.code, 0, st.stderr);
    const status = JSON.parse(st.stdout.trim());
    assert.equal(status.downloads, 1);
    assert.equal(status.remaining, 1);
    assert.equal(status.receipts.length, 1);
    assert.equal(status.receipts[0].verified, true);
    const rv = await runCli(["async", "revoke", created.manageLink, ...sig]).done;
    assert.equal(rv.code, 0, rv.stderr);
    assert.equal(existsSync(join(store, created.id)), false);
    const late = await runCli(["receive", created.link, "-o", join(dir, "ra2"), ...sig]).done;
    assert.equal(late.code, 1);
    assert.match(late.stderr, /no longer exists/);
  } finally {
    proc.kill();
  }
});

test("--async against a relay with the flag off: clear error, exit 1", { timeout: 30_000 }, async () => {
  writeFileSync(join(dir, "off.bin"), "x");
  const r = await runCli(["upload", "--async", join(dir, "off.bin"), ...common()]).done;
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not enabled on this server/);
});
