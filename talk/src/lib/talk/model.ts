export type ModelId = "famille" | "association" | "evenement" | "projet";
export type Retention = "24h" | "7j" | "30j" | "1a" | "permanent";
export type Role = "organisateur" | "membre";
export type Transport = "direct" | "ici" | "relais";
export type ReactionKey = "vu" | "oui" | "merci";

export type Profile = { id: string; name: string };
export type Member = { id: string; name: string; role: Role; muted?: boolean };

export type Circle = {
  id: string;
  name: string;
  model: ModelId;
  blurb: string;
  retention: Retention;
  invitePolicy: "organisateurs" | "tous";
  createdAt: number;
  closesAt: number | null;
  inviteSecret: string;
  inviteExp: number;
  inviteMax: number;
  inviteUses: number;
  example?: boolean;
  notice?: string;
  allowRelay?: boolean;
  members: Member[];
};

export type ChatMessage = {
  id: string;
  circleId: string;
  authorId: string;
  authorName: string;
  body: string;
  ts: number;
  replyTo?: string;
  reactions: Record<ReactionKey, string[]>;
  transport: Transport;
  expiresAt: number | null;
  kind: "text" | "system" | "image" | "audio" | "location" | "video";
  recalled?: boolean;
  mentions?: string[];
  everyone?: boolean;
  editedAt?: number;
  forwardedFrom?: string;
  image?: { mime: string; dataUrl: string };
  audio?: { mime: string; dataUrl: string };
  video?: { mime: string; dataUrl: string };
  location?: { lat: number; lng: number };
  starred?: string[];
};

export type Note = {
  id: string;
  circleId: string;
  authorId: string;
  authorName: string;
  text: string;
  ts: number;
  reactions: Record<ReactionKey, string[]>;
};

export type PollKind = "single" | "multiple" | "yesno" | "scale";

export type Poll = {
  id: string;
  circleId: string;
  authorId: string;
  question: string;
  kind: PollKind;
  options: { id: string; label: string }[];
  votes: Record<string, string[]>;
  anonymous: boolean;
  allowChange: boolean;
  closed: boolean;
  ts: number;
};

export type CircleFile = {
  id: string;
  circleId: string;
  authorId: string;
  authorName: string;
  name: string;
  size: number;
  mime: string;
  ts: number;
  expiresAt: number | null;
  dataUrl: string;
};

export type ListItem = {
  id: string;
  circleId: string;
  authorId: string;
  authorName: string;
  text: string;
  done: boolean;
  ts: number;
};

export type CircleNotify = "default" | "all" | "mentions" | "off";

export type Conv = {
  circleId: string;
  profileId: string;
  readAt: number;
  pinned: boolean;
  muted: boolean;
  blocked: string[];
  notify: CircleNotify;
};

export type DB = {
  v: 1;
  profile: Profile;
  profiles: Profile[];
  circles: Circle[];
  messages: ChatMessage[];
  notes: Note[];
  polls: Poll[];
  files: CircleFile[];
  lists: ListItem[];
  convs: Conv[];
};

export const MODELS: { id: ModelId; label: string; line: string }[] = [
  { id: "famille", label: "Famille", line: "La maison. Les enfants entrent sans donner de numéro." },
  { id: "association", label: "Association", line: "Une activité, des annonces, des responsables." },
  { id: "evenement", label: "Événement", line: "Le temps du rassemblement, puis le cercle se ferme." },
  { id: "projet", label: "Projet", line: "Un petit groupe, des décisions, des fichiers courts." },
];

export const RETENTIONS: { id: Retention; label: string }[] = [
  { id: "24h", label: "24 heures" },
  { id: "7j", label: "7 jours" },
  { id: "30j", label: "30 jours" },
  { id: "1a", label: "1 an" },
  { id: "permanent", label: "Tant que le cercle existe" },
];

export const REACTIONS: { id: ReactionKey; label: string }[] = [
  { id: "vu", label: "Vu" },
  { id: "oui", label: "Oui" },
  { id: "merci", label: "Merci" },
];

const KEY = "filenymous-talk-v1";
const SEAT = "filenymous-talk-seat";

let mem: DB | null = null;
const subs = new Set<() => void>();

export function uid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function retentionMs(retention: Retention): number | null {
  switch (retention) {
    case "24h": return 86_400_000;
    case "7j": return 7 * 86_400_000;
    case "30j": return 30 * 86_400_000;
    case "1a": return 365 * 86_400_000;
    default: return null;
  }
}

export function modelLabel(id: ModelId): string {
  return MODELS.find((m) => m.id === id)?.label ?? id;
}

export function retentionLabel(id: Retention): string {
  return RETENTIONS.find((r) => r.id === id)?.label ?? id;
}

function emptyReactions(): Record<ReactionKey, string[]> {
  return { vu: [], oui: [], merci: [] };
}

