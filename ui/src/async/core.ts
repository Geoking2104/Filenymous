/**
 * Optional async relay (FR-01) — client side, shared by the web app and the CLI
 * (no npm imports here: the CLI bundles this file with esbuild).
 *
 * The browser encrypts everything before upload with the primitives of Direct
 * Transfer (no new crypto): per-chunk AES-256-GCM frames (`sealChunk`), file key
 * = HKDF(secret [‖ PBKDF2 password mix]), integrity = sha256-chain-v1 per file,
 * receipts = HMAC signed with the link secret. The manifest (names, sizes,
 * hashes, message) and the receipts are AES-GCM blobs with a random IV. The
 * relay only ever sees ciphertext, sizes rounded to 64 KiB frames, and an
 * HMAC verifier for password shares.
 *
 * Links: `#async:<id>/<secret>` for the recipient, `#async-manage:<id>/<secret>/<ownerToken>`
 * for the sender (status, receipts, revoke after the tab is closed). Both live
 * in the URL fragment, which browsers never send to a server.
 */
import { signalHttpBase } from "../p2p/config";
import {
  b64urlDecode,
  b64urlEncode,
  createSecret,
  deriveFileKey,
  derivePasswordKeys,
  derivePasswordMaterial,
  FRAME_HEADER_BYTES,
  GCM_TAG_BYTES,
  openChunk,
  P2P_CHUNK_SIZE,
  passwordProof,
  PASSWORD_ITERATIONS,
  randomB64,
  sealChunk,
  type P2PFileInfo,
} from "../p2p/protocol";
import { ChainHasher, INTEGRITY_ALG, type Sliceable } from "../protocol/integrity";
import { newEphemeralId, parseReceipt, signReceipt, verifyReceipt, type TransferReceipt } from "../protocol/receipt";
import { MAX_CHUNK_RETRIES } from "../protocol/resume";

export const ASYNC_VERSION = 1;
/** Frame stored by the relay: header + ≤ 64 KiB ciphertext + tag. */
export const ASYNC_FRAME_MAX = P2P_CHUNK_SIZE + FRAME_HEADER_BYTES + GCM_TAG_BYTES;
/** Product default (spec §FR-01, decision 2026-12-07): 2 GB per share; the relay may lower it. */
export const ASYNC_MAX_SHARE_BYTES = 2 * 1024 ** 3;
export const ASYNC_TTL_CHOICES = [3600, 86_400, 7 * 86_400] as const;
export const ASYNC_DEFAULT_TTL = 86_400;
export const ASYNC_DOWNLOAD_CHOICES = [1, 3, 5, 0] as const; // 0 = unlimited
const PAD_FILE_INDEX = 0xfffffffd;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{22}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const enc = new TextEncoder();
const dec = new TextDecoder();
const ab = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>;

// ---------------------------------------------------------------------------
// Links

export interface AsyncLink {
  id: string;
  secret: string;
}
export interface AsyncManageLink extends AsyncLink {
  ownerToken: string;
}

export function buildAsyncLink(baseUrl: string, l: AsyncLink): string {
  return `${baseUrl.split("#")[0]}#async:${l.id}/${l.secret}`;
}
export function buildAsyncManageLink(baseUrl: string, l: AsyncManageLink): string {
  return `${baseUrl.split("#")[0]}#async-manage:${l.id}/${l.secret}/${l.ownerToken}`;
}
const fragment = (input: string) => {
  const s = input.trim();
  const i = s.indexOf("#");
  return i >= 0 ? s.slice(i + 1) : s;
};
export function parseAsyncLink(input: string): AsyncLink | null {
  const m = /^async:([A-Za-z0-9_-]{22})\/([A-Za-z0-9_-]{22})$/.exec(fragment(input));
  return m ? { id: m[1]!, secret: m[2]! } : null;
}
export function parseAsyncManageLink(input: string): AsyncManageLink | null {
  const m = /^async-manage:([A-Za-z0-9_-]{22})\/([A-Za-z0-9_-]{22})\/([A-Za-z0-9_-]{43})$/.exec(fragment(input));
  return m ? { id: m[1]!, secret: m[2]!, ownerToken: m[3]! } : null;
}
export const isAsyncHash = (hash: string) => /^#?async:/.test(hash);
export const isAsyncManageHash = (hash: string) => /^#?async-manage:/.test(hash);

// ---------------------------------------------------------------------------
// HTTP

