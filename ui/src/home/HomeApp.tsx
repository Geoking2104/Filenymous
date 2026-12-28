/**
 * Single-page shell. Home shows the service cards (direct transfer,
 * Dropzone, Sharewall, vault, Document…), each with benefits; every flow then renders
 * in the same shell (header, card, legal footer).
 */
import { Carousel } from "./Carousel";
import { mediaKind } from "../p2p/media";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SensitiveHint } from "../components/ShareSafety";
import { sensitiveNames } from "../protocol/sensitive";
import P2PSendPanel from "../p2p/P2PSendPanel";
import P2PReceivePanel from "../p2p/P2PReceivePanel";
import { isP2PHash, parseShareInput, shareFragment } from "../p2p/protocol";
import { flag } from "../flags";
import { ASYNC_MAX_SHARE_BYTES, isAsyncHash, isAsyncManageHash } from "../async/core";
import { AsyncManagePanel, AsyncOption, AsyncReceivePanel, AsyncSendPanel, DEFAULT_ASYNC_CHOICE, type AsyncChoice } from "../async/AsyncPanels";
import { expiryFromChoice, localInputValue, type ExpiryChoice } from "../p2p/expiry";
import { p2pSupported } from "../p2p/config";
import { formatBytes } from "../ux-v3/types";
import type { AppLanguage } from "../i18n";
import LegalFooter from "./LegalFooter";
import { openTerms } from "./TermsModal";
import "../ux-v3/styles/ux-v3.css";
import DropOwnerPanel from "../p2p/dropzone/DropOwnerPanel";
import DropContributorPanel from "../p2p/dropzone/DropContributorPanel";
import VaultCreatePanel from "../vault/VaultCreatePanel";
import VaultRevealPanel from "../vault/VaultRevealPanel";
import { serviceRoute } from "./routes";
import { LineIconSvg, SERVICES, ServiceIcon, serviceForScreen, type ServiceId } from "./services";
import ReportCreatePanel from "../report/ReportCreatePanel";
import ReportSubmitPanel from "../report/ReportSubmitPanel";
import ReportInboxPanel from "../report/ReportInboxPanel";
import ReportFollowPanel from "../report/ReportFollowPanel";
import "../report/report.css";
import { WallHostPanel, WallPeerPanel } from "../wall/WallPanel";
import { WallGuideButton } from "../wall/WallCapabilities";
import { ConfirmDialogHost, confirmLeave } from "./confirmLeave";
import "./home.css";
import { BookmarkLink } from "../document/BookmarkBar";
import { isNewDocumentHash, listenForFileLaunches, prefetchDocumentEditor } from "../document/bookmark";
import { handOff } from "../document/handoff";
import { markTitle, setAppBadge, setFaviconDot, useActiveDocument } from "../document/activeDoc";
import MessengerButton from "../messenger/MessengerButton";
import TalkPanel from "../talk/TalkPanel";

// Coffre-fort (SQLite WASM + crypto) is loaded only when opened.
const SafePanel = lazy(() => import("../safe/SafePanel"));
// Document (pdf.js + pdf-lib) is loaded only when opened, too.
const DocumentPanel = lazy(() => import("../document/DocumentPanel"));
import { dragHasFiles, mergeFiles, removeFileAt, totalBytes } from "./files";

function Logo() {
  return (
    <svg width="40" height="40" viewBox="0 0 32 32" aria-hidden="true" className="pz-logo">
      <defs>
        <linearGradient id="fy-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--fy-accent)" />
          <stop offset="1" stopColor="var(--fy-accent-2)" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="url(#fy-logo)" />
      <ellipse cx="14.5" cy="17" rx="5.2" ry="4.2" transform="rotate(-8 14.5 17)" fill="white" />
      <circle cx="21" cy="12.8" r="3.4" fill="white" />
      <path d="M24 12.5 L27.5 13.8 L24 14.8 Z" fill="#fbbf24" />
      <circle cx="22.3" cy="12.2" r="1.1" fill="#0f172a" />
      <path d="M9 14 Q6 8 11 7.5 Q15 9 14 14" fill="rgba(255,255,255,.75)" />
      <rect x="11.5" y="17.5" width="3.2" height="2.8" rx="0.6" fill="#fbbf24" />
    </svg>
  );
}

function Benefits({ prefix, count = 3 }: { prefix: string; count?: number }) {
  const { t } = useTranslation();
  return (
    <ul className="pz-benefits">
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
        <li key={n}>
          <span className="pz-check"><LineIconSvg name="check" /></span>
          <span>
            <strong>{t(`${prefix}.b${n}`)}</strong>
            <small>{t(`${prefix}.b${n}d`)}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

const CLI_DOCS_URL = "https://github.com/Geoking2104/Filenymous/tree/main/cli#readme";

function LangSwitch() {
  const { t, i18n } = useTranslation();
  const lng = (i18n.resolvedLanguage?.startsWith("en") ? "en" : "fr") as AppLanguage;
  return (
    <div className="pz-lang" role="group" aria-label={t("pz.language")}>
      {(["fr", "en"] as const).map((l) => (
        <button key={l} type="button" aria-pressed={lng === l} className={lng === l ? "on" : ""} onClick={() => void i18n.changeLanguage(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export default function HomeApp({ hash }: { hash: string }) {
  const { t } = useTranslation();
  // ... rest of the component remains the same, with TalkPanel imported and used
}