function safeParse(raw: string): DB | null {
  try {
    const data = JSON.parse(raw) as DB;
    if (data?.v !== 1 || !data.profile || !Array.isArray(data.circles)) return null;
    data.profiles ??= [data.profile];
    data.messages ??= [];
    data.notes ??= [];
    data.polls ??= [];
    data.files ??= [];
    data.lists ??= [];
    data.convs ??= [];
    return data;
  } catch {
    return null;
  }
}

const ARCHIVE = "filenymous-talk-archive";
const ARCHIVE_ON = "filenymous-talk-archive-on";

function archiveOn(): boolean {
  try { return localStorage.getItem(ARCHIVE_ON) === "1"; } catch { return false; }
}

function appendArchive(items: unknown[]) {
  if (!items.length) return;
  try {
    const raw = localStorage.getItem(ARCHIVE);
    const prev = raw ? (JSON.parse(raw) as unknown[]) : [];
    localStorage.setItem(ARCHIVE, JSON.stringify([...prev, ...items]));
  } catch {}
}

function fresh(db: DB, now = Date.now()): DB {
  const expiredMsg = db.messages.filter((m) => m.expiresAt && m.expiresAt <= now && m.kind !== "system");
  const expiredFiles = db.files.filter((f) => f.expiresAt && f.expiresAt <= now);
  if (archiveOn()) appendArchive([...expiredMsg, ...expiredFiles.map((f) => ({ ...f, kind: "file" }))]);
  const messages = db.messages.filter((m) => !m.expiresAt || m.expiresAt > now);
  const files = db.files.filter((f) => !f.expiresAt || f.expiresAt > now);
  if (messages.length === db.messages.length && files.length === db.files.length) return db;
  return { ...db, messages, files };
}

export function setArchive(on: boolean) {
  try { localStorage.setItem(ARCHIVE_ON, on ? "1" : "0"); } catch {}
}

export function archiveEnabled(): boolean {
  return archiveOn();
}

export function archiveCount(): number {
  try {
    const raw = localStorage.getItem(ARCHIVE);
    return raw ? (JSON.parse(raw) as unknown[]).length : 0;
  } catch { return 0; }
}

export function downloadArchive() {
  try {
    const raw = localStorage.getItem(ARCHIVE) ?? "[]";
    const blob = new Blob([raw], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "talk-archive.json";
    a.click();
    URL.revokeObjectURL(url);
  } catch {}
}

export function archiveItems(): { id: string; kind: string; body?: string; name?: string; ts: number }[] {
  try {
    const raw = localStorage.getItem(ARCHIVE);
    const items = raw ? (JSON.parse(raw) as { id?: string; kind?: string; body?: string; name?: string; ts?: number }[]) : [];
    return items
      .filter((item) => item.id)
      .map((item) => ({ id: item.id!, kind: item.kind ?? "text", body: item.body, name: item.name, ts: item.ts ?? 0 }));
  } catch {
    return [];
  }
}

export function restoreFromArchive(ids: string[]) {
  if (!ids.length) return;
  try {
    const raw = localStorage.getItem(ARCHIVE);
    const items = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
    const restore = items.filter((item) => ids.includes(item.id) && (item as { kind?: string }).kind !== "file");
    const keep = items.filter((item) => !ids.includes(item.id));
    localStorage.setItem(ARCHIVE, JSON.stringify(keep));
    if (restore.length) {
      update((db) => ({
        ...db,
        messages: [...db.messages, ...restore.map((m) => ({ ...m, expiresAt: null }))],
      }));
    }
  } catch {}
}

export function clearArchive() {
  try { localStorage.removeItem(ARCHIVE); } catch {}
}

function seed(profile: Profile): DB {
  const now = Date.now();
  const circle: Circle = {
    id: "tilleuls",
    name: "Les tilleuls",
    model: "famille",
    blurb: "La maison. Le carton est sur le frigo.",
    retention: "7j",
    invitePolicy: "tous",
    createdAt: now - 3 * 86_400_000,
    closesAt: null,
    inviteSecret: uid() + uid(),
    inviteExp: now + 7 * 86_400_000,
    inviteMax: 12,
    inviteUses: 3,
    example: true,
    members: [
      { id: "claire", name: "Claire", role: "organisateur" },
      { id: "marc", name: "Marc", role: "membre" },
      { id: "ines", name: "Inès", role: "membre" },
    ],
  };
  const exp = now + 7 * 86_400_000;
  const msg = (id: string, authorId: string, authorName: string, body: string, hoursAgo: number): ChatMessage => ({
    id, circleId: circle.id, authorId, authorName, body, ts: now - hoursAgo * 3_600_000,
    reactions: emptyReactions(), transport: "ici", expiresAt: exp, kind: "text",
  });
  return {
    v: 1, profile, profiles: [profile], circles: [circle],
    messages: [
      msg("m1", "claire", "Claire", "Le cercle est ouvert. Les enfants entrent avec le carton du frigo, pas avec un numéro.", 26),
      msg("m2", "marc", "Marc", "Je passe prendre le pain. Qui est là dimanche ?", 6),
      msg("m3", "ines", "Inès", "Dimanche oui. J’ai mis le menu au sondage, et la liste sur le mur.", 2),
    ],
    notes: [{
      id: "n1", circleId: circle.id, authorId: "ines", authorName: "Inès",
      text: "Pain, beurre, une salade. Pas de dessert industriel.",
      ts: now - 2 * 3_600_000, reactions: { vu: ["claire"], oui: [], merci: ["marc"] },
    }],
    polls: [{
      id: "p1", circleId: circle.id, authorId: "ines", question: "Dimanche, qui est là ?",
      kind: "yesno", options: [{ id: "o1", label: "Oui" }, { id: "o2", label: "Non" }],
      votes: { o1: ["marc"], o2: [] }, anonymous: false, allowChange: true, closed: false,
      ts: now - 2 * 3_600_000,
    }],
    files: [],
    lists: [
      { id: "l1", circleId: circle.id, authorId: "ines", authorName: "Inès", text: "Pain", done: false, ts: now - 2 * 3_600_000 },
      { id: "l2", circleId: circle.id, authorId: "ines", authorName: "Inès", text: "Beurre", done: true, ts: now - 2 * 3_600_000 },
      { id: "l3", circleId: circle.id, authorId: "marc", authorName: "Marc", text: "Salade", done: false, ts: now - 1 * 3_600_000 },
    ],
    convs: [],
  };
}

export function ensure(): DB {
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? safeParse(raw) : null;
    const profile = parsed?.profile ?? { id: uid(), name: "Invité" };
    const next = fresh(parsed ?? seed(profile));
    mem = next;
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    const profile = { id: uid(), name: "Invité" };
    mem = seed(profile);
    return mem;
  }
}