export type AsyncErrorCode =
  | "disabled"
  | "gone"
  | "denied"
  | "locked"
  | "challenge-expired"
  | "rate-limited"
  | "busy"
  | "too-large"
  | "storage-full"
  | "invalid"
  | "unavailable"
  | "network"
  | "integrity"
  | "aborted";

export class AsyncError extends Error {
  constructor(readonly code: AsyncErrorCode, readonly remaining?: number) {
    super(code);
  }
}

export function asyncBase(): string {
  const override = (globalThis as { __FILENYMOUS_ASYNC_URL__?: string }).__FILENYMOUS_ASYNC_URL__;
  if (override) return override.replace(/\/+$/, "");
  return `${signalHttpBase()}/api/async`;
}

async function call(base: string, path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`${base}${path}`, { ...init, signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
  } catch {
    if (signal?.aborted) throw new AsyncError("aborted");
    throw new AsyncError("network");
  }
  if (r.ok) return r;
  let body: { error?: string; remaining?: number } = {};
  try {
    body = await r.json();
  } catch {
    /* not JSON */
  }
  if (r.status === 404) throw new AsyncError(body.error === "async-disabled" ? "disabled" : "gone");
  if (r.status === 403) throw new AsyncError(body.error === "locked" ? "locked" : "denied", body.remaining);
  if (r.status === 429) throw new AsyncError(body.error === "busy" ? "busy" : "rate-limited");
  if (r.status === 413) throw new AsyncError("too-large");
  if (r.status === 507) throw new AsyncError("storage-full");
  if (r.status === 400 && body.error === "challenge-expired") throw new AsyncError("challenge-expired");
  if (r.status === 400 || r.status === 409) throw new AsyncError("invalid");
  if (r.status === 503) throw new AsyncError("unavailable");
  throw new AsyncError("network");
}
const jsonInit = (method: string, body: unknown, token?: string): RequestInit => ({
  method,
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const auth = (token: string): RequestInit => ({ headers: { authorization: `Bearer ${token}` } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry transient failures (network, 503, 429) with backoff; others are final. */
async function retry<T>(fn: () => Promise<T>, signal?: AbortSignal, tries = MAX_CHUNK_RETRIES + 1): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const code = (e as AsyncError).code;
      const transient = code === "network" || code === "unavailable" || code === "rate-limited";
      if (!transient || attempt >= tries || signal?.aborted) throw e;
      await sleep(Math.min(250 * 2 ** attempt, 4000));
    }
  }
}

// ---------------------------------------------------------------------------
// Sealed blobs (manifest, receipts): AES-GCM with a random 96-bit IV.

async function sealBlob(key: CryptoKey, plain: Uint8Array, aad: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, ab(plain)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64urlEncode(out);
}
async function openBlob(key: CryptoKey, blob: Uint8Array, aad: string): Promise<Uint8Array> {
  if (blob.length < 12 + 16) throw new AsyncError("integrity");
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: ab(blob.slice(0, 12)), additionalData: enc.encode(aad) }, key, ab(blob.slice(12))));
  } catch {
    throw new AsyncError("integrity");
  }
}
const manifestAad = (id: string) => `filenymous-async-manifest-v1|${id}`;
const receiptAad = (id: string) => `filenymous-async-receipt-v1|${id}`;

export interface AsyncManifestFile extends P2PFileInfo {
  hash: string;
  /** Index of this file's first frame in the share. */
  first: number;
  chunks: number;
}
export interface AsyncManifest {
  v: 1;
  integrity: typeof INTEGRITY_ALG;
  chunkSize: number;
  files: AsyncManifestFile[];
  totalSize: number;
  message?: string;
  createdAt: string;
}

function validManifest(m: AsyncManifest, chunkCount: number): boolean {
  if (!m || m.v !== 1 || m.integrity !== INTEGRITY_ALG || m.chunkSize !== P2P_CHUNK_SIZE || !Array.isArray(m.files) || m.files.length < 1 || m.files.length > 1000) return false;
  let next = 0;
  let total = 0;
  for (const f of m.files) {
    if (typeof f.name !== "string" || !Number.isSafeInteger(f.size) || f.size < 0 || !/^[0-9a-f]{64}$/.test(f.hash)) return false;
    if (f.first !== next || f.chunks !== (f.size === 0 ? 0 : Math.ceil(f.size / P2P_CHUNK_SIZE))) return false;
    next += f.chunks;
    total += f.size;
  }
  return total === m.totalSize && (next === chunkCount || (next === 0 && chunkCount === 1));
}

// ---------------------------------------------------------------------------
// Upload (sender)

