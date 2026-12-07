/**
 * `--async` (FR-01): upload encrypted chunks to the optional relay, print the
 * links and exit; receive / status / revoke from the links. Crypto and wire
 * format are shared with the web app (ui/src/async/core.ts).
 */
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import {
  AsyncDownload,
  AsyncError,
  buildAsyncLink,
  buildAsyncManageLink,
  ownerStatus,
  parseAsyncLink,
  parseAsyncManageLink,
  revokeAsync,
  uploadAsync,
} from "../../ui/src/async/core";
import { openFileSource, type FileLike } from "./fileSource";
import { FsSink } from "./fsSink";
import { formatBytes, parseDuration } from "./options";

export interface AsyncCliIo {
  err: (s: string) => void;
  emit: (o: Record<string, unknown>) => void;
  progress: (label: string, done: number, total: number) => void;
  endProgress: () => void;
  json: boolean;
  quiet: boolean;
}

const HINT: Record<string, string> = {
  disabled: "the async relay is not enabled on this server (ASYNC_RELAY_ENABLED)",
  gone: "this share no longer exists (expired, revoked or already downloaded)",
  "storage-full": "the relay is full right now; try later or use a direct transfer",
  "too-large": "too large for the async relay",
  unavailable: "the async relay is temporarily unavailable",
  locked: "too many wrong passwords: the share was deleted",
  integrity: "integrity check failed: the data does not match the link (nothing kept)",
};
export function asyncErrorText(e: unknown): string {
  if (e instanceof AsyncError) {
    if (e.code === "denied") return e.remaining === undefined ? "access denied" : `wrong password (${e.remaining} attempts left)`;
    return HINT[e.code] ?? e.code;
  }
  return String((e as Error)?.message || e);
}

export async function asyncUpload(
  paths: string[],
  o: { ttl?: string; maxDownloads?: string; password?: string; appUrl: string },
  io: AsyncCliIo,
): Promise<number> {
  const ttl = Math.round(parseDuration(o.ttl ?? "24h") / 1000);
  const maxDownloads = Number(o.maxDownloads ?? 1);
  if (!Number.isInteger(maxDownloads) || maxDownloads < 0) throw new Error("--max-downloads must be 0 (unlimited) or a positive integer");
  const files: FileLike[] = [];
  for (const p of paths) files.push(await openFileSource(resolve(p)));
  try {
    const total = files.reduce((n, f) => n + f.size, 0);
    if (!io.quiet) io.err(`encrypting and uploading ${files.length} file(s), ${formatBytes(total)} to the async relay…`);
    const share = await uploadAsync({
      files,
      ttl,
      maxDownloads,
      password: o.password,
      onProgress: (d, t) => io.progress("uploading", d, t),
    });
    io.endProgress();
    const link = buildAsyncLink(o.appUrl, share);
    const manage = buildAsyncManageLink(o.appUrl, share);
    const expiresAt = new Date(share.expiresAt).toISOString();
    io.emit({ event: "share.created", mode: "async", link, manageLink: manage, id: share.id, expiresAt, maxDownloads, protected: share.protected, size: total, files: files.map((f) => f.name) });
    if (!io.json) {
      process.stdout.write(`${link}\n`);
      io.err(`✓ uploaded (encrypted). You can close this terminal: the link works until ${expiresAt}${maxDownloads ? ` or ${maxDownloads} download(s)` : ""}.`);
      io.err(`manage link (keep it private; status, receipts, revoke): ${manage}`);
    }
    return 0;
  } catch (e) {
    io.endProgress();
    io.err(`✗ ${asyncErrorText(e)}`);
    io.emit({ event: "share.failed", mode: "async", error: e instanceof AsyncError ? e.code : "error" });
    return 1;
  } finally {
    for (const f of files) await f.close();
  }
}

export async function asyncReceive(input: string, o: { output?: string; password?: string; receipt?: string }, io: AsyncCliIo): Promise<number> {
  const link = parseAsyncLink(input);
  if (!link) throw new Error("receive: not an async link");
  const dir = resolve(o.output ?? ".");
  try {
    const dl = new AsyncDownload(link);
    const meta = await dl.load();
    if (meta.pw && !o.password) {
      io.err("✗ this share needs a password (--password or FILENYMOUS_PASSWORD)");
      return 1;
    }
    const manifest = await dl.open(o.password);
    if (!io.quiet) io.err(`receiving ${manifest.files.length} file(s), ${formatBytes(manifest.totalSize)} from the async relay → ${dir}`);
    const sink = new FsSink(dir);
    const r = await dl.download(sink, (d, t) => io.progress("receiving", d, t));
    io.endProgress();
    if (o.receipt) {
      writeFileSync(resolve(o.receipt), `${JSON.stringify(r.receipt, null, 2)}\n`);
      if (!io.quiet) io.err(`receipt saved: ${resolve(o.receipt)}`);
    }
    io.emit({ event: "receipt", receipt: r.receipt });
    for (const p of sink.written) io.json ? io.emit({ event: "file.received", path: p }) : process.stdout.write(`${p}\n`);
    io.emit({ event: "download.completed", mode: "async", files: sink.written, size: manifest.totalSize, deleted: r.deleted });
    if (!io.quiet) io.err(`✓ verified (sha256-chain-v1)${r.deleted ? "; last download: the relay deleted the files" : ""}`);
    return 0;
  } catch (e) {
    io.endProgress();
    io.err(`✗ ${asyncErrorText(e)}`);
    io.emit({ event: "error", error: e instanceof AsyncError ? e.code : "error" });
    return 1;
  }
}

export async function asyncCmd(rest: string[], io: AsyncCliIo): Promise<number> {
  const [sub, input] = rest;
  const link = parseAsyncManageLink(input ?? "");
  if ((sub !== "status" && sub !== "revoke") || !link) throw new Error("usage: filenymous async status|revoke <manage-link>");
  try {
    if (sub === "revoke") {
      await revokeAsync(link);
      io.emit({ event: "share.revoked", id: link.id });
      if (!io.quiet) io.err("✓ revoked: the encrypted files were deleted from the relay");
      return 0;
    }
    const st = await ownerStatus(link);
    const out = { event: "status", id: link.id, state: st.state, expiresAt: new Date(st.expiresAt).toISOString(), maxDownloads: st.maxDownloads, remaining: st.remaining, downloads: st.downloads, protected: st.protected, receipts: st.receipts };
    if (io.json) io.emit(out);
    else process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    return 0;
  } catch (e) {
    io.err(`✗ ${asyncErrorText(e)}`);
    return 1;
  }
}
