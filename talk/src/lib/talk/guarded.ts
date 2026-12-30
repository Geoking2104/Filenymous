/** Guarded wrappers for Talk actions. Call these instead of the raw model functions. */
import { canSend, canModerate } from "./guards";
import { sendMessage, regenerateInvite, setMemberRole } from "./model";

export function guardedSend(circleId: string, body: string, replyTo?: string, direct = false): { ok: true } | { ok: false; reason: string } {
  const g = canSend(circleId);
  if (!g.ok) return g;
  sendMessage(circleId, body, replyTo, direct);
  return { ok: true };
}

export function guardedRegenerate(circleId: string): { ok: true } | { ok: false; reason: string } {
  const g = canModerate(circleId);
  if (!g.ok) return g;
  regenerateInvite(circleId);
  return { ok: true };
}

export function guardedSetRole(circleId: string, memberId: string, role: "organisateur" | "membre"): { ok: true } | { ok: false; reason: string } {
  const g = canModerate(circleId);
  if (!g.ok) return g;
  setMemberRole(circleId, memberId, role);
  return { ok: true };
}