function commit(next: DB): DB {
  next.convs ??= [];
  mem = fresh(next);
  try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch {}
  subs.forEach((fn) => fn());
  return mem;
}

export function update(fn: (db: DB) => DB): DB {
  return commit(fn(ensure()));
}

export function subscribe(fn: () => void) {
  subs.add(fn);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    mem = event.newValue ? safeParse(event.newValue) : null;
    fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    subs.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

export function currentProfile(db: DB): Profile {
  try {
    const seat = sessionStorage.getItem(SEAT);
    if (seat) {
      const found = db.profiles.find((p) => p.id === seat);
      if (found) return found;
    }
  } catch {}
  return db.profile;
}

export function isPrimarySeat(): boolean {
  try { return !sessionStorage.getItem(SEAT); } catch { return true; }
}

export function clearSeat() {
  try { sessionStorage.removeItem(SEAT); } catch {}
}

export function inviteUrl(circle: Circle): string {
  const params = new URLSearchParams({
    v: "1", circle: circle.id, invite: circle.inviteSecret,
    exp: String(circle.inviteExp), mode: "circle",
  });
  return `${location.origin}/rejoindre#${params.toString()}`;
}

export function renameMe(name: string) {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  update((db) => {
    const me = currentProfile(db);
    const next = { ...me, name: clean };
    const profiles = db.profiles.map((p) => (p.id === me.id ? next : p));
    const profile = db.profile.id === me.id ? next : db.profile;
    const circles = db.circles.map((c) => ({
      ...c,
      members: c.members.map((m) => (m.id === me.id ? { ...m, name: clean } : m)),
    }));
    return { ...db, profile, profiles: profiles.some((p) => p.id === me.id) ? profiles : [...profiles, next], circles };
  });
}

export function createCircle(input: { name: string; model: ModelId; blurb: string; retention: Retention; invitePolicy: "organisateurs" | "tous" }): string | null {
  const name = input.name.trim().slice(0, 60);
  if (!name) return null;
  const me = currentProfile(ensure());
  const now = Date.now();
  const id = uid();
  const circle: Circle = {
    id, name, model: input.model, blurb: input.blurb.trim().slice(0, 140),
    retention: input.retention, invitePolicy: input.invitePolicy,
    createdAt: now, closesAt: null, inviteSecret: uid() + uid(),
    inviteExp: now + 7 * 86_400_000, inviteMax: 20, inviteUses: 1,
    members: [{ id: me.id, name: me.name, role: "organisateur" }],
  };
  update((db) => ({ ...db, circles: [...db.circles, circle] }));
  return id;
}

export type JoinResult = { ok: true; circleId: string; already?: boolean } | { ok: false; reason: string };

export function joinCircle(circleId: string, secret: string, exp?: number): JoinResult {
  const db = ensure();
  const circle = db.circles.find((c) => c.id === circleId);
  if (!circle) return { ok: false, reason: "notHere" };
  if (circle.inviteSecret !== secret) return { ok: false, reason: "refused" };
  if (exp && exp < Date.now()) return { ok: false, reason: "expired" };
  if (circle.closesAt && circle.closesAt < Date.now()) return { ok: false, reason: "closed" };
  const me = currentProfile(db);
  if (circle.members.some((m) => m.id === me.id)) return { ok: true, circleId, already: true };
  if (circle.inviteUses >= circle.inviteMax) return { ok: false, reason: "usedUp" };
  update((current) => ({
    ...current,
    circles: current.circles.map((c) =>
      c.id === circleId
        ? { ...c, inviteUses: c.inviteUses + 1, members: [...c.members, { id: me.id, name: me.name, role: "membre" }] }
        : c,
    ),
    messages: [...current.messages, {
      id: uid(), circleId, authorId: "system", authorName: "", body: `sys.joined|${me.name}`,
      ts: Date.now(), reactions: emptyReactions(), transport: "ici", expiresAt: null, kind: "system",
    }],
  }));
  return { ok: true, circleId, already: false };
}

export function regenerateInvite(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    circles: db.circles.map((c) => {
      if (c.id !== circleId) return c;
      if (!c.members.some((m) => m.id === me.id && m.role === "organisateur")) return c;
      return { ...c, inviteSecret: uid() + uid(), inviteExp: Date.now() + 7 * 86_400_000, inviteUses: c.members.length };
    }),
  }));
}