export interface AsyncSourceFile extends Sliceable {
  name: string;
  type?: string;
}
export interface AsyncUploadOptions {
  files: AsyncSourceFile[];
  ttl: number;
  /** 0 = unlimited. */
  maxDownloads: number;
  password?: string;
  message?: string;
  base?: string;
  concurrency?: number;
  signal?: AbortSignal;
  onCreated?: (s: { id: string; expiresAt: number }) => void;
  onProgress?: (sentBytes: number, totalBytes: number) => void;
  maxShareBytes?: number;
}
export interface AsyncShare extends AsyncManageLink {
  expiresAt: number;
  maxDownloads: number;
  protected: boolean;
  totalSize: number;
  hashes: string[];
}

export function totalChunks(sizes: number[]): number {
  return Math.max(1, sizes.reduce((n, s) => n + (s === 0 ? 0 : Math.ceil(s / P2P_CHUNK_SIZE)), 0));
}

export async function uploadAsync(o: AsyncUploadOptions): Promise<AsyncShare> {
  const base = o.base ?? asyncBase();
  if (!o.files.length) throw new AsyncError("invalid");
  const totalSize = o.files.reduce((n, f) => n + f.size, 0);
  if (totalSize > (o.maxShareBytes ?? ASYNC_MAX_SHARE_BYTES)) throw new AsyncError("too-large");
  const secret = createSecret();
  let pw: { salt: string; iter: number; verifier: string } | undefined;
  let mix: Uint8Array | undefined;
  if (o.password) {
    const salt = randomB64(16);
    const mat = await derivePasswordMaterial(o.password, salt, PASSWORD_ITERATIONS);
    pw = { salt, iter: PASSWORD_ITERATIONS, verifier: mat.verifier };
    mix = mat.keys.mix;
  }
  const key = await deriveFileKey(secret, mix);
  const count = totalChunks(o.files.map((f) => f.size));
  const created = (await (
    await call(base, "/shares", jsonInit("POST", { v: ASYNC_VERSION, chunkCount: count, ttl: o.ttl, maxDownloads: o.maxDownloads, ...(pw ? { pw } : {}) }), o.signal)
  ).json()) as { id: string; ownerToken: string; expiresAt: number };
  if (!ID_RE.test(created.id) || !TOKEN_RE.test(created.ownerToken)) throw new AsyncError("invalid");
  o.onCreated?.({ id: created.id, expiresAt: created.expiresAt });
  const { id, ownerToken } = created;
  try {
    const put = (index: number, frame: ArrayBuffer) =>
      retry(
        () => call(base, `/shares/${id}/chunks/${index}`, { method: "PUT", headers: { authorization: `Bearer ${ownerToken}`, "content-type": "application/octet-stream" }, body: frame }, o.signal),
        o.signal,
      );
    const limit = Math.max(1, o.concurrency ?? 4);
    const inflight = new Set<Promise<unknown>>();
    let sent = 0;
    let global = 0;
    let failure: unknown = null;
    const files: AsyncManifestFile[] = [];
    for (let fi = 0; fi < o.files.length; fi++) {
      const f = o.files[fi]!;
      const chunks = f.size === 0 ? 0 : Math.ceil(f.size / P2P_CHUNK_SIZE);
      const hasher = new ChainHasher();
      const first = global;
      for (let c = 0; c < chunks; c++) {
        if (o.signal?.aborted) throw new AsyncError("aborted");
        const plain = new Uint8Array(await f.slice(c * P2P_CHUNK_SIZE, Math.min(f.size, (c + 1) * P2P_CHUNK_SIZE)).arrayBuffer());
        await hasher.update(plain);
        const frame = await sealChunk(key, fi, c, plain);
        const p: Promise<unknown> = put(global, frame).then(
          () => {
            sent += plain.byteLength;
            o.onProgress?.(sent, totalSize);
            inflight.delete(p);
          },
          (e: unknown) => {
            failure ??= e;
            inflight.delete(p);
          },
        );
        inflight.add(p);
        global++;
        if (inflight.size >= limit) await Promise.race(inflight);
        if (failure) throw failure;
      }
      files.push({ name: f.name, size: f.size, mime: f.type || "application/octet-stream", hash: await hasher.digest(), first, chunks });
    }
    if (global === 0) await put(0, await sealChunk(key, PAD_FILE_INDEX, 0, new Uint8Array(0)));
    await Promise.all(inflight);
    if (failure) throw failure;
    const manifest: AsyncManifest = {
      v: 1,
      integrity: INTEGRITY_ALG,
      chunkSize: P2P_CHUNK_SIZE,
      files,
      totalSize,
      ...(o.message ? { message: o.message.slice(0, 2000) } : {}),
      createdAt: new Date().toISOString(),
    };
    const sealed = await sealBlob(key, enc.encode(JSON.stringify(manifest)), manifestAad(id));
    await retry(() => call(base, `/shares/${id}/complete`, jsonInit("POST", { manifest: sealed }, ownerToken), o.signal), o.signal);
    o.onProgress?.(totalSize, totalSize);
    return { id, secret, ownerToken, expiresAt: created.expiresAt, maxDownloads: o.maxDownloads, protected: !!pw, totalSize, hashes: files.map((f) => f.hash) };
  } catch (e) {
    // Never leave a half-uploaded share behind.
    await fetch(`${base}/shares/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${ownerToken}` }, credentials: "omit" }).catch(() => undefined);
    throw e instanceof AsyncError ? e : new AsyncError("network");
  }
}

