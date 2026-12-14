/**
 * Intelligent routing (local): decides which AI agent an implicit follow-up
 * ("and for 2027?", "peux-tu détailler ?") is addressed to, on this device,
 * without any network call. The result is only a SUGGESTION shown in the
 * composer; the sender sees it and can dismiss it before sending. When kept,
 * the message carries { to } and the host adds the agent to the mentions (so
 * an agent in limited view receives it).
 *
 * Two implementations behind one interface:
 *  - HeuristicRouter (default): replies, names, recency and follow-up cues
 *    in French and English, plus the catalog role keywords;
 *  - SemanticRouter (optional): ranks the agents' recent messages and roles
 *    against the text with the wall's on-device embedding model (the same
 *    self-hosted MiniLM as wall search, only on the host tab once the host has
 *    turned it on).
 * Nothing is routed while human-only mode is on, and entries tagged
 * human-only never feed the decision.
 */
import type { SemanticRanker } from "../wallsearch";
import { agentContext } from "./humanOnly";
import { catalogEntry, type AgentRole } from "./catalog";

export interface RouteAgent {
  label: string;
  name: string;
  model?: string;
  role?: AgentRole;
}

export interface RoutePost {
  id: string;
  by: string;
  at: number;
  text?: string;
  mentions?: string[];
  replyTo?: string;
  ho?: boolean;
}

export interface RouteInput {
  text: string;
  /** Sender's label. */
  self: string;
  replyTo?: string;
  posts: readonly RoutePost[];
  agents: readonly RouteAgent[];
  humanOnly: boolean;
  now: number;
}

export type RouteReason = "reply" | "name" | "follow-up" | "role" | "semantic";

export interface RouteDecision {
  to: string;
  reason: RouteReason;
  /** 0..1 */
  confidence: number;
}

export interface FollowUpRouter {
  route(input: RouteInput): Promise<RouteDecision | null>;
}

/** Below this the UI shows nothing. */
export const ROUTE_MIN_CONFIDENCE = 0.6;
/** A follow-up must come soon after the agent spoke. */
export const FOLLOW_UP_WINDOW_MS = 10 * 60_000;

const CUES = [
  // English
  "and", "also", "what about", "how about", "then", "ok", "okay", "thanks", "can you", "could you", "would you", "please", "now", "why", "how", "it", "that", "this", "those", "more", "again", "another", "same", "go on", "continue", "elaborate", "expand", "shorter", "longer", "instead",
  // French
  "et", "aussi", "et si", "alors", "ok", "d'accord", "merci", "peux-tu", "pourrais-tu", "tu peux", "maintenant", "pourquoi", "comment", "ça", "ca", "cela", "celui", "celle", "encore", "plus", "pareil", "même", "continue", "détaille", "développe", "précise", "plutôt", "sinon",
];