let outbound: ((message: ChatMessage, secret: string) => void) | null = null;
let shipOp: ((circleId: string, secret: string, payload: unknown, id: string) => void) | null = null;

export function setOutbound(fn: typeof outbound) { outbound = fn; }
export function setShip(fn: typeof shipOp) { shipOp = fn; }

function relayOp(circleId: string, payload: unknown, id: string) {
  const circle = ensure().circles.find((item) => item.id === circleId);
  if (!circle || circle.allowRelay === false) return;
  shipOp?.(circleId, circle.inviteSecret, payload, id);
}

function mentionIds(body: string, members: Member[]): string[] {
  return members
    .filter((member) => member.name.trim().length > 1)
    .filter((member) => new RegExp(`(^|\\s)@${member.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$|[.,!?])`, "i").test(body))
    .map((member) => member.id);
}

export function sendMessage(circleId: string, body: string, replyTo: string | undefined, direct: boolean) {
  const text = body.trim().slice(0, 2000);
  if (!text) return;
  const db = ensure();
  const circle = db.circles.find((c) => c.id === circleId);
  if (!circle || (circle.closesAt && circle.closesAt < Date.now())) return;
  const me = currentProfile(db);
  if (circle.members.some((member) => member.id === me.id && member.muted)) return;
  const member = circle.members.some((m) => m.id === me.id);
  const span = retentionMs(circle.retention);
  const message: ChatMessage = {
    id: uid(), circleId, authorId: me.id, authorName: me.name, body: text, ts: Date.now(),
    replyTo, reactions: emptyReactions(), transport: direct ? "direct" : "ici",
    expiresAt: span ? Date.now() + span : null, kind: "text",
    mentions: mentionIds(text, circle.members), everyone: /(^|\s)@tous(?=\s|$)/i.test(text),
  };
  update((current) => ({
    ...current,
    circles: member ? current.circles : current.circles.map((c) =>
      c.id === circleId ? { ...c, members: [...c.members, { id: me.id, name: me.name, role: "membre" }] } : c,
    ),
    messages: [...current.messages, message],
  }));
  if (circle.allowRelay !== false) outbound?.(message, circle.inviteSecret);
}

export function sendImage(circleId: string, dataUrl: string, name: string, direct: boolean) {
  if (!dataUrl.startsWith("data:image/") || dataUrl.length > 380_000) return;
  const db = ensure();
  const circle = db.circles.find((item) => item.id === circleId);
  if (!circle || (circle.closesAt && circle.closesAt < Date.now())) return;
  const me = currentProfile(db);
  if (circle.members.some((member) => member.id === me.id && member.muted)) return;
  const span = retentionMs(circle.retention);
  const message: ChatMessage = {
    id: uid(), circleId, authorId: me.id, authorName: me.name, body: name.slice(0, 80) || "image",
    ts: Date.now(), reactions: emptyReactions(), transport: direct ? "direct" : "ici",
    expiresAt: span ? Date.now() + span : null, kind: "image",
    image: { mime: dataUrl.slice(5, dataUrl.indexOf(";")) || "image", dataUrl },
  };
  update((current) => ({ ...current, messages: [...current.messages, message] }));
}

