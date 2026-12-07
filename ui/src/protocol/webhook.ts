/**
 * FR-02.5 webhook signing (CLI `--webhook-secret`), WebCrypto only.
 *
 *   X-Filenymous-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 *   X-Filenymous-Event:     <event name>
 *   X-Filenymous-Delivery:  <random id> (idempotency)
 *
 * Receivers recompute the HMAC over the raw body and reject a timestamp older
 * than a few minutes (replay). Same scheme as Stripe-style webhooks.
 */
import { toHex } from "./integrity";

export const WEBHOOK_SIGNATURE_HEADER = "X-Filenymous-Signature";
export const WEBHOOK_TOLERANCE_S = 300;

const enc = new TextEncoder();

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg))));
}

export async function signWebhook(secret: string, body: string, t = Math.floor(Date.now() / 1000)): Promise<string> {
  if (!secret) throw new Error("empty webhook secret");
  return `t=${t},v1=${await hmac(secret, `${t}.${body}`)}`;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function verifyWebhook(secret: string, body: string, header: string, now = Math.floor(Date.now() / 1000), tolerance = WEBHOOK_TOLERANCE_S): Promise<boolean> {
  const parts = Object.fromEntries(String(header).split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isSafeInteger(t) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? "")) return false;
  if (Math.abs(now - t) > tolerance) return false;
  return safeEqual(await hmac(secret, `${t}.${body}`), parts.v1!);
}
