/**
 * FR-02.1 whole-file integrity, without any dependency (WebCrypto only).
 *
 * WebCrypto has no incremental SHA-256, and a 10 GB file can't be hashed in
 * one call, so the file hash is a SHA-256 hash chain over the 64 KiB chunks:
 *
 *   h0      = 32 zero bytes
 *   h(i+1)  = SHA-256( h(i) ‖ SHA-256(chunk i) )
 *   final   = SHA-256( h(n) ‖ u64be(total bytes) )   → hex, label "sha256-chain-v1"
 *
 * Both peers compute it on the plaintext; the sender sends it in `file-end`
 * and the receiver fails closed on mismatch. Each chunk is already
 * authenticated by its AES-GCM tag; the chain additionally binds the whole
 * file (order, count, size) into one value that can go into a receipt and be
 * recomputed later from the file on disk (CLI: `filenymous hash <file>`).
 */
export const INTEGRITY_ALG = "sha256-chain-v1";
export const INTEGRITY_CHUNK_SIZE = 64 * 1024;

const HEX_RE = /^[0-9a-f]{64}$/;
export const isIntegrityHash = (v: unknown): v is string => typeof v === "string" && HEX_RE.test(v);

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>));
}

export function toHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export interface ChainSnapshot {
  state: Uint8Array;
  bytes: number;
  chunks: number;
}

export class ChainHasher {
  private state: Uint8Array = new Uint8Array(32);
  private bytes = 0;
  private chunks = 0;

  static from(s: ChainSnapshot): ChainHasher {
    const h = new ChainHasher();
    h.state = new Uint8Array(s.state);
    h.bytes = s.bytes;
    h.chunks = s.chunks;
    return h;
  }

  get chunkCount() {
    return this.chunks;
  }

  get byteCount() {
    return this.bytes;
  }

  async update(chunk: Uint8Array): Promise<void> {
    const leaf = await sha256(chunk);
    const buf = new Uint8Array(64);
    buf.set(this.state, 0);
    buf.set(leaf, 32);
    this.state = await sha256(buf);
    this.bytes += chunk.byteLength;
    this.chunks += 1;
  }

  snapshot(): ChainSnapshot {
    return { state: new Uint8Array(this.state), bytes: this.bytes, chunks: this.chunks };
  }

  async digest(): Promise<string> {
    const buf = new Uint8Array(40);
    buf.set(this.state, 0);
    new DataView(buf.buffer).setBigUint64(32, BigInt(this.bytes));
    return toHex(await sha256(buf));
  }
}

/** Anything sliceable like a File / Blob (the CLI's FileLike too). */
export interface Sliceable {
  size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/** Feed chunks [0, upTo) of `file` into `h` (resume: rebuild the prefix state). */
export async function hashPrefix(h: ChainHasher, file: Sliceable, upTo: number, chunkSize = INTEGRITY_CHUNK_SIZE): Promise<void> {
  for (let c = h.chunkCount; c < upTo; c++) {
    await h.update(new Uint8Array(await file.slice(c * chunkSize, (c + 1) * chunkSize).arrayBuffer()));
  }
}

/** Hash a whole file (verification tools, CLI `hash`). */
export async function hashFile(file: Sliceable, chunkSize = INTEGRITY_CHUNK_SIZE): Promise<string> {
  const h = new ChainHasher();
  await hashPrefix(h, file, file.size === 0 ? 0 : Math.ceil(file.size / chunkSize), chunkSize);
  return h.digest();
}

/** Hash an in-memory buffer (tests, small files). */
export async function hashBytes(data: Uint8Array, chunkSize = INTEGRITY_CHUNK_SIZE): Promise<string> {
  const h = new ChainHasher();
  for (let o = 0; o < data.byteLength; o += chunkSize) await h.update(data.subarray(o, o + chunkSize));
  return h.digest();
}