export function sendAudio(circleId: string, dataUrl: string, direct: boolean) {
  if (!dataUrl.startsWith("data:audio/") || dataUrl.length > 380_000) return;
  const db = ensure();
  const circle = db.circles.find((item) => item.id === circleId);
  if (!circle || (circle.closesAt && circle.closesAt < Date.now())) return;
  const me = currentProfile(db);
  if (circle.members.some((member) => member.id === me.id && member.muted)) return;
  const span = retentionMs(circle.retention);
  const message: ChatMessage = {
    id: uid(), circleId, authorId: me.id, authorName: me.name, body: "audio",
    ts: Date.now(), reactions: emptyReactions(), transport: direct ? "direct" : "ici",
    expiresAt: span ? Date.now() + span : null, kind: "audio",
    audio: { mime: dataUrl.slice(5, dataUrl.indexOf(";")) || "audio", dataUrl },
  };
  update((current) => ({ ...current, messages: [...current.messages, message] }));
}

export function sendVideo(circleId: string, dataUrl: string, name: string, direct: boolean) {
  if (!dataUrl.startsWith("data:video/") || dataUrl.length > 380_000) return;
  const db = ensure();
  const circle = db.circles.find((item) => item.id === circleId);
  if (!circle || (circle.closesAt && circle.closesAt < Date.now())) return;
  const me = currentProfile(db);
  if (circle.members.some((member) => member.id === me.id && member.muted)) return;
  const span = retentionMs(circle.retention);
  const message: ChatMessage = {
    id: uid(), circleId, authorId: me.id, authorName: me.name, body: name.trim().slice(0, 80) || "video",
    ts: Date.now(), reactions: emptyReactions(), transport: direct ? "direct" : "ici",
    expiresAt: span ? Date.now() + span : null, kind: "video",
    video: { mime: dataUrl.slice(5, dataUrl.indexOf(";")) || "video", dataUrl },
  };
  update((current) => ({ ...current, messages: [...current.messages, message] }));
}

export function sendLocation(circleId: string, lat: number, lng: number, direct: boolean) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const db = ensure();
  const circle = db.circles.find((item) => item.id === circleId);
  if (!circle || (circle.closesAt && circle.closesAt < Date.now())) return;
  const me = currentProfile(db);
  if (circle.members.some((member) => member.id === me.id && member.muted)) return;
  const span = retentionMs(circle.retention);
  const message: ChatMessage = {
    id: uid(), circleId, authorId: me.id, authorName: me.name, body: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    ts: Date.now(), reactions: emptyReactions(), transport: direct ? "direct" : "ici",
    expiresAt: span ? Date.now() + span : null, kind: "location", location: { lat, lng },
  };
  update((current) => ({ ...current, messages: [...current.messages, message] }));
  if (circle.allowRelay !== false) outbound?.(message, circle.inviteSecret);
}

export function setMemberRole(circleId: string, memberId: string, role: Role) {
  const me = currentProfile(ensure());
  update((db) => {
    const circle = db.circles.find((item) => item.id === circleId);
    if (!circle?.members.some((member) => member.id === me.id && member.role === "organisateur")) return db;
    if (role === "membre" && circle.members.filter((member) => member.role === "organisateur").length === 1 && circle.members.some((member) => member.id === memberId && member.role === "organisateur")) return db;
    return {
      ...db,
      circles: db.circles.map((item) =>
        item.id === circleId ? { ...item, members: item.members.map((member) => (member.id === memberId ? { ...member, role } : member)) } : item,
      ),
    };
  });
}

export function setMemberMuted(circleId: string, memberId: string, muted: boolean) {
  const me = currentProfile(ensure());
  if (memberId === me.id) return;
  update((db) => {
    const circle = db.circles.find((item) => item.id === circleId);
    if (!circle?.members.some((member) => member.id === me.id && member.role === "organisateur")) return db;
    return {
      ...db,
      circles: db.circles.map((item) =>
        item.id === circleId ? { ...item, members: item.members.map((member) => (member.id === memberId ? { ...member, muted } : member)) } : item,
      ),
    };
  });
}

export function toggleStar(id: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    messages: db.messages.map((message) => {
      if (message.id !== id) return message;
      const list = message.starred ?? [];
      return { ...message, starred: list.includes(me.id) ? list.filter((item) => item !== me.id) : [...list, me.id] };
    }),
  }));
}

export function markUnread(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => writeConv(db, { ...convOf(db, circleId, me.id), readAt: 0 }));
}

export function signalCall(circleId: string, kind: string, payload: unknown) {
  const me = currentProfile(ensure());
  const id = uid();
  relayOp(circleId, { t: "call", kind, from: me.id, payload, id }, id);
}

function convOf(db: DB, circleId: string, profileId: string): Conv {
  const found = db.convs.find((c) => c.circleId === circleId && c.profileId === profileId);
  if (!found) return { circleId, profileId, readAt: 0, pinned: false, muted: false, blocked: [], notify: "default" };
  return { ...found, muted: found.muted ?? false, blocked: found.blocked ?? [], notify: found.notify ?? "default" };
}

