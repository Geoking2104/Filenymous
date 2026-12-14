/**
 * UI of the people + agents features (ui/src/wall/agents), each behind its own
 * feature flag (see flags.ts). Everything here is client-side; the host tab
 * enforces the rules (host.ts), the UI only shows them and asks for clicks.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useModal } from "../../home/useModal";
import type { Member, Post } from "../feed";
import { flag } from "../../flags";
import { agentTitle } from "./identity";
import { ACTIVITY_ICON, shownActivity } from "./activity";
import { AGENT_CATALOG, mcpCommand, mcpConfig } from "./catalog";
import { CARD_OPTIONS_MAX, CARD_OPTIONS_MIN, type Card, type CardAct, type CardKind } from "./cards";
import { ChainRouter, HeuristicRouter, ROUTE_MIN_CONFIDENCE, SemanticRouter, type RouteDecision, type RouteInput } from "./routing";
import type { SemanticRanker } from "../wallsearch";

export const agentFlags = () => ({
  ownership: flag("AGENT_OWNERSHIP_ENABLED"),
  cards: flag("AGENT_CARDS_ENABLED"),
  humanOnly: flag("HUMAN_ONLY_MODE_ENABLED"),
  activity: flag("AGENT_ACTIVITY_ENABLED"),
  routing: flag("AGENT_ROUTING_ENABLED"),
  marketplace: flag("AGENT_MARKETPLACE_ENABLED"),
});
export type AgentFlags = ReturnType<typeof agentFlags>;

// ---- ownership ------------------------------------------------------------

/** « Claude · Geoffroy's agent » with a declared / confirmed marker (or the plain name). */
export function AgentName({ m, on }: { m: Member; on: boolean }) {
  const { t, i18n } = useTranslation();
  if (!on || !m.agent) return <>{m.name}</>;
  const title = agentTitle(m, i18n.language);
  return (
    <span className="ak-name" data-testid="wall-agent-title" title={title !== m.name ? m.name : undefined}>
      {title}
      {m.owner && (
        <span className={"ak-owner" + (m.ownerConfirmed ? " is-confirmed" : "")} data-testid="wall-agent-owner" title={t(m.ownerConfirmed ? "wall.ak.ownerConfirmedHint" : "wall.ak.ownerDeclaredHint")}>
          {m.ownerConfirmed ? "✓ " + t("wall.ak.ownerConfirmed") : t("wall.ak.ownerDeclared")}
        </span>
      )}
    </span>
  );
}

/** Host approval card: confirm or set whose agent this is. */
export function OwnerField({ declared, value, onChange }: { declared?: string; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <label className="ak-owner-field">
      <span>{t("wall.ak.ownerLabel")}</span>
      <input data-testid="wall-agent-owner-input" value={value} maxLength={32} placeholder={t("wall.ak.ownerPlaceholder")} onChange={(e) => onChange(e.target.value)} />
      <small>{declared ? t("wall.ak.ownerDeclaredAs", { owner: declared }) : t("wall.ak.ownerNone")}</small>
    </label>
  );
}

// ---- activity -------------------------------------------------------------

export function ActivityChip({ m, cards, now }: { m: Member; cards: Card[]; now: number }) {
  const { t } = useTranslation();
  const v = shownActivity(m, cards, now);
  if (!v) return null;
  return (
    <span className={"ak-activity is-" + v.state} data-testid="wall-agent-activity" data-state={v.state} title={v.note ? v.note : t("wall.ak.selfReported")}>
      {ACTIVITY_ICON[v.state]} {t("wall.ak.activity." + v.state)}
      {v.note && <span className="ak-activity-note"> · {v.note}</span>}
    </span>
  );
}

/** "Claude · Geoffroy's agent is thinking…" strip above the composer (busy agents only). */
export function ActivityStrip({ members, cards, now, ownership }: { members: Member[]; cards: Card[]; now: number; ownership: boolean }) {
  const { t, i18n } = useTranslation();
  const busy = members.map((m) => ({ m, v: shownActivity(m, cards, now) })).filter((x) => x.v && x.v.state !== "idle");
  if (!busy.length) return null;
  return (
    <div className="ak-strip" role="status" aria-live="polite" data-testid="wall-activity-strip">
      {busy.map(({ m, v }) => (
        <span key={m.label} className={"ak-activity is-" + v!.state}>
          {ACTIVITY_ICON[v!.state]} {t("wall.ak.strip." + v!.state, { name: ownership ? agentTitle(m, i18n.language) : m.name })}
        </span>
      ))}
    </div>
  );
}

