/**
 * FR-01 Optional Async Relay — UI (behind flag ASYNC_RELAY_ENABLED, OFF by default).
 * - AsyncOption: opt-in toggle + TTL + max downloads in the review step.
 * - AsyncSendPanel: encrypt + upload, then link, manage link, countdown, downloads, receipts, revoke.
 * - AsyncManagePanel: same status view from the `#async-manage:` link after the tab was closed.
 * - AsyncReceivePanel: `#async:` link → badge, countdown, password, download with integrity check, receipt.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { QRCodeSVG } from "qrcode.react";
import { confirmDialog, useLeaveGuard } from "../home/confirmLeave";
import ExpiryCountdown from "../p2p/ExpiryCountdown";
import { chooseSink, MEMORY_SINK_SOFT_LIMIT, canStreamToDisk } from "../p2p/sink";
import { formatBytes } from "../ux-v3/types";
import Fingerprint, { useShareFingerprint } from "../components/Fingerprint";
import ReceiptCard from "../components/ReceiptCard";
import { PasswordCopy } from "../components/ShareSafety";
import {
  ASYNC_DOWNLOAD_CHOICES,
  ASYNC_FRAME_MAX,
  ASYNC_MAX_SHARE_BYTES,
  ASYNC_TTL_CHOICES,
  AsyncDownload,
  AsyncError,
  buildAsyncLink,
  buildAsyncManageLink,
  ownerStatus,
  parseAsyncLink,
  parseAsyncManageLink,
  revokeAsync,
  uploadAsync,
  type AsyncDownloadResult,
  type AsyncManageLink,
  type AsyncManifest,
  type AsyncMeta,
  type AsyncOwnerStatus,
} from "./core";

export interface AsyncChoice {
  enabled: boolean;
  ttl: number;
  maxDownloads: number;
}
export const DEFAULT_ASYNC_CHOICE: AsyncChoice = { enabled: false, ttl: 86_400, maxDownloads: 1 };

const appUrl = () => `${location.origin}${location.pathname}${location.search}`;
const sec = (ms: number) => Math.floor(ms / 1000);

function useErrText() {
  const { t } = useTranslation();
  return (e: unknown) => {
    const err = e instanceof AsyncError ? e : new AsyncError("network");
    if (err.code === "denied") return err.remaining === undefined ? t("async.err.deniedNoCount") : t("async.err.denied", { remaining: err.remaining });
    return t(`async.err.${err.code}`);
  };
}

function Badge() {
  const { t } = useTranslation();
  return (
    <span className="fy-async-badge" data-testid="async-badge">
      ☁️ {t("async.badge")}
    </span>
  );
}

function CopyRow({ value, label, testId }: { value: string; label: string; testId: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <div className="v3-link-row">
      <input readOnly data-testid={testId} aria-label={label} value={value} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="v3-copy-btn"
        data-testid={`${testId}-copy`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            /* clipboard blocked: the field stays selectable */
          }
        }}
      >
        {copied ? `✓ ${t("common.copied")}` : t("common.copy")}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function AsyncOption({ value, onChange, totalBytes, stream }: { value: AsyncChoice; onChange: (v: AsyncChoice) => void; totalBytes: number; stream: boolean }) {
  const { t } = useTranslation();
  const tooLarge = totalBytes > ASYNC_MAX_SHARE_BYTES;
  const blocked = stream || tooLarge;
  return (
    <fieldset className="pz-protect fy-async-opt" data-testid="async-option">
      <legend>☁️ {t("async.optTitle")}</legend>
      <label className="pz-stream-opt">
        <input type="checkbox" data-testid="async-toggle" checked={value.enabled && !blocked} disabled={blocked} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} />
        <span>
          <strong>{t("async.optLabel")}</strong>
          <small>{t("async.optHint")}</small>
        </span>
      </label>
      {stream && <p className="pz-pw-hint" data-testid="async-stream-conflict">{t("async.streamConflict")}</p>}
      {tooLarge && <p className="pz-err" role="alert" data-testid="async-too-large">{t("async.tooLarge", { max: formatBytes(ASYNC_MAX_SHARE_BYTES) })}</p>}
      {value.enabled && !blocked && (
        <>
          <span className="pz-opt-label" id="async-ttl-label">{t("async.ttl")}</span>
          <div className="pz-expiry-choices" role="radiogroup" aria-labelledby="async-ttl-label">
            {ASYNC_TTL_CHOICES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={value.ttl === s} className={value.ttl === s ? "on" : ""} data-testid={`async-ttl-${s}`} onClick={() => onChange({ ...value, ttl: s })}>
                {t(`async.ttlChoice.${s}`)}
              </button>
            ))}
          </div>
          <span className="pz-opt-label" id="async-dl-label">{t("async.maxDownloads")}</span>
          <div className="pz-expiry-choices" role="radiogroup" aria-labelledby="async-dl-label">
            {ASYNC_DOWNLOAD_CHOICES.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={value.maxDownloads === n} className={value.maxDownloads === n ? "on" : ""} data-testid={`async-dl-${n}`} onClick={() => onChange({ ...value, maxDownloads: n })}>
                {t(`async.dlChoice.${n}`)}
              </button>
            ))}
          </div>
          <p className="pz-pw-hint">{t("async.afterDelete")}</p>
        </>
      )}
    </fieldset>
  );
}

