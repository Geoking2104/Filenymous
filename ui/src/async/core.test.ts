// @vitest-environment node
// Async relay client ↔ real relay module (p2p-signal/async.js, in-process, memory KV).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AsyncDownload,
  AsyncError,
  buildAsyncLink,
  buildAsyncManageLink,
  ownerStatus,
  parseAsyncLink,
  parseAsyncManageLink,
  revokeAsync,
  totalChunks,
  uploadAsync,
  type AsyncSink,
} from "./core";
import { hashBytes } from "../protocol/integrity";
import { verifyReceipt } from "../protocol/receipt";

type Relay = { handle: (req: unknown, res: unknown, path: string, h: object) => Promise<boolean>; close(): void; ready(): Promise<void> };
let server: Server;
let base = "";
let dir = "";
let kvDump: () => string;

beforeAll(async () => {
  const modPath = resolve(__dirname, "../../../p2p-signal/async.js");
  const mod = (await import(/* @vite-ignore */ modPath)) as {
    createAsync: (o: object) => Relay;
    asyncConfig: () => object;
    AsyncMemoryKV: new () => { dump(): string };
  };
  dir = mkdtempSync(join(tmpdir(), "fn-async-ui-"));
  const kv = new mod.AsyncMemoryKV();
  kvDump = () => kv.dump();
  const relay = mod.createAsync({ kv, clientIp: () => "192.0.2.1", config: { ...mod.asyncConfig(), enabled: true, dir, sweepMs: 3_600_000 } });
  await relay.ready();
  server = createServer((req, res) => void relay.handle(req, res, (req.url || "/").split("?")[0]!, { "access-control-allow-origin": "*" }));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}/api/async`;
  afterAll(() => {
    server.closeAllConnections?.();
    server.close();
    relay.close();
  });
});

class MemSink implements AsyncSink {
  files: Array<{ name: string; parts: Uint8Array[] }> = [];
  aborted = 0;
  async open(_i: number, info: { name: string }) {
    this.files.push({ name: info.name, parts: [] });
  }
  async write(c: Uint8Array) {
    this.files.at(-1)!.parts.push(c.slice());
  }
  async close() {}
  async abort() {
    this.aborted++;
  }
  bytes(i: number) {
    const parts = this.files[i]!.parts;
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) out.set(p, (o += p.length) - p.length);
    return out;
  }
}

const file = (name: string, data: Uint8Array) => ({
  name,
  type: "application/octet-stream",
  size: data.length,
  slice: (a: number, b: number) => ({ arrayBuffer: async () => data.slice(a, b).buffer as ArrayBuffer }),
});
const rand = (n: number) => {
  const u = new Uint8Array(n);
  for (let o = 0; o < n; o += 65536) crypto.getRandomValues(u.subarray(o, Math.min(n, o + 65536)));
  return u;
};

describe("async links", () => {
  it("round-trips recipient and manage links, rejects junk", () => {
    const l = { id: "A".repeat(22), secret: "b".repeat(22), ownerToken: "c".repeat(43) };
    expect(parseAsyncLink(buildAsyncLink("https://filenymous.eu/app/", l))).toEqual({ id: l.id, secret: l.secret });
    expect(parseAsyncManageLink(buildAsyncManageLink("https://filenymous.eu/app/#x", l))).toEqual(l);
    expect(parseAsyncLink("#async:short/x")).toBeNull();
    expect(parseAsyncLink("#p2p:123456ABC")).toBeNull();
    expect(parseAsyncManageLink(buildAsyncLink("", l))).toBeNull();
    expect(totalChunks([0, 0])).toBe(1);
    expect(totalChunks([65536, 65537])).toBe(3);
  });
});

describe("async relay end to end (client ↔ relay)", () => {
  it("uploads ciphertext only, sender leaves, recipient downloads verified files + receipt, relay deletes after last download", async () => {
    const a = rand(200_000);
    const b = new TextEncoder().encode("Bonjour — fichier confidentiel");
    let progress = 0;
    const share = await uploadAsync({ base, files: [file("rapport-secret.pdf", a), file("note.txt", b), file("vide.bin", new Uint8Array(0))], ttl: 3600, maxDownloads: 1, message: "Pour toi", onProgress: (s) => (progress = s) });
    expect(progress).toBe(a.length + b.length);
    // Server side: only opaque frames, no names, no plaintext, no key.
    const stored = readdirSync(join(dir, share.id));
    expect(stored.sort()).toEqual(["0.bin", "1.bin", "2.bin", "3.bin", "4.bin", "manifest.bin"]);
    const all = Buffer.concat(stored.map((n) => readFileSync(join(dir, share.id, n)))).toString("latin1");
    expect(all).not.toContain("rapport-secret");
    expect(all).not.toContain("Bonjour");
    expect(all).not.toContain("Pour toi");
    expect(kvDump()).not.toContain(share.secret);
    expect(kvDump()).not.toContain("rapport");

    const dl = new AsyncDownload({ id: share.id, secret: share.secret }, base);
    const meta = await dl.load();
    expect(meta.pw).toBeNull();
    expect(meta.remaining).toBe(1);
    const m = await dl.open();
    expect(m.files.map((f) => f.name)).toEqual(["rapport-secret.pdf", "note.txt", "vide.bin"]);
    expect(m.message).toBe("Pour toi");
    const sink = new MemSink();
    const res = await dl.download(sink);
    expect(sink.bytes(0)).toEqual(a);
    expect(sink.bytes(1)).toEqual(b);
    expect(sink.bytes(2).length).toBe(0);
    expect(res.hashes[0]).toBe(await hashBytes(a));
    expect(res.deleted).toBe(true);
    expect((await verifyReceipt(res.receipt, share.id, share.secret, undefined, share.hashes)).ok).toBe(true);
    expect(JSON.stringify(res.receipt)).not.toContain("rapport");
    expect(existsSync(join(dir, share.id))).toBe(false);
    await expect(new AsyncDownload({ id: share.id, secret: share.secret }, base).load()).rejects.toMatchObject({ code: "gone" });
  });

  it("password shares: wrong password refused by the relay, right one decrypts; owner reads verified receipts and revokes", async () => {
    const data = rand(70_000);
    const share = await uploadAsync({ base, files: [file("a.bin", data)], ttl: 3600, maxDownloads: 0, password: "correct horse" });
    expect(share.protected).toBe(true);
    const bad = new AsyncDownload({ id: share.id, secret: share.secret }, base);
    await expect(bad.open("wrong")).rejects.toMatchObject({ code: "denied", remaining: 4 });
    const dl = new AsyncDownload({ id: share.id, secret: share.secret }, base);
    await dl.open("correct horse");
    const sink = new MemSink();
    await dl.download(sink);
    expect(sink.bytes(0)).toEqual(data);
    const st = await ownerStatus(share, base);
    expect(st.state).toBe("ready");
    expect(st.downloads).toBe(1);
    expect(st.protected).toBe(true);
    expect(st.receipts).toHaveLength(1);
    expect(st.receipts[0]!.verified).toBe(true);
    expect(st.receipts[0]!.receipt.passwordProtected).toBe(true);
    await revokeAsync(share, base);
    expect(existsSync(join(dir, share.id))).toBe(false);
    await expect(ownerStatus(share, base)).rejects.toMatchObject({ code: "gone" });
    await revokeAsync(share, base); // idempotent
  });

  it("fails closed when a stored frame is tampered with", async () => {
    const data = rand(140_000);
    const share = await uploadAsync({ base, files: [file("x.bin", data)], ttl: 3600, maxDownloads: 1 });
    const p = join(dir, share.id, "1.bin");
    const buf = readFileSync(p);
    buf[buf.length - 1]! ^= 1;
    const { writeFileSync } = await import("node:fs");
    writeFileSync(p, buf);
    const dl = new AsyncDownload({ id: share.id, secret: share.secret }, base);
    await dl.open();
    const sink = new MemSink();
    await expect(dl.download(sink)).rejects.toMatchObject({ code: "integrity" });
    expect(sink.aborted).toBe(1);
  });

  it("a wrong link secret cannot read the manifest", async () => {
    const share = await uploadAsync({ base, files: [file("x.bin", rand(10))], ttl: 3600, maxDownloads: 0 });
    const dl = new AsyncDownload({ id: share.id, secret: "A".repeat(22) }, base);
    await expect(dl.open()).rejects.toBeInstanceOf(AsyncError);
    await expect(dl.open()).rejects.toMatchObject({ code: "integrity" });
  });

  it("refuses shares above the size cap before uploading anything", async () => {
    const before = readdirSync(dir).length;
    await expect(uploadAsync({ base, files: [{ name: "big", size: 3 * 1024 ** 3, slice: () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) }], ttl: 3600, maxDownloads: 1 })).rejects.toMatchObject({ code: "too-large" });
    expect(readdirSync(dir).length).toBe(before);
  });
});