// ---------------------------------------------------------------------------
// Owner (manage link)

export interface AsyncOwnerStatus {
  state: "uploading" | "ready";
  chunkCount: number;
  uploaded: number;
  expiresAt: number;
  maxDownloads: number;
  remaining: number | null;
  downloads: number;
  protected: boolean;
  receipts: Array<{ receipt: TransferReceipt; verified: boolean }>;
}

/** Receipts are sealed with HKDF(secret) only, so the manage link can read them without the password. */
const receiptKey = (secret: string) => deriveFileKey(secret);

export async function ownerStatus(l: AsyncManageLink, base = asyncBase()): Promise<AsyncOwnerStatus> {
  const r = (await (await call(base, `/shares/${l.id}/owner`, auth(l.ownerToken))).json()) as Omit<AsyncOwnerStatus, "receipts" | "protected"> & {
    receipts: string[];
    pw: unknown;
  };
  const key = await receiptKey(l.secret);
  const receipts: AsyncOwnerStatus["receipts"] = [];
  for (const blob of r.receipts ?? []) {
    try {
      const parsed = parseReceipt(JSON.parse(dec.decode(await openBlob(key, b64urlDecode(blob), receiptAad(l.id)))));
      if (!parsed) continue;
      receipts.push({ receipt: parsed, verified: (await verifyReceipt(parsed, l.id, l.secret)).ok });
    } catch {
      /* forged or corrupt blob: ignore */
    }
  }
  return { state: r.state, chunkCount: r.chunkCount, uploaded: r.uploaded, expiresAt: r.expiresAt, maxDownloads: r.maxDownloads, remaining: r.remaining, downloads: r.downloads, protected: !!r.pw, receipts };
}

export async function revokeAsync(l: AsyncManageLink, base = asyncBase()): Promise<void> {
  try {
    await call(base, `/shares/${l.id}`, { method: "DELETE", headers: { authorization: `Bearer ${l.ownerToken}` } });
  } catch (e) {
    if ((e as AsyncError).code !== "gone") throw e;
  }
}

// ---------------------------------------------------------------------------
// Download (recipient)

export interface AsyncMeta {
  state: "ready";
  chunkCount: number;
  expiresAt: number;
  maxDownloads: number;
  remaining: number | null;
  pw: { salt: string; iter: number } | null;
}

/** Writable target for decrypted files (FileSink in the browser, fs in the CLI). */
export interface AsyncSink {
  open(index: number, info: P2PFileInfo): Promise<void>;
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface AsyncDownloadResult {
  manifest: AsyncManifest;
  hashes: string[];
  receipt: TransferReceipt;
  deleted: boolean;
}

export class AsyncDownload {
  readonly base: string;
  meta: AsyncMeta | null = null;
  manifest: AsyncManifest | null = null;
  private token = "";
  private key: CryptoKey | null = null;
  private startedAt = "";
  remaining: number | null = null;

  constructor(readonly link: AsyncLink, base?: string) {
    if (!ID_RE.test(link.id) || !SECRET_RE.test(link.secret)) throw new AsyncError("invalid");
    this.base = base ?? asyncBase();
  }

  /** Public metadata; does not consume a download. */
  async load(): Promise<AsyncMeta> {
    this.meta = (await (await call(this.base, `/shares/${this.link.id}`)).json()) as AsyncMeta;
    return this.meta;
  }

