/**
 * FR-02.4 signed transfer receipt (Direct Transfer), WebCrypto only.
 *
 * Not to be confused with ../transfer/receipt.ts (the legacy anonymous
 * "/rcpt" delivery beacon of encrypted uploads).
 *
 *   key       = HKDF-SHA256(ikm = link secret, salt = "filenymous-receipt-v1",
 *                           info = "<code>[|e<expires>]")  → HMAC-SHA256 key
 *   signature = HMAC(key, canonicalJson(receipt without "signature")), hex
 *
 * The receipt holds no file name, IP or user agent: only the share id hash,
 * per-file sizes and integrity hashes, timestamps, a random per-download id
 * and flags. The receiver builds it once every file passed the integrity
 * check and sends it to the sender over the DataChannel; both can export it.
 *
 * LIMIT (stated in the UI and in the PDF): it is a symmetric MAC. Anyone who
 * holds the link — the sender included — can produce a valid receipt, so it
 * proves consistency between the two parties' copies, not a legally binding
 * third-party attestation.
 */
import { b64urlDecode, b64urlEncode } from "../p2p/protocol";
import { canonicalJson } from "./canonical";
import { INTEGRITY_ALG, isIntegrityHash, toHex } from "./integrity";

export const RECEIPT_TYPE = "filenymous-receipt";
export const RECEIPT_VERSION = 1;

export interface ReceiptFile {
  size: number;
  hash: string;
}

export interface TransferReceipt {
  v: 1;
  type: typeof RECEIPT_TYPE;
  alg: "HMAC-SHA256";
  integrity: typeof INTEGRITY_ALG;
  shareIdHash: string;
  files: ReceiptFile[];
  totalSize: number;
  startedAt: string;
  downloadedAt: string;
  downloaderEphemeralId: string;
  passwordProtected: boolean;
  expires?: number;
  resumed: number;
  signature: string;
}

export type UnsignedReceipt = Omit<TransferReceipt, "signature" | "v" | "type" | "alg" | "integrity" | "shareIdHash">;

const enc = new TextEncoder();
const bind = (code: string, expires?: number) => (expires ? `${code}|e${expires}` : code);

export async function shareIdHash(code: string, secret: string, expires?: number): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(`filenymous-share-v1|${bind(code, expires)}|${secret}`));
  return toHex(new Uint8Array(d));
}

async function receiptKey(code: string, secret: string, expires?: number): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", b64urlDecode(secret) as Uint8Array<ArrayBuffer>, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("filenymous-receipt-v1"), info: enc.encode(bind(code, expires)) },
    ikm,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"],
  );
}

export function newEphemeralId(): string {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(12)));
}

export async function signReceipt(code: string, secret: string, fields: UnsignedReceipt): Promise<TransferReceipt> {
  const body: Omit<TransferReceipt, "signature"> = {
    v: RECEIPT_VERSION,
    type: RECEIPT_TYPE,
    alg: "HMAC-SHA256",
    integrity: INTEGRITY_ALG,
    shareIdHash: await shareIdHash(code, secret, fields.expires),
    ...fields,
  };
  const sig = await crypto.subtle.sign("HMAC", await receiptKey(code, secret, fields.expires), enc.encode(canonicalJson(body)));
  return { ...body, signature: toHex(new Uint8Array(sig)) };
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** Shape check of untrusted input (a pasted / uploaded JSON, a peer message). */
export function parseReceipt(v: unknown): TransferReceipt | null {
  const r = v as TransferReceipt;
  if (!r || typeof r !== "object") return null;
  if (r.v !== RECEIPT_VERSION || r.type !== RECEIPT_TYPE || r.alg !== "HMAC-SHA256" || r.integrity !== INTEGRITY_ALG) return null;
  if (!isIntegrityHash(r.shareIdHash) || !/^[0-9a-f]{64}$/.test(String(r.signature))) return null;
  if (!Array.isArray(r.files) || r.files.length === 0 || r.files.length > 1000) return null;
  if (!r.files.every((f) => f && Number.isSafeInteger(f.size) && f.size >= 0 && isIntegrityHash(f.hash))) return null;
  if (!Number.isSafeInteger(r.totalSize) || r.totalSize !== r.files.reduce((n, f) => n + f.size, 0)) return null;
  if (!ISO_RE.test(String(r.startedAt)) || !ISO_RE.test(String(r.downloadedAt))) return null;
  if (typeof r.downloaderEphemeralId !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(r.downloaderEphemeralId)) return null;
  if (typeof r.passwordProtected !== "boolean" || !Number.isSafeInteger(r.resumed) || r.resumed < 0) return null;
  if (r.expires !== undefined && !(Number.isSafeInteger(r.expires) && r.expires > 0)) return null;
  const known = new Set(["v", "type", "alg", "integrity", "shareIdHash", "files", "totalSize", "startedAt", "downloadedAt", "downloaderEphemeralId", "passwordProtected", "expires", "resumed", "signature"]);
  if (Object.keys(r).some((k) => !known.has(k))) return null;
  return r;
}

export type ReceiptCheck =
  | { ok: true }
  | { ok: false; reason: "malformed" | "other-share" | "bad-signature" | "file-mismatch" };

/**
 * Verify a receipt with the share link (code + secret [+ expiry]); with
 * `fileHashes`, also check the files on hand are the ones in the receipt.
 */
export async function verifyReceipt(
  input: unknown,
  code: string,
  secret: string,
  expires?: number,
  fileHashes?: string[],
): Promise<ReceiptCheck> {
  const r = parseReceipt(input);
  if (!r) return { ok: false, reason: "malformed" };
  if ((r.expires ?? undefined) !== (expires ?? undefined)) return { ok: false, reason: "other-share" };
  if (r.shareIdHash !== (await shareIdHash(code, secret, expires))) return { ok: false, reason: "other-share" };
  const { signature, ...body } = r;
  const sigBytes = new Uint8Array(signature.match(/../g)!.map((h) => parseInt(h, 16)));
  const ok = await crypto.subtle.verify("HMAC", await receiptKey(code, secret, expires), sigBytes, enc.encode(canonicalJson(body)));
  if (!ok) return { ok: false, reason: "bad-signature" };
  if (fileHashes && (fileHashes.length !== r.files.length || fileHashes.some((h, i) => h !== r.files[i]!.hash))) {
    return { ok: false, reason: "file-mismatch" };
  }
  return { ok: true };
}
