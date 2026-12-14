/**
 * Human-only mode: the host temporarily excludes every AI agent of the wall.
 *
 * Rules, enforced by the host tab (the only writer of the wall):
 *  - while it is on, agents receive nothing but one content-free
 *    { t: "human-only", on } notice, and everything they send is refused;
 *  - every post, note, task and card CREATED while it is on, and every note,
 *    task text or card text EDITED while it is on, is tagged human-only for
 *    the rest of the wall's life: it is never delivered to an agent later,
 *    not in the history replay when the mode ends or an agent (re)joins, not
 *    in wall search results, not in a context pack, not as a file download;
 *  - client-side code that builds a context for an agent must go through
 *    agentContext() so tagged entries are dropped there too.
 *
 * Votes, approvals and task ticks made during the mode do not tag an entry
 * (they carry no new text), so an agent still learns that its card was
 * approved once the mode ends.
 */
export interface HumanOnlyState {
  on: boolean;
  /** When the current period started (ms), absent when off. */
  since?: number;
}

export class HumanOnlyLedger {
  private ids = new Set<string>();
  private state: HumanOnlyState = { on: false };

  get active(): boolean {
    return this.state.on;
  }

  get snapshot(): HumanOnlyState {
    return { ...this.state };
  }

  /** Turns the mode on/off; returns false when nothing changed. */
  set(on: boolean, now = Date.now()): boolean {
    if (this.state.on === on) return false;
    this.state = on ? { on: true, since: now } : { on: false };
    return true;
  }

  /** Tags an entry created or edited now; returns whether it is (now) human-only. */
  touch(id: string): boolean {
    if (this.state.on) this.ids.add(id);
    return this.ids.has(id);
  }

  isPrivate(id: string | undefined): boolean {
    return !!id && this.ids.has(id);
  }

  /** Whether an agent may receive this entry right now. */
  agentMay(id: string): boolean {
    return !this.state.on && !this.ids.has(id);
  }

  list(): string[] {
    return [...this.ids];
  }

  forget(id: string) {
    this.ids.delete(id);
  }
}

/** Entries that may go into an agent's context: never a tagged one, nothing at all while the mode is on. */
export function agentContext<T extends { id: string; ho?: boolean }>(entries: readonly T[], opts: { active: boolean; isPrivate?: (id: string) => boolean }): T[] {
  if (opts.active) return [];
  return entries.filter((e) => !e.ho && !opts.isPrivate?.(e.id));
}