  /**
   * Consumes one download slot and fetches + decrypts the manifest. With a
   * password, the relay checks an HMAC proof (5 wrong attempts delete the share).
   */
  async open(password?: string): Promise<AsyncManifest> {
    const meta = this.meta ?? (await this.load());
    let mix: Uint8Array | undefined;
    let body: Record<string, string> = {};
    if (meta.pw) {
      if (!password) throw new AsyncError("denied", undefined);
      const keys = await derivePasswordKeys(password, meta.pw.salt, meta.pw.iter);
      const { nonce } = (await (await call(this.base, `/shares/${this.link.id}/challenge`, jsonInit("POST", {}))).json()) as { nonce: string };
      body = { nonce, proof: await passwordProof(keys, this.link.id, nonce) };
      mix = keys.mix;
    }
    const opened = (await (await call(this.base, `/shares/${this.link.id}/open`, jsonInit("POST", body))).json()) as { token: string; remaining: number | null };
    this.token = opened.token;
    this.remaining = opened.remaining;
    this.startedAt = new Date().toISOString();
    this.key = await deriveFileKey(this.link.secret, mix);
    const blob = new Uint8Array(await (await retry(() => call(this.base, `/shares/${this.link.id}/manifest`, auth(this.token)))).arrayBuffer());
    let m: AsyncManifest;
    try {
      m = JSON.parse(dec.decode(await openBlob(this.key, blob, manifestAad(this.link.id)))) as AsyncManifest;
    } catch {
      throw new AsyncError("integrity");
    }
    if (!validManifest(m, meta.chunkCount)) throw new AsyncError("integrity");
    this.manifest = m;
    return m;
  }

  /**
   * Download, decrypt and verify every file (fail closed on any GCM or chain
   * hash mismatch), then report completion with a sealed signed receipt.
   */
  async download(sink: AsyncSink, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<AsyncDownloadResult> {
    const m = this.manifest;
    const key = this.key;
    if (!m || !key) throw new AsyncError("invalid");
    let done = 0;
    const hashes: string[] = [];
    for (let fi = 0; fi < m.files.length; fi++) {
      const f = m.files[fi]!;
      await sink.open(fi, { name: f.name, size: f.size, mime: f.mime });
      const hasher = new ChainHasher();
      try {
        // Prefetch a few frames ahead; decrypt and write strictly in order.
        const fetchFrame = (c: number) => {
          const p = retry(async () => new Uint8Array(await (await call(this.base, `/shares/${this.link.id}/chunks/${f.first + c}`, auth(this.token), signal)).arrayBuffer()), signal);
          p.catch(() => undefined); // awaited in order below; avoid unhandled-rejection noise
          return p;
        };
        const ahead: Array<Promise<Uint8Array>> = [];
        for (let c = 0; c < Math.min(4, f.chunks); c++) ahead.push(fetchFrame(c));
        for (let c = 0; c < f.chunks; c++) {
          if (signal?.aborted) throw new AsyncError("aborted");
          const frame = await ahead[c]!;
          if (c + 4 < f.chunks) ahead.push(fetchFrame(c + 4));
          let opened: { fileIndex: number; chunkIndex: number; plain: Uint8Array };
          try {
            opened = await openChunk(key, ab(frame).buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength) as ArrayBuffer);
          } catch {
            throw new AsyncError("integrity");
          }
          if (opened.fileIndex !== fi || opened.chunkIndex !== c) throw new AsyncError("integrity");
          await hasher.update(opened.plain);
          await sink.write(opened.plain);
          done += opened.plain.byteLength;
          onProgress?.(done, m.totalSize);
        }
        const digest = await hasher.digest();
        if (digest !== f.hash || hasher.byteCount !== f.size) throw new AsyncError("integrity");
        hashes.push(digest);
        await sink.close();
      } catch (e) {
        await sink.abort();
        throw e;
      }
    }
    const receipt = await signReceipt(this.link.id, this.link.secret, {
      files: m.files.map((f, i) => ({ size: f.size, hash: hashes[i]! })),
      totalSize: m.totalSize,
      startedAt: this.startedAt,
      downloadedAt: new Date().toISOString(),
      downloaderEphemeralId: newEphemeralId(),
      passwordProtected: !!this.meta?.pw,
      resumed: 0,
    });
    let deleted = false;
    try {
      const sealed = await sealBlob(await receiptKey(this.link.secret), enc.encode(JSON.stringify(receipt)), receiptAad(this.link.id));
      const r = (await (await retry(() => call(this.base, `/shares/${this.link.id}/done`, jsonInit("POST", { receipt: sealed }, this.token)))).json()) as { deleted: boolean };
      deleted = r.deleted;
    } catch {
      /* the files are already verified and saved; the relay sweeper ends the share anyway */
    }
    return { manifest: m, hashes, receipt, deleted };
  }
}
