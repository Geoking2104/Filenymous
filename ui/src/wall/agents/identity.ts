/**
 * Agent ownership: every AI agent of a wall can say which model it runs and
 * whose agent it is, shown as « Claude · Geoffroy's agent ». The agent
 * declares both in its sealed profile (self-declared, like the "AI" badge);
 * a browser host confirms or corrects the owner when it approves the agent,
 * and the UI says which of the two it is. Nothing is verified cryptographically.
 */
import { AGENT_ROLES, type AgentRole } from "./catalog";

export const MAX_MODEL = 32;
export const MAX_OWNER = 32;

const CTRL = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

/** Model / owner names: no control or bidi characters, single spaces, ≤ 32 chars. */
export function cleanIdentityField(raw: unknown, max = MAX_MODEL): string {
  if (typeof raw !== "string") return "";
  return raw.replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

export const isAgentRole = (v: unknown): v is AgentRole => typeof v === "string" && (AGENT_ROLES as readonly string[]).includes(v);

export interface AgentIdentity {
  /** Model or product the agent runs ("Claude", "GPT-4o", "Mistral"…), self-declared. */
  model?: string;
  /** Human the agent works for, self-declared or confirmed by the host. */
  owner?: string;
  /** The host confirmed (or set) the owner when approving the agent. */
  ownerConfirmed?: boolean;
  /** Specialisation picked from the agent catalog (research, development, documents). */
  role?: AgentRole;
}

/** Validated identity fields of a profile / member record (unknown or empty fields dropped). */
export function cleanIdentity(o: Record<string, unknown>): AgentIdentity {
  const model = cleanIdentityField(o.model, MAX_MODEL);
  const owner = cleanIdentityField(o.owner, MAX_OWNER);
  return {
    ...(model ? { model } : {}),
    ...(owner ? { owner } : {}),
    ...(owner && o.ownerConfirmed === true ? { ownerConfirmed: true } : {}),
    ...(isAgentRole(o.role) ? { role: o.role } : {}),
  };
}

/**
 * « Claude · Geoffroy's agent » / « Claude · agent de Geoffroy ». Humans keep
 * their name. Without a model the agent's display name stands in for it;
 * without an owner only the model (or name) is shown.
 */
export function agentTitle(m: { name: string; agent: boolean } & AgentIdentity, lang: string): string {
  if (!m.agent) return m.name;
  const model = m.model || m.name;
  if (!m.owner) return model;
  return lang.startsWith("en") ? model + " · " + m.owner + "'s agent" : model + " · agent de " + m.owner;
}
