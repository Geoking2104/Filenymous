/**
 * Interactive AI cards: structured requests an agent (or a human) puts in
 * front of the humans of the wall, each needing an explicit human click.
 *
 *  - proposal: an idea or plan → Approve / Reject
 *  - vote:     a question with 2–6 options → humans vote, a human closes it
 *  - result:   a draft (summary, answer…) → humans may edit it, then Accept / Reject
 *  - action:   something the agent wants to DO (send, commit, delete…) → Validate / Refuse
 *
 * The host is authoritative (like tasks and notes): peers send card-new /
 * card-act, the host applies the rules below and relays the card. AGENTS CAN
 * NEVER ACT ON A CARD (no approve, vote, edit or close), so every decision is
 * a human's click. Filenymous does not execute actions: the agent's own
 * runtime reads the decision and acts (or not) on its side.
 */
export const CARD_KINDS = ["proposal", "vote", "result", "action"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export type CardStatus = "open" | "approved" | "rejected" | "closed";
export type CardAct = "approve" | "reject" | "vote" | "edit" | "close";

export interface Card {
  id: string;
  kind: CardKind;
  /** Author label (agent or human). */
  by: string;
  at: number;
  title: string;
  body: string;
  /** Vote cards only. */
  options?: string[];
  /** votes[i] = labels of the humans who picked option i (single choice). */
  votes?: string[][];
  status: CardStatus;
  decidedBy?: string;
  decidedAt?: number;
  /** Last human edit of a result card. */
  editedBy?: string;
  editedAt?: number;
  v: number;
}

export type CardRequest =
  | { t: "card-new"; kind: CardKind; title: string; body: string; options?: string[] }
  | { t: "card-act"; id: string; act: CardAct; option?: number; text?: string };
export type CardUpdate = { t: "card"; card: Card } | { t: "card-gone"; id: string };

export const CARD_TITLE_MAX = 200;
export const CARD_BODY_MAX = 4000;
export const CARD_OPTIONS_MIN = 2;
export const CARD_OPTIONS_MAX = 6;
export const CARD_OPTION_MAX = 120;
export const MAX_CARDS = 100;

export type CardError = "agent-forbidden" | "not-found" | "closed" | "bad-request" | "too-many" | "empty";

const LABEL_RE = /^(host|peer:\d{1,6})$/;
const CARD_ID_RE = /^c-[0-9a-f]{16}$/;
const ACTS: readonly string[] = ["approve", "reject", "vote", "edit", "close"];
const CTRL = /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const clean = (v: string, max: number) => v.replace(/\r\n?/g, "\n").replace(CTRL, "").trim().slice(0, max);
const int = (v: unknown, min = 0) => Number.isSafeInteger(v) && (v as number) >= min;
const isLabel = (v: unknown): v is string => typeof v === "string" && LABEL_RE.test(v);
export const isCardId = (v: unknown): v is string => typeof v === "string" && CARD_ID_RE.test(v);
export const isCardKind = (v: unknown): v is CardKind => typeof v === "string" && (CARD_KINDS as readonly string[]).includes(v);

function cleanOptions(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length < CARD_OPTIONS_MIN || v.length > CARD_OPTIONS_MAX) return null;
  const out = v.map((x) => (typeof x === "string" && x.length <= CARD_OPTION_MAX * 2 ? clean(x, CARD_OPTION_MAX) : ""));
  return out.every(Boolean) ? out : null;
}

export function cleanCard(v: unknown): Card | null {
  const o = v as Record<string, unknown>;
  if (!o || typeof o !== "object" || !isCardId(o.id) || !isCardKind(o.kind) || !isLabel(o.by) || !int(o.at) || !int(o.v, 1)) return null;
  if (typeof o.title !== "string" || o.title.length > CARD_TITLE_MAX * 2 || typeof o.body !== "string" || o.body.length > CARD_BODY_MAX * 2) return null;
  if (o.status !== "open" && o.status !== "approved" && o.status !== "rejected" && o.status !== "closed") return null;
  const title = clean(o.title, CARD_TITLE_MAX);
  if (!title) return null;
  const card: Card = { id: o.id, kind: o.kind, by: o.by, at: o.at as number, title, body: clean(o.body, CARD_BODY_MAX), status: o.status, v: o.v as number };
  if (o.kind === "vote") {
    const options = cleanOptions(o.options);
    if (!options || !Array.isArray(o.votes) || o.votes.length !== options.length) return null;
    for (const w of o.votes) if (!Array.isArray(w) || w.length > 64 || !w.every(isLabel)) return null;
    card.options = options;
    card.votes = (o.votes as string[][]).map((w) => [...w]);
  }
  if (o.decidedBy !== undefined) {
    if (!isLabel(o.decidedBy) || !int(o.decidedAt)) return null;
    card.decidedBy = o.decidedBy;
    card.decidedAt = o.decidedAt as number;
  }
  if (o.editedBy !== undefined) {
    if (!isLabel(o.editedBy) || !int(o.editedAt)) return null;
    card.editedBy = o.editedBy;
    card.editedAt = o.editedAt as number;
  }
  return card;
}