// ---- human-only mode ------------------------------------------------------

export function HumanOnlyBanner({ on, since, isHost, onOff }: { on: boolean; since?: number; isHost: boolean; onOff?: () => void }) {
  const { t } = useTranslation();
  if (!on) return null;
  return (
    <div className="sw2-banner ak-ho-banner" role="alert" data-testid="wall-human-only-banner">
      <strong>🔒 {t("wall.ak.ho.bannerTitle")}</strong> {t("wall.ak.ho.bannerBody")}
      {since ? <span className="sw2-muted"> · {t("wall.ak.ho.since", { time: new Date(since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}</span> : null}
      {isHost && onOff && (
        <button type="button" className="pz-btn pz-btn-ghost ak-ho-off" data-testid="wall-human-only-off" onClick={onOff}>
          {t("wall.ak.ho.turnOff")}
        </button>
      )}
    </div>
  );
}

export function HumanOnlyToggle({ on, agents, onChange }: { on: boolean; agents: number; onChange: (on: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <section className="sw2-section ak-ho" data-testid="wall-human-only">
      <label className="sw-check sw2-agents">
        <input
          type="checkbox"
          data-testid="wall-human-only-toggle"
          checked={on}
          onChange={(e) => {
            const v = e.target.checked;
            if (!v && !window.confirm(t("wall.ak.ho.offConfirm"))) return;
            onChange(v);
          }}
        />
        <span>
          <strong>🔒 {t("wall.ak.ho.toggle")}</strong>
          <small>{t(on ? "wall.ak.ho.hintOn" : "wall.ak.ho.hintOff", { count: agents })}</small>
        </span>
      </label>
    </section>
  );
}

export function HumanOnlyChip({ p }: { p: Post }) {
  const { t } = useTranslation();
  if (!p.ho) return null;
  return (
    <span className="sw-chip ak-ho-chip" data-testid="wall-ho-chip" title={t("wall.ak.ho.chipHint")}>
      🔒 {t("wall.ak.ho.chip")}
    </span>
  );
}

export function RoutedChip({ p, nameOf }: { p: Post; nameOf: (l: string) => string }) {
  const { t } = useTranslation();
  if (!p.routed || !p.mentions?.length) return null;
  return (
    <span className="sw-chip ak-routed-chip" data-testid="wall-routed-chip" title={t("wall.ak.route.sentHint")}>
      ↪ {t("wall.ak.route.sent", { name: nameOf(p.mentions[p.mentions.length - 1]!) })}
    </span>
  );
}

// ---- cards ----------------------------------------------------------------

export interface CardsApi {
  createCard(kind: CardKind, title: string, body: string, options?: string[]): void | Promise<void>;
  actCard(id: string, act: CardAct, arg?: { option?: number; text?: string }): void | Promise<void>;
}

export function CardsPanel({ cards, self, isAgent, nameOf, api, canWrite }: { cards: Card[]; self?: string; isAgent: (l: string) => boolean; nameOf: (l: string) => string; api: CardsApi; canWrite: boolean }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(false);
  const open = cards.filter((c) => c.status === "open");
  const done = cards.filter((c) => c.status !== "open");
  return (
    <section className="sw2-section ak-cards" data-testid="wall-cards">
      <h3 className="sw2-h">🗳 {t("wall.ak.cards.title")}</h3>
      <p className="sw-small">{t("wall.ak.cards.note")}</p>
      {!form && (
        <button type="button" className="pz-btn pz-btn-ghost" data-testid="wall-card-new" disabled={!canWrite} onClick={() => setForm(true)}>
          ＋ {t("wall.ak.cards.new")}
        </button>
      )}
      {form && <CardForm onCancel={() => setForm(false)} onSubmit={(k, ti, b, o) => { void Promise.resolve(api.createCard(k, ti, b, o)).catch(() => undefined); setForm(false); }} />}
      {!cards.length && <p className="sw-small sw2-muted">{t("wall.ak.cards.empty")}</p>}
      {[...open, ...done].map((c) => (
        <CardView key={c.id} c={c} self={self} byAgent={isAgent(c.by)} nameOf={nameOf} api={api} canWrite={canWrite} />
      ))}
    </section>
  );
}

const KIND_ICON: Record<CardKind, string> = { proposal: "💡", vote: "🗳", result: "📝", action: "⚡" };

export function CardView({ c, self, byAgent, nameOf, api, canWrite }: { c: Card; self?: string; byAgent: boolean; nameOf: (l: string) => string; api: CardsApi; canWrite: boolean }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  const act = (a: CardAct, arg?: { option?: number; text?: string }) => void Promise.resolve(api.actCard(c.id, a, arg)).catch(() => undefined);
  const live = c.status === "open" && canWrite;
  const total = c.votes?.reduce((n, v) => n + v.length, 0) ?? 0;
  return (
    <article className={"ak-card is-" + c.kind + " is-" + c.status + (byAgent ? " by-agent" : "")} data-testid="wall-card" data-kind={c.kind} data-status={c.status} data-id={c.id}>
      <header className="ak-card-head">
        <span className="ak-card-kind">{KIND_ICON[c.kind]} {t("wall.ak.cards.kind." + c.kind)}</span>
        <span className="sw2-muted">{t("wall.ak.cards.by", { name: nameOf(c.by) })}</span>
        <span className="ak-card-status" data-testid="wall-card-status">{t("wall.ak.cards.status." + (c.kind === "action" && c.status !== "open" ? c.status + "Action" : c.status))}</span>
      </header>
      <strong className="ak-card-title">{c.title}</strong>
      {editing !== null ? (
        <div className="ak-card-edit">
          <textarea data-testid="wall-card-edit-text" value={editing} maxLength={4000} rows={5} onChange={(e) => setEditing(e.target.value)} />
          <div className="ak-card-actions">
            <button type="button" className="pz-btn" data-testid="wall-card-edit-save" disabled={!editing.trim()} onClick={() => (act("edit", { text: editing }), setEditing(null))}>{t("wall.ak.cards.save")}</button>
            <button type="button" className="pz-btn pz-btn-ghost" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
          </div>
        </div>
      ) : (
        c.body && <p className="ak-card-body">{c.body}</p>
      )}
      {c.editedBy && <p className="sw-small sw2-muted">{t("wall.ak.cards.editedBy", { name: nameOf(c.editedBy) })}</p>}
      {c.kind === "action" && c.status === "open" && <p className="sw-small ak-card-warn">⚠️ {t("wall.ak.cards.actionWarn")}</p>}
      {c.kind === "vote" && c.options && (
        <ul className="ak-vote">
          {c.options.map((o, i) => {
            const n = c.votes?.[i]?.length ?? 0;
            const mine = !!self && !!c.votes?.[i]?.includes(self);
            return (
              <li key={i}>
                <button type="button" className={"ak-vote-opt" + (mine ? " is-mine" : "")} data-testid="wall-card-vote" disabled={!live} aria-pressed={mine} onClick={() => act("vote", { option: i })}>
                  <span>{o}</span>
                  <span className="ak-vote-n">{n}</span>
                  <span className="ak-vote-bar" style={{ width: total ? Math.round((100 * n) / total) + "%" : "0%" }} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {live && (
        <div className="ak-card-actions">
          {c.kind === "vote" ? (
            <button type="button" className="pz-btn pz-btn-ghost" data-testid="wall-card-close" onClick={() => act("close")}>{t("wall.ak.cards.closeVote")}</button>
          ) : (
            <>
              {c.kind === "result" && editing === null && (
                <button type="button" className="pz-btn pz-btn-ghost" data-testid="wall-card-edit" onClick={() => setEditing(c.body)}>✏️ {t("wall.ak.cards.edit")}</button>
              )}
              <button type="button" className="pz-btn" data-testid="wall-card-approve" onClick={() => act("approve")}>{t("wall.ak.cards.approve." + c.kind)}</button>
              <button type="button" className="pz-btn pz-btn-ghost" data-testid="wall-card-reject" onClick={() => act("reject")}>{t("wall.ak.cards.reject." + c.kind)}</button>
            </>
          )}
        </div>
      )}
      {c.decidedBy && <p className="sw-small sw2-muted" data-testid="wall-card-decided">{t("wall.ak.cards.decidedBy", { name: nameOf(c.decidedBy), time: new Date(c.decidedAt ?? 0).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}</p>}
    </article>
  );
}

function CardForm({ onSubmit, onCancel }: { onSubmit: (k: CardKind, title: string, body: string, options?: string[]) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<CardKind>("proposal");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [opts, setOpts] = useState(["", ""]);
  const options = opts.map((o) => o.trim()).filter(Boolean);
  const ok = title.trim() && (kind !== "vote" || options.length >= CARD_OPTIONS_MIN);
  return (
    <form className="ak-card-form" data-testid="wall-card-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit(kind, title, body, kind === "vote" ? options : undefined); }}>
      <select data-testid="wall-card-kind" value={kind} onChange={(e) => setKind(e.target.value as CardKind)} aria-label={t("wall.ak.cards.kindLabel")}>
        {(["proposal", "vote", "result", "action"] as const).map((k) => <option key={k} value={k}>{KIND_ICON[k]} {t("wall.ak.cards.kind." + k)}</option>)}
      </select>
      <input data-testid="wall-card-title" value={title} maxLength={200} placeholder={t("wall.ak.cards.titlePh")} onChange={(e) => setTitle(e.target.value)} />
      <textarea data-testid="wall-card-body" value={body} maxLength={4000} rows={3} placeholder={t("wall.ak.cards.bodyPh")} onChange={(e) => setBody(e.target.value)} />
      {kind === "vote" && (
        <div className="ak-card-opts">
          {opts.map((o, i) => (
            <input key={i} data-testid="wall-card-option" value={o} maxLength={120} placeholder={t("wall.ak.cards.optionPh", { n: i + 1 })} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
          ))}
          {opts.length < CARD_OPTIONS_MAX && <button type="button" className="pz-btn pz-btn-ghost" onClick={() => setOpts([...opts, ""])}>＋ {t("wall.ak.cards.addOption")}</button>}
        </div>
      )}
      <div className="ak-card-actions">
        <button type="submit" className="pz-btn" data-testid="wall-card-submit" disabled={!ok}>{t("wall.ak.cards.submit")}</button>
        <button type="button" className="pz-btn pz-btn-ghost" onClick={onCancel}>{t("common.cancel")}</button>
      </div>
    </form>
  );
}

/** Main-column notice: cards waiting for a human decision. */
export function CardsWaiting({ cards, onOpen }: { cards: Card[]; onOpen: () => void }) {
  const { t } = useTranslation();
  const n = cards.filter((c) => c.status === "open").length;
  if (!n) return null;
  return (
    <button type="button" className="sw2-banner ak-cards-waiting" data-testid="wall-cards-waiting" onClick={onOpen}>
      🗳 {t("wall.ak.cards.waiting", { count: n })}
    </button>
  );
}

// ---- local routing --------------------------------------------------------

/** Debounced routing suggestion for the composer (heuristics, then the local model if the host enabled it). */
export function useRouteSuggestion(input: Omit<RouteInput, "now"> | null, ranker?: SemanticRanker | null): RouteDecision | null {
  const [d, setD] = useState<RouteDecision | null>(null);
  const router = useMemo(() => new ChainRouter(ranker ? [new HeuristicRouter(), new SemanticRouter(ranker)] : [new HeuristicRouter()]), [ranker]);
  const key = input ? [input.text, input.replyTo, input.humanOnly, input.posts.length, input.agents.map((a) => a.label).join(",")].join("\u0000") : "";
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const cur = latest.current;
    if (!cur || !cur.text.trim()) return setD(null);
    let live = true;
    const timer = setTimeout(() => {
      void router.route({ ...cur, now: Date.now() }).then((r) => live && setD(r && r.confidence >= ROUTE_MIN_CONFIDENCE ? r : null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, router]);
  return d;
}

export function RouteChip({ d, name, onDismiss }: { d: RouteDecision; name: string; onDismiss: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="ak-route" data-testid="wall-route-chip" data-to={d.to} data-reason={d.reason}>
      <span>↪ {t("wall.ak.route.to", { name })}</span>
      <span className="sw2-muted"> · {t("wall.ak.route.reason." + d.reason)} · {t("wall.ak.route.local")}</span>
      <button type="button" className="sw-x" data-testid="wall-route-dismiss" aria-label={t("wall.ak.route.dismiss")} title={t("wall.ak.route.dismiss")} onClick={onDismiss}>✕</button>
    </div>
  );
}

// ---- marketplace ----------------------------------------------------------

export function AgentMarketplace({ open, onClose, inviteLink }: { open: boolean; onClose: () => void; inviteLink?: string }) {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [owner, setOwner] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  useModal(box, onClose, { open });
  if (!open) return null;
  const lang = i18n.language.startsWith("en") ? "en" : "fr";
  const masked = "<" + t("wall.agents.guide.linkPlaceholder") + ">";
  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* ignore */
    }
  };
  const entry = AGENT_CATALOG.find((e) => e.id === pick);
  return (
    <div ref={box} className="sw-modal" role="dialog" aria-modal="true" aria-labelledby="ak-market-title" data-testid="wall-marketplace" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sw-modal-card sw-guide ak-market">
        <div className="sw-modal-head">
          <strong id="ak-market-title">🧩 {t("wall.ak.market.title")}</strong>
          <button type="button" className="sw-x" aria-label={t("common.close")} onClick={onClose}>✕</button>
        </div>
        <div className="sw-modal-body">
          <p>{t("wall.ak.market.lead")}</p>
          <div className="ak-market-grid">
            {AGENT_CATALOG.map((e) => (
              <button key={e.id} type="button" className={"ak-market-item" + (pick === e.id ? " is-on" : "")} data-testid="wall-market-item" data-id={e.id} aria-pressed={pick === e.id} onClick={() => setPick(e.id)}>
                <span className="ak-market-icon">{e.icon}</span>
                <strong>{e.name[lang]}</strong>
                <small>{e.summary[lang]}</small>
                <span className="sw2-badge is-scope">{t("wall.ak.market.scope", { scope: e.scope })}</span>
              </button>
            ))}
          </div>
          {entry && (
            <div className="ak-market-invite" data-testid="wall-market-invite">
              <label className="ak-owner-field">
                <span>{t("wall.ak.ownerLabel")}</span>
                <input value={owner} maxLength={32} placeholder={t("wall.ak.ownerPlaceholder")} onChange={(e) => setOwner(e.target.value)} />
              </label>
              <h4>{t("wall.ak.market.cmd")}</h4>
              <pre className="sw-code" data-testid="wall-market-cmd">{mcpCommand(entry, masked, lang, owner.trim())}</pre>
              <button type="button" className="pz-btn pz-btn-ghost" disabled={!inviteLink} onClick={() => inviteLink && copy(mcpCommand(entry, inviteLink, lang, owner.trim()), "cmd")}>
                {copied === "cmd" ? t("common.copied") : t("wall.ak.market.copyWithLink")}
              </button>
              <h4>{t("wall.ak.market.config")}</h4>
              <pre className="sw-code">{mcpConfig(entry, masked, lang, owner.trim())}</pre>
              <button type="button" className="pz-btn pz-btn-ghost" disabled={!inviteLink} onClick={() => inviteLink && copy(mcpConfig(entry, inviteLink, lang, owner.trim()), "cfg")}>
                {copied === "cfg" ? t("common.copied") : t("wall.ak.market.copyWithLink")}
              </button>
              {!inviteLink && <p className="sw-small">{t("wall.ak.market.hostOnly")}</p>}
              <h4>{t("wall.ak.market.prompt")}</h4>
              <pre className="sw-code">{entry.prompt[lang]}</pre>
              <button type="button" className="pz-btn pz-btn-ghost" onClick={() => copy(entry.prompt[lang], "prompt")}>
                {copied === "prompt" ? t("common.copied") : t("common.copy")}
              </button>
            </div>
          )}
          <p className="sw-warn">⚠️ {t("wall.ak.market.honest")}</p>
          <p className="sw-small">{t("wall.ak.market.version")}</p>
        </div>
      </div>
    </div>
  );
}