const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[’]/g, "'").trim();
const words = (s: string) => norm(s).split(/[^\p{L}\p{N}'-]+/u).filter(Boolean);

/** Whether a message reads like a continuation of the previous exchange. */
export function looksLikeFollowUp(text: string): boolean {
  const t = norm(text);
  if (!t) return false;
  if (t.length <= 80 && /\?\s*$/.test(t)) return true;
  return CUES.some((c) => t === c || t.startsWith(c + " ") || t.startsWith(c + ",") || t.startsWith(c + "?"));
}

function explicitMention(text: string, agents: readonly RouteAgent[]): boolean {
  return /(^|\s)@\S/.test(text) && agents.some((a) => norm(text).includes("@" + norm(a.name)));
}

/** "Claude, …" / "Research: …" at the start of the message. */
function addressedByName(text: string, agents: readonly RouteAgent[]): RouteAgent | null {
  const t = norm(text);
  const hits = agents.filter((a) => [a.name, a.model].filter(Boolean).some((n) => {
    const k = norm(n!);
    return k.length >= 2 && (t.startsWith(k + ",") || t.startsWith(k + ":") || t.startsWith(k + " ") || t.startsWith("hey " + k) || t.startsWith("dis " + k));
  }));
  return hits.length === 1 ? hits[0]! : null;
}

export class HeuristicRouter implements FollowUpRouter {
  async route(input: RouteInput): Promise<RouteDecision | null> {
    return routeHeuristic(input);
  }
}

/** Synchronous core of HeuristicRouter (exported for tests and the UI). */
export function routeHeuristic(input: RouteInput): RouteDecision | null {
  const { text, agents, self } = input;
  if (input.humanOnly || !agents.length || !text.trim()) return null;
  // An explicit @mention already reaches the agent: nothing to infer.
  if (explicitMention(text, agents)) return null;
  const isAgent = (l: string) => agents.some((a) => a.label === l);
  const posts = agentContext(input.posts, { active: false });

  if (input.replyTo) {
    const parent = posts.find((p) => p.id === input.replyTo);
    if (parent && isAgent(parent.by)) return { to: parent.by, reason: "reply", confidence: 1 };
    if (parent) return null;
  }

  const named = addressedByName(text, agents);
  if (named) return { to: named.label, reason: "name", confidence: 0.9 };

  // Follow-up: the last message from someone else is an agent's, recent, and
  // it answered or addressed the sender (or the sender spoke right before).
  const recent = [...posts].sort((a, b) => a.at - b.at);
  const lastOther = [...recent].reverse().find((p) => p.by !== self);
  if (lastOther && isAgent(lastOther.by) && input.now - lastOther.at <= FOLLOW_UP_WINDOW_MS && looksLikeFollowUp(text)) {
    const mine = recent.filter((p) => p.by === self);
    const lastMine = mine[mine.length - 1];
    const answeredMe = !!lastOther.mentions?.includes(self) || (!!lastOther.replyTo && mine.some((p) => p.id === lastOther.replyTo)) || (!!lastMine && lastMine.at <= lastOther.at && lastOther.at - lastMine.at <= FOLLOW_UP_WINDOW_MS);
    return { to: lastOther.by, reason: "follow-up", confidence: answeredMe ? 0.8 : 0.65 };
  }

  // Role keywords from the catalog: only when exactly one agent matches.
  const w = new Set(words(text));
  const byRole = agents.filter((a) => {
    const e = catalogEntry(a.role);
    return !!e && e.keywords.some((k) => w.has(k));
  });
  if (byRole.length === 1) return { to: byRole[0]!.label, reason: "role", confidence: 0.6 };
  return null;
}

/**
 * Optional on-device model: scores the text against each agent's profile
 * (role summary) and its last messages with a SemanticRanker. Used only as a
 * fallback after the heuristics, and only above a similarity threshold.
 */
export class SemanticRouter implements FollowUpRouter {
  constructor(private readonly ranker: SemanticRanker, private readonly threshold = 0.45) {}

  async route(input: RouteInput): Promise<RouteDecision | null> {
    if (input.humanOnly || !input.agents.length || !input.text.trim()) return null;
    const posts = agentContext(input.posts, { active: false });
    const docs = input.agents.map((a) => {
      const own = posts.filter((p) => p.by === a.label && p.text).slice(-5).map((p) => p.text!);
      const role = catalogEntry(a.role);
      return { id: a.label, kind: "msg" as const, by: a.label, at: 0, text: [a.name, a.model, role?.summary.en, role?.summary.fr, ...own].filter(Boolean).join("\n") };
    });
    const scores = await this.ranker.scores(input.text, docs);
    if (!scores || scores.length !== docs.length) return null;
    let best = -1;
    scores.forEach((s, i) => {
      if (best < 0 || s > scores[best]!) best = i;
    });
    if (best < 0) return null;
    const second = Math.max(-1, ...scores.filter((_, i) => i !== best));
    const top = scores[best]!;
    // Needs a clear winner, not just the least bad.
    if (top < this.threshold || top - second < 0.05) return null;
    return { to: input.agents[best]!.label, reason: "semantic", confidence: Math.min(0.75, top) };
  }
}

/** First router that decides wins (e.g. heuristics, then the local model). */
export class ChainRouter implements FollowUpRouter {
  constructor(private readonly routers: readonly FollowUpRouter[]) {}
  async route(input: RouteInput): Promise<RouteDecision | null> {
    for (const r of this.routers) {
      const d = await r.route(input).catch(() => null);
      if (d && d.confidence >= ROUTE_MIN_CONFIDENCE) return d;
    }
    return null;
  }
}
