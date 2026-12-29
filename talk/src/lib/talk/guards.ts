/** Access guards for Talk circles. Local-first: no server check. */
import { ensure, currentProfile, type Circle } from "./model";

export type GuardReason = "notMember" | "blocked" | "muted" | "closed" | "expired" | "notOrganizer" | "ok";

export type GuardResult = { ok: true } | { ok: false; reason: GuardReason };

function circleOf(circleId: string): Circle | undefined {
  return ensure().circles.find((c) => c.id === circleId);
}

export function canEnter(circleId: string): GuardResult {
  const circle = circleOf(circleId);
  if (!circle) return { ok: false, reason: "notMember" };
  if (circle.closesAt && circle.closesAt < Date.now()) return { ok: false, reason: "closed" };
  const me = currentProfile(ensure());
  if (!circle.members.some((m) => m.id === me.id)) return { ok: false, reason: "notMember" };
  return { ok: true };
}

export function canSend(circleId: string): GuardResult {
  const enter = canEnter(circleId);
  if (!enter.ok) return enter;
  const me = currentProfile(ensure());
  const conv = ensure().convs.find((c) => c.circleId === circleId && c.profileId === me.id);
  if (conv?.blocked.includes(me.id)) return { ok: false, reason: "blocked" };
  if (conv?.muted) return { ok: false, reason: "muted" };
  return { ok: true };
}

export function canModerate(circleId: string): GuardResult {
  const enter = canEnter(circleId);
  if (!enter.ok) return enter;
  const me = currentProfile(ensure());
  const circle = circleOf(circleId)!;
  if (!circle.members.some((m) => m.id === me.id && m.role === "organisateur")) return { ok: false, reason: "notOrganizer" };
  return { ok: true };
}

export function isBlocked(circleId: string, memberId: string): boolean {
  const me = currentProfile(ensure());
  const conv = ensure().convs.find((c) => c.circleId === circleId && c.profileId === me.id);
  return !!conv?.blocked.includes(memberId);
}