// ---------------------------------------------------------------------------

function StatusView({ link, initial, onGone }: { link: AsyncManageLink; initial?: Partial<AsyncOwnerStatus>; onGone?: () => void }) {
  const { t } = useTranslation();
  const errText = useErrText();
  const [st, setSt] = useState<AsyncOwnerStatus | null>(null);
  const [gone, setGone] = useState<"revoked" | "gone" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setSt(await ownerStatus(link));
      setErr("");
    } catch (e) {
      if ((e as AsyncError).code === "gone") {
        setGone((g) => g ?? "gone");
        onGone?.();
      } else setErr(errText(e));
    }
  }, [link]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(id);
  }, [refresh]);
  if (gone)
    return (
      <p className="v3-ok" data-testid={gone === "revoked" ? "async-revoked" : "async-gone"} role="status">
        {gone === "revoked" ? `🗑 ${t("async.revoked")}` : t("async.gone")}
      </p>
    );
  const s = st ?? initial;
  return (
    <div className="fy-async-status" data-testid="async-status">
      {s?.expiresAt && <ExpiryCountdown expires={sec(s.expiresAt)} testId="async-expiry" />}
      {s && (
        <p className="pz-peer" data-testid="async-remaining">
          {s.maxDownloads ? t("async.remaining", { count: s.remaining ?? 0 }) : t("async.remainingUnlimited")}
          {st ? ` · ${t("async.downloads", { count: st.downloads })}` : ""}
        </p>
      )}
      {st?.protected && <p className="pz-protect-summary">🔒 {t("protect.passwordOn")}</p>}
      <div className="fy-async-receipts" data-testid="async-receipts">
        <strong>🧾 {t("async.receiptsTitle")}</strong>
        {st && st.receipts.length === 0 && <p className="v3-muted">{t("async.noReceipts")}</p>}
        {st?.receipts.map((r, i) => <ReceiptCard key={i} receipt={r.receipt} role="sender" verified={r.verified} />)}
      </div>
      {err && <p className="pz-err" role="alert">{err}</p>}
      <div className="pz-actions">
        <button type="button" className="pz-btn-ghost" data-testid="async-refresh" onClick={() => void refresh()}>
          {t("async.refresh")}
        </button>
        <button
          type="button"
          className="pz-btn pz-btn-danger"
          data-testid="async-revoke"
          disabled={busy}
          onClick={async () => {
            const ok = await confirmDialog({ title: t("async.revoke"), message: t("async.revokeConfirm"), confirmLabel: t("async.revoke"), cancelLabel: t("common.cancel"), danger: true });
            if (!ok) return;
            setBusy(true);
            try {
              await revokeAsync(link);
              setGone("revoked");
              onGone?.();
            } catch (e) {
              setErr(errText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          🗑 {t("async.revoke")}
        </button>
      </div>
    </div>
  );
}

function ShareLinks({ link, password }: { link: AsyncManageLink; password?: string }) {
  const { t } = useTranslation();
  const recipient = buildAsyncLink(appUrl(), link);
  const manage = buildAsyncManageLink(appUrl(), link);
  const fp = useShareFingerprint(link.id, link.secret);
  return (
    <>
      <div className="v3-qr-wrap">
        <div className="v3-qr">
          <QRCodeSVG value={recipient} size={180} level="M" marginSize={2} bgColor="#ffffff" fgColor="#0f172a" title={t("p2p.qrTitle")} />
        </div>
      </div>
      <label className="pz-opt-label">{t("async.linkLabel")}</label>
      <CopyRow value={recipient} label={t("async.linkLabel")} testId="async-link" />
      {password && <PasswordCopy password={password} />}
      <Fingerprint fp={fp} role="sender" />
      <div className="fy-async-manage" data-testid="async-manage">
        <strong>🔑 {t("async.manageTitle")}</strong>
        <p className="pz-pw-hint">{t("async.manageHint")}</p>
        <CopyRow value={manage} label={t("async.manageLabel")} testId="async-manage-link" />
      </div>
    </>
  );
}

export function AsyncSendPanel({ files, password, choice, message, onStop }: { files: File[]; password?: string; choice: AsyncChoice; message?: string; onStop: () => void }) {
  const { t } = useTranslation();
  const errText = useErrText();
  const [progress, setProgress] = useState({ done: 0, total: files.reduce((n, f) => n + f.size, 0) });
  const [share, setShare] = useState<(AsyncManageLink & { expiresAt: number; maxDownloads: number }) | null>(null);
  const [err, setErr] = useState("");
  const started = useRef(false);
  const ctrl = useRef<AbortController | null>(null);
  const uploading = !share && !err;
  useLeaveGuard(uploading);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const ac = new AbortController();
    ctrl.current = ac;
    uploadAsync({
      files,
      ttl: choice.ttl,
      maxDownloads: choice.maxDownloads,
      password: password || undefined,
      message,
      signal: ac.signal,
      onProgress: (done, total) => setProgress({ done, total }),
    })
      .then((s) => setShare(s))
      .catch((e) => setErr(errText(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Abort only on a real unmount (StrictMode mounts, unmounts and remounts once in dev).
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setTimeout(() => {
        if (!mounted.current) ctrl.current?.abort();
      }, 0);
    };
  }, []);
  const pct = progress.total ? Math.floor((progress.done / progress.total) * 100) : 0;
  return (
    <div className="v3-result" data-testid="async-send-panel" data-state={share ? "ready" : err ? "error" : "uploading"}>
      <div className="v3-step">
        {t("async.sendTitle")} <Badge />
      </div>
      {uploading && (
        <>
          <div className="v3-status" data-testid="async-send-status" aria-live="polite">
            <span className="v3-pulse" />
            {progress.done === 0 ? t("async.starting") : t("async.encrypting", { done: formatBytes(progress.done), total: formatBytes(progress.total), pct })}
          </div>
          <progress className="fy-async-progress" max={100} value={pct} aria-label={t("async.sendTitle")} />
        </>
      )}
      {err && (
        <p className="pz-err" role="alert" data-testid="async-send-error">
          {err}
        </p>
      )}
      {share && (
        <>
          <p className="v3-ok" data-testid="async-send-ready" role="status">
            ✅ {t("async.ready")}
          </p>
          <ShareLinks link={share} password={password} />
          <StatusView link={share} initial={{ expiresAt: share.expiresAt, maxDownloads: share.maxDownloads, remaining: share.maxDownloads }} />
        </>
      )}
      <ul className="v3-muted" style={{ fontSize: ".8rem", textAlign: "left", paddingLeft: "1.1rem" }} data-testid="async-send-files">
        {files.map((f, i) => (
          <li key={`${f.name}-${i}`}>
            • {f.name} · {formatBytes(f.size)}
          </li>
        ))}
      </ul>
      <div className="pz-actions">
        <button type="button" className="pz-btn-ghost" data-testid="async-send-close" onClick={onStop}>
          {uploading ? t("common.cancel") : t("common.close")}
        </button>
      </div>
    </div>
  );
}

export function AsyncManagePanel({ hash }: { hash: string }) {
  const { t } = useTranslation();
  const link = useMemo(() => parseAsyncManageLink(hash), [hash]);
  if (!link)
    return (
      <div className="v3-result" data-testid="async-manage-panel">
        <p className="pz-err">{t("async.err.invalid")}</p>
      </div>
    );
  return (
    <div className="v3-result" data-testid="async-manage-panel">
      <div className="v3-step">
        {t("async.sendTitle")} <Badge />
      </div>
      <ShareLinks link={link} />
      <StatusView link={link} />
    </div>
  );
}

// ---------------------------------------------------------------------------

type RxStage = "loading" | "ready" | "unlocking" | "opened" | "downloading" | "done" | "error";

export function AsyncReceivePanel({ hash }: { hash: string }) {
  const { t } = useTranslation();
  const errText = useErrText();
  const link = useMemo(() => parseAsyncLink(hash), [hash]);
  const dl = useMemo(() => (link ? new AsyncDownload(link) : null), [link]);
  const fp = useShareFingerprint(link?.id, link?.secret);
  const [stage, setStage] = useState<RxStage>("loading");
  const [meta, setMeta] = useState<AsyncMeta | null>(null);
  const [manifest, setManifest] = useState<AsyncManifest | null>(null);
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<AsyncDownloadResult | null>(null);
  useLeaveGuard(stage === "downloading");

  useEffect(() => {
    if (!dl) {
      setStage("error");
      setErr(t("async.err.gone"));
      return;
    }
    dl.load()
      .then((m) => {
        setMeta(m);
        setStage("ready");
      })
      .catch((e) => {
        setErr(errText(e));
        setStage("error");
      });
  }, [dl]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async () => {
    if (!dl) return;
    setErr("");
    setStage("unlocking");
    try {
      setManifest(await dl.open(meta?.pw ? password : undefined));
      setStage("opened");
    } catch (e) {
      const code = (e as AsyncError).code;
      setErr(errText(e));
      setStage(code === "denied" || code === "challenge-expired" || code === "rate-limited" ? "ready" : "error");
    }
  };

  const save = async () => {
    if (!dl || !manifest) return;
    setErr("");
    let sink;
    try {
      sink = await chooseSink(manifest.files);
    } catch {
      return; // picker cancelled: stay on this step
    }
    setStage("downloading");
    try {
      const r = await dl.download(sink, (done, total) => setProgress({ done, total }));
      setResult(r);
      setStage("done");
    } catch (e) {
      setErr(errText(e));
      setStage("error");
    }
  };

  const pct = progress.total ? Math.floor((progress.done / progress.total) * 100) : 0;
  const memoryWarn = manifest && !canStreamToDisk(manifest.files.length) && manifest.totalSize > MEMORY_SINK_SOFT_LIMIT;
  return (
    <div className="v3-result" data-testid="async-receive-panel" data-stage={stage}>
      <div className="v3-step">
        {t("async.receiveTitle")} <Badge />
      </div>
      <p className="pz-protect-lead" data-testid="async-receive-lead">
        🔐 {t("async.receiveLead")}
      </p>
      <Fingerprint fp={fp} role="receiver" />
      {meta && stage !== "done" && <ExpiryCountdown expires={sec(meta.expiresAt)} testId="async-rx-expiry" />}
      {meta && stage !== "done" && (
        <p className="pz-peer" data-testid="async-rx-remaining">
          {meta.maxDownloads ? t("async.remaining", { count: dl?.remaining ?? meta.remaining ?? 0 }) : t("async.remainingUnlimited")}
          {" · "}
          {t("async.chunks", { size: formatBytes(meta.chunkCount * ASYNC_FRAME_MAX) })}
        </p>
      )}
      {stage === "loading" && (
        <div className="v3-status" aria-live="polite">
          <span className="v3-pulse" />
          {t("common.loading")}
        </div>
      )}
      {(stage === "ready" || stage === "unlocking") && meta && (
        <form
          className="fy-async-unlock"
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          {meta.pw && (
            <>
              <label htmlFor="async-pw">🔒 {t("async.passwordLabel")}</label>
              <input id="async-pw" type="password" autoComplete="off" data-testid="async-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <span className="pz-pw-hint">{t("async.passwordHint")}</span>
            </>
          )}
          {meta.maxDownloads > 0 && <p className="pz-pw-hint">{t("async.consumeNote")}</p>}
          <button type="submit" className="pz-btn" data-testid="async-open" disabled={stage === "unlocking" || (!!meta.pw && !password)}>
            {stage === "unlocking" ? t("async.unlocking") : t("async.download")}
          </button>
        </form>
      )}
      {(stage === "opened" || stage === "downloading" || stage === "done") && manifest && (
        <>
          {manifest.message && (
            <blockquote className="fy-async-message" data-testid="async-message">
              <strong>{t("async.message")} :</strong> {manifest.message}
            </blockquote>
          )}
          <ul className="v3-muted" style={{ fontSize: ".85rem", textAlign: "left", paddingLeft: "1.1rem" }} data-testid="async-rx-files">
            {manifest.files.map((f, i) => (
              <li key={i}>
                {stage === "done" ? "✅" : "•"} {f.name} · {formatBytes(f.size)}
              </li>
            ))}
          </ul>
        </>
      )}
      {stage === "opened" && (
        <>
          {memoryWarn && <div className="v3-warn">{t("p2p.memoryWarning")}</div>}
          <button type="button" className="pz-btn" data-testid="async-save" onClick={() => void save()}>
            💾 {t("async.download")}
          </button>
        </>
      )}
      {stage === "downloading" && (
        <>
          <div className="v3-status" data-testid="async-rx-status" aria-live="polite">
            <span className="v3-pulse" />
            {t("async.downloading", { done: formatBytes(progress.done), total: formatBytes(progress.total), pct })}
          </div>
          <progress className="fy-async-progress" max={100} value={pct} />
        </>
      )}
      {stage === "done" && result && (
        <>
          <p className="v3-ok" data-testid="async-rx-done" role="status">
            ✅ {t("async.done")}
          </p>
          <p className="fy-integrity-ok" data-testid="async-integrity-ok">
            🛡 {t("async.integrityOk")}
          </p>
          {result.deleted && <p className="pz-pw-hint" data-testid="async-deleted-after">🗑 {t("async.deletedAfter")}</p>}
          <ReceiptCard receipt={result.receipt} role="receiver" />
        </>
      )}
      {err && (
        <p className="pz-err" role="alert" data-testid="async-rx-error">
          {err}
        </p>
      )}
    </div>
  );
}
