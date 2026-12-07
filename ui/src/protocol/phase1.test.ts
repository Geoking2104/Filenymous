import { describe, expect, it } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { ChainHasher, hashBytes, hashFile, hashPrefix, INTEGRITY_CHUNK_SIZE } from "./integrity";
import { etaSeconds, formatEta, isResumePoint, parseFeatures, resumeOffset, sameFiles } from "./resume";
import { canonicalJson } from "./canonical";
import { parseReceipt, shareIdHash, signReceipt, verifyReceipt } from "./receipt";
import { signWebhook, verifyWebhook } from "./webhook";
import { parseControl } from "../p2p/protocol";

const CS = INTEGRITY_CHUNK_SIZE;
const bytes = (n: number, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed + Math.floor(i / 1000)) & 0xff);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest();

/** Independent reference implementation with node:crypto. */
function refChain(data: Uint8Array): string {
  let h: Buffer = Buffer.alloc(32);
  for (let o = 0; o < data.length; o += CS) h = sha(Buffer.concat([h, sha(data.subarray(o, o + CS))]));
  const len = Buffer.alloc(8);
  len.writeBigUInt64BE(BigInt(data.length));
  return sha(Buffer.concat([h, len])).toString("hex");
}

const blob = (d: Uint8Array) => ({ size: d.length, slice: (a: number, b: number) => ({ arrayBuffer: async () => d.slice(a, b).buffer }) });

describe("integrity: sha256-chain-v1", () => {
  it("matches a node:crypto reference for 0, 1, exact and partial chunks", async () => {
    for (const n of [0, 1, CS, CS + 1, 3 * CS + 123]) {
      const d = bytes(n);
      expect(await hashBytes(d)).toBe(refChain(d));
      expect(await hashFile(blob(d))).toBe(refChain(d));
    }
  });

  it("empty file has a fixed vector", async () => {
    expect(await hashBytes(new Uint8Array(0))).toBe(sha(Buffer.alloc(40)).toString("hex"));
  });

  it("binds order, content and length", async () => {
    const a = bytes(2 * CS);
    const swapped = new Uint8Array(2 * CS);
    swapped.set(a.subarray(CS), 0);
    swapped.set(a.subarray(0, CS), CS);
    const flipped = a.slice();
    flipped[5]! ^= 1;
    const h = await hashBytes(a);
    expect(await hashBytes(swapped)).not.toBe(h);
    expect(await hashBytes(flipped)).not.toBe(h);
    expect(await hashBytes(a.subarray(0, 2 * CS - 1))).not.toBe(h);
  });

  it("resume: rebuilding the prefix from the file gives the same hash", async () => {
    const d = bytes(5 * CS + 77);
    const h = new ChainHasher();
    await hashPrefix(h, blob(d), 3);
    expect(h.chunkCount).toBe(3);
    for (let c = 3; c * CS < d.length; c++) await h.update(d.subarray(c * CS, (c + 1) * CS));
    expect(await h.digest()).toBe(refChain(d));
    // snapshot / restore
    const g = new ChainHasher();
    await g.update(d.subarray(0, CS));
    const g2 = ChainHasher.from(g.snapshot());
    await g2.update(d.subarray(CS, 2 * CS));
    await g.update(d.subarray(CS, 2 * CS));
    expect(await g2.digest()).toBe(await g.digest());
  });
});

describe("resume helpers", () => {
  it("parses only known features", () => {
    expect([...parseFeatures(["resume-v1", "x", 3, "integrity-v1"])]).toEqual(["resume-v1", "integrity-v1"]);
    expect(parseFeatures(undefined).size).toBe(0);
  });

  it("computes and validates resume offsets", () => {
    const sizes = [CS * 2 + 10, 0, 5];
    expect(resumeOffset(sizes, { file: 0, chunk: 0 }, CS)).toBe(0);
    expect(resumeOffset(sizes, { file: 0, chunk: 2 }, CS)).toBe(2 * CS);
    expect(resumeOffset(sizes, { file: 0, chunk: 3 }, CS)).toBe(2 * CS + 10);
    expect(resumeOffset(sizes, { file: 0, chunk: 4 }, CS)).toBeNull();
    expect(resumeOffset(sizes, { file: 1, chunk: 0 }, CS)).toBe(2 * CS + 10);
    expect(resumeOffset(sizes, { file: 1, chunk: 1 }, CS)).toBeNull();
    expect(resumeOffset(sizes, { file: 2, chunk: 1 }, CS)).toBe(2 * CS + 15);
    expect(resumeOffset(sizes, { file: 3, chunk: 0 }, CS)).toBe(2 * CS + 15);
    expect(resumeOffset(sizes, { file: 4, chunk: 0 }, CS)).toBeNull();
    expect(resumeOffset(sizes, { file: -1, chunk: 0 }, CS)).toBeNull();
    expect(isResumePoint({ file: 1.5, chunk: 0 })).toBe(false);
  });

  it("compares manifests and formats ETA", () => {
    const f = [{ name: "a", size: 1, mime: "x" }];
    expect(sameFiles(f, [{ name: "a", size: 1, mime: "x" }])).toBe(true);
    expect(sameFiles(f, [{ name: "a", size: 2, mime: "x" }])).toBe(false);
    expect(etaSeconds(50, 100, 10)).toBe(5);
    expect(etaSeconds(50, 100, 0)).toBeNull();
    expect(formatEta(5, "fr")).toBe("5 s");
    expect(formatEta(125, "fr")).toBe("2 min 05 s");
    expect(formatEta(3720, "fr")).toBe("1 h 02");
    expect(formatEta(3720, "en")).toBe("1 h 2 min");
  });

  it("control parser accepts the new optional fields and rejects bad ones (old messages unchanged)", () => {
    expect(parseControl(JSON.stringify({ type: "start" }))).toEqual({ type: "start" });
    expect(parseControl(JSON.stringify({ type: "start", from: { file: 1, chunk: 2 } }))).toBeTruthy();
    expect(parseControl(JSON.stringify({ type: "start", from: { file: -1, chunk: 2 } }))).toBeNull();
    expect(parseControl(JSON.stringify({ type: "retry", file: 0, chunk: 3 }))).toBeTruthy();
    expect(parseControl(JSON.stringify({ type: "retry", file: 0 }))).toBeNull();
    expect(parseControl(JSON.stringify({ type: "file-end", index: 0, chunks: 1 }))).toBeTruthy();
    expect(parseControl(JSON.stringify({ type: "file-end", index: 0, chunks: 1, hash: "a".repeat(64) }))).toBeTruthy();
    expect(parseControl(JSON.stringify({ type: "file-end", index: 0, chunks: 1, hash: "zz" }))).toBeNull();
    const m = { type: "manifest", v: 2, chunkSize: CS, files: [{ name: "a", size: 1, mime: "" }], wrappedSecret: "" };
    expect(parseControl(JSON.stringify(m))).toBeTruthy();
    expect(parseControl(JSON.stringify({ ...m, features: ["resume-v1"] }))).toBeTruthy();
    expect(parseControl(JSON.stringify({ ...m, features: "resume-v1" }))).toBeNull();
  });
});