export function parseCardMessage(o: Record<string, unknown>): CardRequest | CardUpdate | null {
  switch (o.t) {
    case "card-new": {
      if (!isCardKind(o.kind) || typeof o.title !== "string" || o.title.length > CARD_TITLE_MAX * 2) return null;
      if (o.body !== undefined && (typeof o.body !== "string" || o.body.length > CARD_BODY_MAX * 2)) return null;
      const title = clean(o.title, CARD_TITLE_MAX);
      if (!title) return null;
      const body = typeof o.body === "string" ? clean(o.body, CARD_BODY_MAX) : "";
      if (o.kind === "vote") {
        const options = cleanOptions(o.options);
        return options ? { t: "card-new", kind: "vote", title, body, options } : null;
      }
      return o.options === undefined ? { t: "card-new", kind: o.kind, title, body } : null;
    }
    case "card-act": {
      if (!isCardId(o.id) || typeof o.act !== "string" || !ACTS.includes(o.act)) return null;
      const act = o.act as CardAct;
      if (act === "vote") return int(o.option) && (o.option as number) < CARD_OPTIONS_MAX ? { t: "card-act", id: o.id, act, option: o.option as number } : null;
      if (act === "edit") return typeof o.text === "string" && o.text.length <= CARD_BODY_MAX * 2 ? { t: "card-act", id: o.id, act, text: o.text } : null;
      return { t: "card-act", id: o.id, act };
    }
    case "card": {
      const card = cleanCard(o.card);
      return card ? { t: "card", card } : null;
    }
    case "card-gone":
      return isCardId(o.id) ? { t: "card-gone", id: o.id } : null;
    default:
      return null;
  }
}

export function newCardId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return "c-" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Status a decision act leads to, per kind. */
function decide(kind: CardKind, act: CardAct): CardStatus | null {
  if (act === "approve") return kind === "vote" ? null : "approved";
  if (act === "reject") return kind === "vote" ? null : "rejected";
  if (act === "close") return kind === "vote" ? "closed" : null;
  return null;
}

/** Host-side store of the cards. */
export class CardBoard {
  private cards = new Map<string, Card>();
  private v = 0;

  constructor(private newId: () => string = newCardId) {}

  list(): Card[] {
    const open = (c: Card) => (c.status === "open" ? 0 : 1);
    return [...this.cards.values()].sort((a, b) => open(a) - open(b) || a.at - b.at);
  }

  get(id: string): Card | undefined {
    return this.cards.get(id);
  }

  create(by: string, kind: CardKind, title: string, body: string, options?: string[], now = Date.now()): Card | CardError {
    if (this.cards.size >= MAX_CARDS) return "too-many";
    const t = clean(title, CARD_TITLE_MAX);
    if (!t) return "empty";
    const card: Card = { id: this.newId(), kind, by, at: now, title: t, body: clean(body, CARD_BODY_MAX), status: "open", v: ++this.v };
    if (kind === "vote") {
      const opts = cleanOptions(options);
      if (!opts) return "bad-request";
      card.options = opts;
      card.votes = opts.map(() => []);
    }
    this.cards.set(card.id, card);
    return card;
  }

  /**
   * A participant acts on a card. isHuman must be false for AI agents: they
   * may create cards but never decide, vote, edit or close one.
   */
  act(by: string, isHuman: boolean, id: string, act: CardAct, arg: { option?: number; text?: string } = {}, now = Date.now()): Card | CardError {
    if (!isHuman) return "agent-forbidden";
    const cur = this.cards.get(id);
    if (!cur) return "not-found";
    if (cur.status !== "open") return "closed";
    const next: Card = { ...cur };
    if (act === "vote") {
      if (cur.kind !== "vote" || !cur.votes || arg.option === undefined || arg.option >= cur.votes.length) return "bad-request";
      const pick = arg.option;
      const had = cur.votes[pick]!.includes(by);
      next.votes = cur.votes.map((w, i) => {
        const rest = w.filter((l) => l !== by);
        return i === pick && !had ? [...rest, by] : rest;
      });
    } else if (act === "edit") {
      if (cur.kind !== "result" || arg.text === undefined) return "bad-request";
      const text = clean(arg.text, CARD_BODY_MAX);
      if (!text) return "empty";
      next.body = text;
      next.editedBy = by;
      next.editedAt = now;
    } else {
      const status = decide(cur.kind, act);
      if (!status) return "bad-request";
      next.status = status;
      next.decidedBy = by;
      next.decidedAt = now;
    }
    next.v = ++this.v;
    this.cards.set(id, next);
    return next;
  }

  remove(id: string) {
    this.cards.delete(id);
  }
}

/** Open cards by this author that wait for a human decision (the agent shows "awaiting approval"). */
export function awaitingCards(cards: readonly Card[], label: string): Card[] {
  return cards.filter((c) => c.by === label && c.status === "open" && c.kind !== "vote");
}