function writeConv(db: DB, next: Conv): DB {
  return { ...db, convs: [...db.convs.filter((item) => !(item.circleId === next.circleId && item.profileId === next.profileId)), next] };
}

export function markRead(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => writeConv(db, { ...convOf(db, circleId, me.id), readAt: Date.now() }));
}

export function togglePin(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => {
    const current = convOf(db, circleId, me.id);
    return writeConv(db, { ...current, pinned: !current.pinned });
  });
}

export function toggleMute(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => {
    const current = convOf(db, circleId, me.id);
    return writeConv(db, { ...current, muted: !current.muted });
  });
}

export function isPinned(db: DB, circleId: string, profileId: string) {
  return convOf(db, circleId, profileId).pinned;
}

export function isMuted(db: DB, circleId: string, profileId: string) {
  return convOf(db, circleId, profileId).muted;
}

export function blockedIds(db: DB, circleId: string, profileId: string) {
  return convOf(db, circleId, profileId).blocked;
}

export function circleNotify(db: DB, circleId: string, profileId: string): CircleNotify {
  return convOf(db, circleId, profileId).notify;
}

export function setCircleNotify(circleId: string, notify: CircleNotify) {
  const me = currentProfile(ensure());
  update((db) => writeConv(db, { ...convOf(db, circleId, me.id), notify }));
}

export function toggleBlock(circleId: string, memberId: string) {
  const me = currentProfile(ensure());
  update((db) => {
    const current = convOf(db, circleId, me.id);
    const blocked = current.blocked.includes(memberId) ? current.blocked.filter((id) => id !== memberId) : [...current.blocked, memberId];
    return writeConv(db, { ...current, blocked });
  });
}

export function unreadCount(db: DB, circleId: string, profileId: string) {
  const readAt = convOf(db, circleId, profileId).readAt;
  return db.messages.filter((m) => m.circleId === circleId && m.kind === "text" && !m.recalled && m.authorId !== profileId && m.ts > readAt).length;
}

export function roleIn(circle: Circle, profileId: string): Role | null {
  return circle.members.find((m) => m.id === profileId)?.role ?? null;
}

export function openOtherSeat(circle: Circle) {
  const id = uid();
  sessionStorage.setItem(SEAT, id);
  window.open(inviteUrl(circle), "_blank");
}

export function setNotice(circleId: string, text: string) {
  const clean = text.trim().slice(0, 280);
  update((db) => ({ ...db, circles: db.circles.map((c) => (c.id === circleId ? { ...c, notice: clean } : c)) }));
}

export function setRetention(circleId: string, retention: Retention) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    circles: db.circles.map((c) => {
      if (c.id !== circleId) return c;
      if (!c.members.some((m) => m.id === me.id && m.role === "organisateur")) return c;
      return { ...c, retention };
    }),
  }));
}

export function setAllowRelay(circleId: string, allow: boolean) {
  update((db) => ({ ...db, circles: db.circles.map((c) => (c.id === circleId ? { ...c, allowRelay: allow } : c)) }));
}

export function leaveCircle(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    circles: db.circles.map((c) => (c.id === circleId ? { ...c, members: c.members.filter((m) => m.id !== me.id) } : c)),
  }));
}

export function closeCircle(circleId: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    circles: db.circles.map((c) => {
      if (c.id !== circleId) return c;
      if (!c.members.some((m) => m.id === me.id && m.role === "organisateur")) return c;
      return { ...c, closesAt: Date.now() };
    }),
  }));
}

export function removeMember(circleId: string, memberId: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    circles: db.circles.map((c) => {
      if (c.id !== circleId) return c;
      if (!c.members.some((m) => m.id === me.id && m.role === "organisateur")) return c;
      return { ...c, members: c.members.filter((m) => m.id !== memberId) };
    }),
  }));
}

export function reactTo(kind: "message" | "note", id: string, reaction: ReactionKey) {
  const me = currentProfile(ensure());
  update((db) => {
    if (kind === "message") {
      return {
        ...db,
        messages: db.messages.map((m) => {
          if (m.id !== id) return m;
          const list = m.reactions[reaction] ?? [];
          const next = list.includes(me.id) ? list.filter((x) => x !== me.id) : [...list, me.id];
          return { ...m, reactions: { ...m.reactions, [reaction]: next } };
        }),
      };
    }
    return {
      ...db,
      notes: db.notes.map((n) => {
        if (n.id !== id) return n;
        const list = n.reactions[reaction] ?? [];
        const next = list.includes(me.id) ? list.filter((x) => x !== me.id) : [...list, me.id];
        return { ...n, reactions: { ...n.reactions, [reaction]: next } };
      }),
    };
  });
}

export function recallMessage(id: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    messages: db.messages.map((m) => (m.id === id && m.authorId === me.id && Date.now() - m.ts < 2 * 60 * 1000 ? { ...m, recalled: true, body: "", mentions: [] } : m)),
  }));
}