describe("canonical JSON", () => {
  it("sorts keys recursively and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: undefined } })).toBe('{"a":{"d":[2,{"y":2,"z":1}]},"b":1}');
  });
});

describe("signed receipt", () => {
  const code = "123456ABC";
  const secret = "AAECAwQFBgcICQoLDA0ODw";
  const fields = {
    files: [{ size: 10, hash: "a".repeat(64) }, { size: 0, hash: "b".repeat(64) }],
    totalSize: 10,
    startedAt: "2026-12-07T10:00:00.000Z",
    downloadedAt: "2026-12-07T10:00:05.000Z",
    downloaderEphemeralId: "abcdefghijklmnop",
    passwordProtected: true,
    resumed: 1,
  };

  it("signs, verifies, and holds no file name", async () => {
    const r = await signReceipt(code, secret, fields);
    expect(parseReceipt(JSON.parse(JSON.stringify(r)))).toBeTruthy();
    expect(await verifyReceipt(r, code, secret)).toEqual({ ok: true });
    expect(await verifyReceipt(r, code, secret, undefined, ["a".repeat(64), "b".repeat(64)])).toEqual({ ok: true });
    expect(Object.keys(r).filter((k) => /name|ip$|agent|device/i.test(k))).toEqual([]);
    expect(r.shareIdHash).toBe(await shareIdHash(code, secret));
  });

  it("detects tampering, another share and other files", async () => {
    const r = await signReceipt(code, secret, fields);
    expect(await verifyReceipt({ ...r, resumed: 0 }, code, secret)).toEqual({ ok: false, reason: "bad-signature" });
    expect(await verifyReceipt({ ...r, files: [{ size: 10, hash: "c".repeat(64) }, r.files[1]] }, code, secret)).toEqual({ ok: false, reason: "bad-signature" });
    expect(await verifyReceipt(r, "123456ABD", secret)).toEqual({ ok: false, reason: "other-share" });
    expect(await verifyReceipt(r, code, "AAECAwQFBgcICQoLDA0OEA")).toEqual({ ok: false, reason: "other-share" });
    expect(await verifyReceipt(r, code, secret, 1999999999)).toEqual({ ok: false, reason: "other-share" });
    expect(await verifyReceipt(r, code, secret, undefined, ["d".repeat(64), "b".repeat(64)])).toEqual({ ok: false, reason: "file-mismatch" });
    expect(await verifyReceipt({ ...r, extra: 1 }, code, secret)).toEqual({ ok: false, reason: "malformed" });
    expect(await verifyReceipt({ ...r, totalSize: 11 }, code, secret)).toEqual({ ok: false, reason: "malformed" });
    expect(await verifyReceipt("nope", code, secret)).toEqual({ ok: false, reason: "malformed" });
  });

  it("binds the expiry of expiring links", async () => {
    const r = await signReceipt(code, secret, { ...fields, expires: 1999999999 });
    expect(await verifyReceipt(r, code, secret, 1999999999)).toEqual({ ok: true });
    expect(await verifyReceipt(r, code, secret)).toEqual({ ok: false, reason: "other-share" });
  });
});

describe("webhook signature", () => {
  it("matches a node:crypto HMAC and verifies", async () => {
    const body = '{"event":"download.completed"}';
    const sig = await signWebhook("s3cret", body, 1700000000);
    expect(sig).toBe(`t=1700000000,v1=${createHmac("sha256", "s3cret").update(`1700000000.${body}`).digest("hex")}`);
    expect(await verifyWebhook("s3cret", body, sig, 1700000100)).toBe(true);
  });

  it("rejects a wrong secret, a modified body and a replay", async () => {
    const body = "{}";
    const sig = await signWebhook("s3cret", body, 1700000000);
    expect(await verifyWebhook("other", body, sig, 1700000000)).toBe(false);
    expect(await verifyWebhook("s3cret", "{ }", sig, 1700000000)).toBe(false);
    expect(await verifyWebhook("s3cret", body, sig, 1700001000)).toBe(false);
    expect(await verifyWebhook("s3cret", body, "garbage", 1700000000)).toBe(false);
    await expect(signWebhook("", body)).rejects.toThrow();
  });
});
