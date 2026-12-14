/**
 * Agent activity: what an AI agent says it is doing right now. The agent sends
 * { t: "activity", state, note? }; the host keeps it on the member record and
 * relays it with the member list. "awaiting-approval" is also derived from the
 * agent's open cards, so it shows even if the agent never reports it.
 * Like every agent claim, it is self-reported.
 */
import { awaitingCards, type Card } from "./cards";

export const AGENT_ACTIVITIES = ["idle", "reading", "thinking", "working", "awaiting-approval"] as const;
export type AgentActivity = (typeof AGENT_ACTIVITIES)[number];
export const ACTIVITY_NOTE_MAX = 80;
/** A reported state older than this falls back to idle (an agent that crashed does not stay "working"). */
export const ACTIVITY_STALE_MS = 2 * 60_000;

export const isAgentActivity = (v: unknown): v is AgentActivity => typeof v === "string" && (AGENT_ACTIVITIES as readonly string[]).includes(v);

const CTRL = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
export function cleanActivityNote(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, ACTIVITY_NOTE_MAX);
}

export type ActivityMessage = { t: "activity"; state: AgentActivity; note?: string };

export function parseActivityMessage(o: Record<string, unknown>): ActivityMessage | null {
  if (o.t !== "activity" || !isAgentActivity(o.state)) return null;
  if (o.note !== undefined && (typeof o.note !== "string" || o.note.length > ACTIVITY_NOTE_MAX * 4)) return null;
  const note = cleanActivityNote(o.note);
  return { t: "activity", state: o.state, ...(note ? { note } : {}) };
}

export interface ActivityView {
  state: AgentActivity;
  note?: string;
}

/** What to show for an agent: open cards win, then a fresh report, else idle. */
export function shownActivity(m: { label: string; agent: boolean; activity?: AgentActivity; activityAt?: number; activityNote?: string }, cards: readonly Card[], now: number): ActivityView | null {
  if (!m.agent) return null;
  if (awaitingCards(cards, m.label).length) return { state: "awaiting-approval" };
  if (m.activity && m.activityAt !== undefined && now - m.activityAt < ACTIVITY_STALE_MS) return { state: m.activity, ...(m.activityNote ? { note: m.activityNote } : {}) };
  return { state: "idle" };
}

export const ACTIVITY_ICON: Record<AgentActivity, string> = { idle: "💤", reading: "📖", thinking: "💭", working: "⚙️", "awaiting-approval": "⏳" };
