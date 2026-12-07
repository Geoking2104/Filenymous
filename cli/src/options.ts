/** Pure helpers (unit-tested): durations, webhook payloads. */

export function parseDuration(text: string): number {
  const m = String(text).trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)?$/i);
  if (!m) throw new Error(`invalid duration: ${text} (examples: 90s, 15m, 1h, 2d)`);
  const n = Number(m[1]);
  const unit = (m[2] ?? "s").toLowerCase();
  const ms = n * { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit as "s"]!;
  if (!(ms >= 1000) || ms > 7 * 86_400_000) throw new Error(`duration out of range (1s..7d): ${text}`);
  return Math.round(ms);
}

export type ShareEvent =
  | "share.created"
  | "download.completed"
  | "share.expired"
  | "share.failed"
  /** Phase 1 (opt-in with --webhook-events): a recipient started (or resumed) a download. */
  | "download.started"
  /** A download was interrupted (the share stays online). */
  | "download.failed"
  /** The recipient's signed receipt arrived and verified against the link. */
  | "receipt.verified";

/** Sent by default (unchanged since 0.x): existing integrations see no new event. */
export const LEGACY_EVENTS: ShareEvent[] = ["share.created", "download.completed", "share.expired", "share.failed"];
export const ALL_EVENTS: ShareEvent[] = [...LEGACY_EVENTS, "download.started", "download.failed", "receipt.verified"];

/** `--webhook-events`: "all", or a comma list of event names (default: legacy set). */
export function parseEventList(v: string | undefined): Set<ShareEvent> {
  if (!v) return new Set(LEGACY_EVENTS);
  if (v.trim() === "all") return new Set(ALL_EVENTS);
  const out = new Set<ShareEvent>();
  for (const name of v.split(",").map((x) => x.trim()).filter(Boolean)) {
    if (!(ALL_EVENTS as string[]).includes(name)) throw new Error(`--webhook-events: unknown event "${name}" (known: ${ALL_EVENTS.join(", ")}, or "all")`);
    out.add(name as ShareEvent);
  }
  return out;
}

export interface WebhookPayload {
  event: ShareEvent;
  /** Monotonic per process, to order deliveries. */
  seq?: number;
  /** Event time (ISO 8601, UTC). */
  at?: string;
  link?: string;
  code?: string;
  file: string;
  size: number;
  expiresAt: string;
  downloads: number;
  maxDownloads: number;
  protected: boolean;
  error?: string;
  /** download.started: bytes already delivered when a download resumed. */
  resumedFrom?: number;
  /** receipt.verified: the signed receipt (no file name, no IP). */
  receipt?: unknown;
}

/**
 * With noLink, both link and code are omitted: the code alone is enough to
 * fetch the file from the web app (the secret is wrapped with it), so it is as
 * sensitive as the link unless a password is set.
 */
export function webhookPayload(p: WebhookPayload, noLink: boolean): WebhookPayload {
  if (!noLink) return p;
  const { link: _l, code: _c, ...rest } = p;
  return rest;
}

export function formatBytes(n: number): string {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${i ? v.toFixed(1) : v} ${u[i]}`;
}

export const DEFAULT_APP_URL = "https://filenymous.eu/app/";
export const DEFAULT_SIGNAL_URL = "wss://www.opendpe.net/filenymous-signal/";