export function editMessage(id: string, body: string) {
  const text = body.trim().slice(0, 2000);
  if (!text) return;
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    messages: db.messages.map((m) => (m.id === id && m.authorId === me.id ? { ...m, body: text, editedAt: Date.now() } : m)),
  }));
}

export function eraseMessage(id: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    messages: db.messages.filter((m) => {
      if (m.id !== id) return true;
      const circle = db.circles.find((c) => c.id === m.circleId);
      const isOrg = circle?.members.some((member) => member.id === me.id && member.role === "organisateur");
      return m.authorId !== me.id && !isOrg;
    }),
  }));
}

export function forwardMessage(id: string, toCircleId: string) {
  const db = ensure();
  const source = db.messages.find((m) => m.id === id);
  if (!source || source.recalled) return;
  const me = currentProfile(db);
  const span = retentionMs(db.circles.find((c) => c.id === toCircleId)?.retention ?? "7j");
  const message: ChatMessage = {
    ...source, id: uid(), circleId: toCircleId, authorId: me.id, authorName: me.name,
    ts: Date.now(), reactions: emptyReactions(), transport: "ici",
    expiresAt: span ? Date.now() + span : null, forwardedFrom: source.authorName, replyTo: undefined,
  };
  update((current) => ({ ...current, messages: [...current.messages, message] }));
}

export function clearHistory(circleId: string) {
  update((db) => ({ ...db, messages: db.messages.filter((m) => m.circleId !== circleId || m.kind === "system") }));
}

export function readersHere(db: DB, message: ChatMessage, meId: string): string[] {
  return db.convs
    .filter((c) => c.circleId === message.circleId && c.readAt >= message.ts && c.profileId !== meId)
    .map((c) => db.profiles.find((p) => p.id === c.profileId)?.name ?? "")
    .filter(Boolean);
}

export function addNote(circleId: string, text: string) {
  const clean = text.trim().slice(0, 500);
  if (!clean) return;
  const me = currentProfile(ensure());
  const note: Note = { id: uid(), circleId, authorId: me.id, authorName: me.name, text: clean, ts: Date.now(), reactions: emptyReactions() };
  update((db) => ({ ...db, notes: [...db.notes, note] }));
}

export function removeNote(id: string) {
  const me = currentProfile(ensure());
  update((db) => ({ ...db, notes: db.notes.filter((n) => n.id !== id || (n.authorId !== me.id && !db.circles.find((c) => c.id === n.circleId)?.members.some((m) => m.id === me.id && m.role === "organisateur"))) }));
}

export function createPoll(input: { circleId: string; question: string; kind: PollKind; options: string[]; anonymous: boolean; allowChange: boolean }) {
  const question = input.question.trim().slice(0, 200);
  if (!question) return;
  const me = currentProfile(ensure());
  const poll: Poll = {
    id: uid(), circleId: input.circleId, authorId: me.id, question, kind: input.kind,
    options: input.options.map((label) => ({ id: uid(), label: label.trim().slice(0, 80) })).filter((o) => o.label),
    votes: {}, anonymous: input.anonymous, allowChange: input.allowChange, closed: false, ts: Date.now(),
  };
  update((db) => ({ ...db, polls: [...db.polls, poll] }));
}

export function closePoll(id: string) {
  update((db) => ({ ...db, polls: db.polls.map((p) => (p.id === id ? { ...p, closed: true } : p)) }));
}

export function vote(pollId: string, optionId: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    polls: db.polls.map((p) => {
      if (p.id !== pollId || p.closed) return p;
      const already = Object.values(p.votes).some((ids) => ids.includes(me.id));
      if (already && !p.allowChange) return p;
      const votes = { ...p.votes };
      for (const key of Object.keys(votes)) votes[key] = votes[key].filter((id) => id !== me.id);
      votes[optionId] = [...(votes[optionId] ?? []), me.id];
      return { ...p, votes };
    }),
  }));
}

export function addFile(circleId: string, file: File, dataUrl: string): string | null {
  if (dataUrl.length > 380_000) return "tooBig";
  const me = currentProfile(ensure());
  const span = retentionMs(ensure().circles.find((c) => c.id === circleId)?.retention ?? "7j");
  const item: CircleFile = {
    id: uid(), circleId, authorId: me.id, authorName: me.name, name: file.name.slice(0, 80),
    size: file.size, mime: file.type, ts: Date.now(), expiresAt: span ? Date.now() + span : null, dataUrl,
  };
  update((db) => ({ ...db, files: [...db.files, item] }));
  return null;
}

export function removeFile(id: string) {
  const me = currentProfile(ensure());
  update((db) => ({ ...db, files: db.files.filter((f) => f.id !== id || (f.authorId !== me.id && !db.circles.find((c) => c.id === f.circleId)?.members.some((m) => m.id === me.id && m.role === "organisateur"))) }));
}

