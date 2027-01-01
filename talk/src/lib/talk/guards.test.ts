/** Tests for the circle access guards and their guarded action wrappers. */
import { describe, beforeEach, it, expect } from "vitest";
import { wipeDevice, replaceDb, snapshot, toggleBlock } from "./model";
import { canEnter, canSend, canModerate, isBlocked } from "./guards";
import { guardedSend, guardedRegenerate, guardedSetRole } from "./guarded";
import type { Circle, Conv, DB } from "./model";

const NOW = Date.now();

function makeCircle(over: Partial<Circle> = {}): Circle {
  return {
    id: "c1",
    name: "Cercle de test",
    model: "famille",
    blurb: "",
    retention: "7j",
    invitePolicy: "tous",
    createdAt: NOW,
    closesAt: null,
    inviteSecret: "secret-1",
    inviteExp: NOW + 86_400_000,
    inviteMax: 10,
    inviteUses: 1,
    members: [
      { id: "me", name: "Moi", role: "organisateur" },
      { id: "bob", name: "Bob", role: "membre" },
    ],
    ...over,
  };
}

function makeConv(over: Partial<Conv> = {}): Conv {
  return {
    circleId: "c1", profileId: "me", readAt: 0, pinned: false, muted: false, blocked: [], notify: "default", ...over,
  };
}

function makeDb(circles: Circle[], convs: Conv[] = []): DB {
  return {
    v: 1,
    profile: { id: "me", name: "Moi" },
    profiles: [{ id: "me", name: "Moi" }],
    circles,
    messages: [],
    notes: [],
    polls: [],
    files: [],
    lists: [],
    convs,
  };
}

beforeEach(() => {
  wipeDevice();
});

describe("canEnter", () => {
  it("allows a member of an open circle", () => {
    replaceDb(makeDb([makeCircle()]));
    expect(canEnter("c1")).toEqual({ ok: true });
  });

  it("refuses an unknown circle as notMember", () => {
    replaceDb(makeDb([makeCircle()]));
    expect(canEnter("nope")).toEqual({ ok: false, reason: "notMember" });
  });

  it("refuses a profile that is not a member", () => {
    replaceDb(makeDb([makeCircle({ members: [{ id: "bob", name: "Bob", role: "membre" }] })]));
    expect(canEnter("c1")).toEqual({ ok: false, reason: "notMember" });
  });

  it("refuses a closed circle", () => {
    replaceDb(makeDb([makeCircle({ closesAt: NOW - 1_000 })]));
    expect(canEnter("c1")).toEqual({ ok: false, reason: "closed" });
  });
});

describe("canSend", () => {
  it("allows a plain member", () => {
    replaceDb(makeDb([makeCircle()], [makeConv()]));
    expect(canSend("c1")).toEqual({ ok: true });
  });

  it("propagates canEnter failures", () => {
    replaceDb(makeDb([makeCircle({ closesAt: NOW - 1_000 })]));
    expect(canSend("c1")).toEqual({ ok: false, reason: "closed" });
  });

  it("refuses a locally muted conversation", () => {
    replaceDb(makeDb([makeCircle()], [makeConv({ muted: true })]));
    expect(canSend("c1")).toEqual({ ok: false, reason: "muted" });
  });

  it("refuses when the profile blocked itself in the conversation", () => {
    replaceDb(makeDb([makeCircle()], [makeConv({ blocked: ["me"] })]));
    expect(canSend("c1")).toEqual({ ok: false, reason: "blocked" });
  });
});

describe("canModerate", () => {
  it("allows an organisateur", () => {
    replaceDb(makeDb([makeCircle()]));
    expect(canModerate("c1")).toEqual({ ok: true });
  });

  it("refuses a plain member", () => {
    replaceDb(makeDb([makeCircle({ members: [{ id: "me", name: "Moi", role: "membre" }] })]));
    expect(canModerate("c1")).toEqual({ ok: false, reason: "notOrganizer" });
  });
});

describe("isBlocked", () => {
  it("reflects the local blocked list of the conversation", () => {
    replaceDb(makeDb([makeCircle()], [makeConv()]));
    expect(isBlocked("c1", "bob")).toBe(false);
    toggleBlock("c1", "bob");
    expect(isBlocked("c1", "bob")).toBe(true);
    toggleBlock("c1", "bob");
    expect(isBlocked("c1", "bob")).toBe(false);
  });
});

describe("guardedSend", () => {
  it("sends and appends the message when allowed", () => {
    replaceDb(makeDb([makeCircle()], [makeConv()]));
    const res = guardedSend("c1", "  bonjour  ", undefined, false);
    expect(res).toEqual({ ok: true });
    const messages = snapshot().messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].body).toBe("bonjour");
    expect(messages[0].circleId).toBe("c1");
  });

  it("refuses and leaves no message when muted", () => {
    replaceDb(makeDb([makeCircle()], [makeConv({ muted: true })]));
    const res = guardedSend("c1", "bonjour", undefined, false);
    expect(res).toEqual({ ok: false, reason: "muted" });
    expect(snapshot().messages).toHaveLength(0);
  });
});

describe("guardedRegenerate", () => {
  it("rotates the invite secret for an organisateur", () => {
    replaceDb(makeDb([makeCircle()]));
    const before = snapshot().circles[0].inviteSecret;
    const res = guardedRegenerate("c1");
    expect(res).toEqual({ ok: true });
    const circle = snapshot().circles[0];
    expect(circle.inviteSecret).not.toBe(before);
    expect(circle.inviteUses).toBe(2);
  });

  it("refuses and keeps the secret for a plain member", () => {
    replaceDb(makeDb([makeCircle({ members: [{ id: "me", name: "Moi", role: "membre" }] })]));
    const res = guardedRegenerate("c1");
    expect(res).toEqual({ ok: false, reason: "notOrganizer" });
    expect(snapshot().circles[0].inviteSecret).toBe("secret-1");
  });
});

describe("guardedSetRole", () => {
  it("promotes a member when called by an organisateur", () => {
    replaceDb(makeDb([makeCircle()]));
    const res = guardedSetRole("c1", "bob", "organisateur");
    expect(res).toEqual({ ok: true });
    expect(snapshot().circles[0].members.find((m) => m.id === "bob")?.role).toBe("organisateur");
  });

  it("refuses role changes by a plain member", () => {
    replaceDb(makeDb([makeCircle({ members: [{ id: "me", name: "Moi", role: "membre" }, { id: "bob", name: "Bob", role: "membre" }] })]));
    const res = guardedSetRole("c1", "bob", "organisateur");
    expect(res).toEqual({ ok: false, reason: "notOrganizer" });
    expect(snapshot().circles[0].members.find((m) => m.id === "bob")?.role).toBe("membre");
  });

  it("does not demote the last organisateur even for an organisateur", () => {
    replaceDb(makeDb([makeCircle()]));
    const res = guardedSetRole("c1", "me", "membre");
    expect(res).toEqual({ ok: true });
    expect(snapshot().circles[0].members.find((m) => m.id === "me")?.role).toBe("organisateur");
  });
});
