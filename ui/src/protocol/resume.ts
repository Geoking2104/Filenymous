/**
 * FR-02.1 resume / retry helpers for Direct Transfer (no dependency).
 *
 * Capability advertisement: a new sender lists `features` in its manifest.
 * Receivers only use a feature the sender advertised, so old links, old CLIs
 * and old extensions keep working exactly as before (they ignore the extra
 * field, and a new receiver facing an old sender shows "no resume").
 */
export const P2P_FEATURES = ["integrity-v1", "resume-v1", "receipt-v1"] as const;
export type P2PFeature = (typeof P2P_FEATURES)[number];

/** How long a receiver keeps trying to reconnect to the sender. */
export const RESUME_WINDOW_MS = 60_000;
/** Max reconnections for one download. */
export const MAX_RESUMES = 5;
/** Max re-requests of one chunk that failed to decrypt before giving up. */
export const MAX_CHUNK_RETRIES = 3;

export interface ResumePoint {
  file: number;
  chunk: number;
}

export function parseFeatures(v: unknown): Set<P2PFeature> {
  const out = new Set<P2PFeature>();
  if (!Array.isArray(v)) return out;
  for (const f of v) if ((P2P_FEATURES as readonly string[]).includes(f)) out.add(f as P2PFeature);
  return out;
}

export function isResumePoint(v: unknown): v is ResumePoint {
  const p = v as ResumePoint;
  return !!p && typeof p === "object" && Number.isSafeInteger(p.file) && p.file >= 0 && Number.isSafeInteger(p.chunk) && p.chunk >= 0;
}

/**
 * Validate a resume point against the file list (sender side) and return the
 * number of plaintext bytes already delivered before it, or null if invalid.
 */
export function resumeOffset(sizes: number[], p: ResumePoint, chunkSize: number): number | null {
  if (!isResumePoint(p) || p.file > sizes.length) return null;
  if (p.file === sizes.length) return p.chunk === 0 ? sizes.reduce((n, s) => n + s, 0) : null;
  const size = sizes[p.file]!;
  const n = size === 0 ? 0 : Math.ceil(size / chunkSize);
  if (p.chunk > n) return null;
  let bytes = 0;
  for (let i = 0; i < p.file; i++) bytes += sizes[i]!;
  return bytes + Math.min(size, p.chunk * chunkSize);
}

/** Same file list (names, sizes, mime) in both manifests? (resume safety). */
export function sameFiles(a: Array<{ name: string; size: number; mime?: string }>, b: Array<{ name: string; size: number; mime?: string }>): boolean {
  return a.length === b.length && a.every((f, i) => f.name === b[i]!.name && f.size === b[i]!.size && (f.mime ?? "") === (b[i]!.mime ?? ""));
}

/** Remaining time in seconds at the current speed (FR-02.3), or null. */
export function etaSeconds(done: number, total: number, speed: number): number | null {
  if (!(speed > 0) || total <= done) return null;
  return Math.ceil((total - done) / speed);
}

export function formatEta(sec: number | null, lang: string): string {
  if (sec === null) return "";
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min ${String(sec % 60).padStart(2, "0")} s`;
  const h = Math.floor(m / 60);
  return lang.startsWith("fr") ? `${h} h ${String(m % 60).padStart(2, "0")}` : `${h} h ${m % 60} min`;
}