export function addListItem(circleId: string, text: string) {
  const clean = text.trim().slice(0, 120);
  if (!clean) return;
  const me = currentProfile(ensure());
  const item: ListItem = { id: uid(), circleId, authorId: me.id, authorName: me.name, text: clean, done: false, ts: Date.now() };
  update((db) => ({ ...db, lists: [...(db.lists ?? []), item] }));
}

export function toggleListItem(id: string) {
  update((db) => ({ ...db, lists: (db.lists ?? []).map((item) => (item.id === id ? { ...item, done: !item.done } : item)) }));
}

export function removeListItem(id: string) {
  const me = currentProfile(ensure());
  update((db) => ({
    ...db,
    lists: (db.lists ?? []).filter((item) => item.id !== id || (item.authorId !== me.id && !db.circles.find((c) => c.id === item.circleId)?.members.some((m) => m.id === me.id && m.role === "organisateur"))),
  }));
}

export function formatBytes(size: number, _locale?: string): string {
  if (size < 1024) return `${size} o`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} Ko`;
  return `${(size / 1024 / 1024).toFixed(1)} Mo`;
}

export function formatTime(ts: number, locale: string): string {
  try { return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(new Date(ts)); } catch { return ""; }
}

export function formatDay(ts: number, locale: string): string {
  try { return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(ts)); } catch { return ""; }
}

export function snapshot(): DB {
  return ensure();
}

export function replaceDb(next: DB) {
  commit(next);
}

export function purgeMedia() {
  update((db) => ({
    ...db,
    messages: db.messages.map((m) => {
      if (m.kind === "image" && m.image) return { ...m, image: undefined, body: m.body || "image" };
      if (m.kind === "audio" && m.audio) return { ...m, audio: undefined, body: "audio" };
      if (m.kind === "video" && m.video) return { ...m, video: undefined, body: m.body || "video" };
      return m;
    }),
    files: db.files.map((f) => ({ ...f, dataUrl: "" })),
  }));
}

export function cacheSize(db: DB): { total: number; media: number } {
  let media = 0;
  for (const m of db.messages) {
    media += m.image?.dataUrl.length ?? 0;
    media += m.audio?.dataUrl.length ?? 0;
    media += m.video?.dataUrl.length ?? 0;
  }
  for (const f of db.files) media += f.dataUrl.length;
  try {
    const raw = localStorage.getItem("filenymous-talk-v1") ?? "";
    return { total: new Blob([raw]).size, media };
  } catch {
    return { total: 0, media };
  }
}

export function wipeDevice() {
  try { localStorage.removeItem(KEY); sessionStorage.removeItem(SEAT); } catch {}
  mem = null;
}

export function adoptSeat(id: string, name?: string) {
  try { sessionStorage.setItem(SEAT, id); } catch {}
  if (name) {
    update((db) => {
      const exists = db.profiles.find((p) => p.id === id);
      if (exists) return db;
      return { ...db, profiles: [...db.profiles, { id, name }] };
    });
  }
}

export function applyRelay(circleId: string, plain: unknown) {
  if (!plain || typeof plain !== "object") return;
  const data = plain as Record<string, unknown>;
  const tag = data.t;
  if (tag === "call" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("filenymous-call", { detail: { circleId, kind: data.kind, from: data.from, payload: data.payload } }));
    return;
  }
  if (typeof data.id === "string" && typeof data.authorId === "string" && typeof data.body === "string" && typeof data.authorName === "string") {
    const db = ensure();
    if (db.messages.some((m) => m.id === data.id)) return;
    const circle = db.circles.find((c) => c.id === circleId);
    if (!circle || circle.allowRelay === false) return;
    const span = retentionMs(circle.retention);
    const message: ChatMessage = {
      id: data.id as string, circleId, authorId: data.authorId as string, authorName: (data.authorName as string).slice(0, 40),
      body: (data.body as string).trim().slice(0, 2000), ts: typeof data.ts === "number" ? data.ts : Date.now(),
      replyTo: typeof data.replyTo === "string" ? data.replyTo : undefined,
      mentions: Array.isArray(data.mentions) ? (data.mentions as string[]).filter((id) => typeof id === "string") : undefined,
      everyone: data.everyone === true,
      forwardedFrom: typeof data.forwardedFrom === "string" ? data.forwardedFrom : undefined,
      reactions: emptyReactions(), transport: "relais", expiresAt: span ? (typeof data.ts === "number" ? data.ts : Date.now()) + span : null,
      kind: data.kind === "location" ? "location" : "text",
      location: data.location && typeof data.location === "object" ? { lat: Number((data.location as { lat?: number }).lat), lng: Number((data.location as { lng?: number }).lng) } : undefined,
    };
    update((current) => (current.messages.some((m) => m.id === message.id) ? current : { ...current, messages: [...current.messages, message] }));
  }
}
