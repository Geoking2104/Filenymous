import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { flag } from "../flags";
import { MAX_PEERS } from "./host";
import { MAX_LIVE } from "./feed";
import { MAX_ITEMS, MAX_ITEM_BYTES, MAX_WALL_BYTES } from "./model";
import "./capabilities.css";

const topics = [
  ["live", "M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 17v4m-5 0h10M9 10l3-3 3 3m-3-3v6"],
  ["files", "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M8 13h8m-8 4h5"],
  ["work", "M9 6h12M9 12h12M9 18h12M2 5l2 2 3-4M2 11l2 2 3-4M2 17l2 2 3-4"],
  ["agents", "M12 2v4M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 11v2m8-2v2m-6 3h4M1 12h2m18 0h2"],
] as const;

export function WallCapabilities() {
  const { t } = useTranslation();
  const stats = [
    [MAX_PEERS, t("wall.guide.guests")],
    [t("wall.guide.mib", { count: MAX_ITEM_BYTES / 2 ** 20 }), t("wall.guide.perFile")],
    [t("wall.guide.gib", { count: MAX_WALL_BYTES / 2 ** 30 }), t("wall.guide.perWall")],
  ];
  return (
    <section className="sw-guide-card" data-testid="wall-capabilities">
      <h2>{t("wall.guide.title")}</h2>
      <p>{t("wall.guide.intro")}</p>
      <dl>
        {stats.map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {topics.map(([key, path]) => (
        <div className="sw-guide-topic" key={key}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d={path} />
          </svg>
          <div>
            <h3>{t(`wall.guide.${key}Title`)}</h3>
            <p>{t(`wall.guide.${key}`, { live: MAX_LIVE, items: MAX_ITEMS })}{" "}
              {key === "agents" && flag("AGENT_CARDS_ENABLED") && t("wall.guide.cards")}
            </p>
          </div>
        </div>
      ))}
      <details>
        <summary>{t("wall.guide.privacy")}</summary>
        <p>{t("wall.guide.copies")}</p>
        <p>{t("wall.guide.provider")} {flag("HUMAN_ONLY_MODE_ENABLED") && t("wall.guide.humanOnly")}</p>
      </details>
    </section>
  );
}

/** Reuse the same guide on the home tile and on small creation screens. */
export function WallGuideButton() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <>
    <button className="sw-guide-open" type="button" aria-haspopup="dialog" aria-controls={id}
      data-testid="wall-guide-open" onClick={() => dialog.current?.showModal()}>
      {t("wall.guide.open")} <span aria-hidden="true">→</span>
    </button>
    <dialog className="sw-guide-dialog" ref={dialog} id={id} aria-label={t("wall.guide.title")}
      onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <button type="button" className="sw-guide-close" aria-label={t("common.close")}
        data-testid="wall-guide-close" onClick={() => dialog.current?.close()}>×</button>
      <WallCapabilities />
    </dialog>
  </>;
}
