import { useState } from "react";
import { useTranslation } from "react-i18next";
import { flag } from "../flags";
import { verifyReceipt, type ReceiptCheck, type TransferReceipt } from "../protocol/receipt";
import { downloadReceiptJson, downloadReceiptPdf, type ReceiptLabels } from "./receiptExport";

function useLabels(): ReceiptLabels {
  const { t } = useTranslation();
  const keys = ["shareIdHash", "totalSize", "startedAt", "downloadedAt", "downloaderEphemeralId", "passwordProtected", "expires", "resumed", "integrity", "alg", "signature"];
  return {
    title: t("receipt.pdfTitle"),
    disclaimer: t("receipt.disclaimer"),
    fields: Object.fromEntries(keys.map((k) => [k, t(`receipt.fields.${k}`)])),
    files: t("receipt.files"),
    verifyHow: t("receipt.verifyHow"),
    yes: t("receipt.yes"),
    no: t("receipt.no"),
  };
}

/**
 * FR-02.4: signed transfer receipt (Direct Transfer), shown to the receiver
 * at completion and to the sender once it arrived and verified.
 */
export default function ReceiptCard({ receipt, role, verified }: { receipt?: TransferReceipt; role: "sender" | "receiver"; verified?: boolean }) {
  const { t } = useTranslation();
  const labels = useLabels();
  const [busy, setBusy] = useState(false);
  if (!flag("RECEIPT_ENABLED") || !receipt) return null;
  const short = (h: string) => `${h.slice(0, 12)}…${h.slice(-6)}`;
  return (
    <div className="fy-receipt" data-testid={`receipt-${role}`} data-verified={verified === undefined ? "" : String(verified)}>
      <div className="fy-receipt-head">
        <strong>🧾 {t("receipt.title")}</strong>
        {role === "sender" && (
          <span className={verified ? "fy-receipt-ok" : "fy-receipt-bad"} data-testid="receipt-status">
            {verified ? t("receipt.verified") : t("receipt.notVerified")}
          </span>
        )}
      </div>
      <p className="fy-receipt-sub">
        {role === "receiver" ? t("receipt.receiverHint") : t("receipt.senderHint")}
      </p>
      <ul className="fy-receipt-files" data-testid="receipt-files">
        {receipt.files.map((f, i) => (
          <li key={i}>
            <code title={f.hash}>{short(f.hash)}</code>
          </li>
        ))}
      </ul>
      <div className="pz-actions">
        <button type="button" className="v3-btn-ghost" data-testid="receipt-json" onClick={() => downloadReceiptJson(receipt)}>
          {t("receipt.json")}
        </button>
        <button
          type="button"
          className="v3-btn-ghost"
          data-testid="receipt-pdf"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void downloadReceiptPdf(receipt, labels).finally(() => setBusy(false));
          }}
        >
          {t("receipt.pdf")}
        </button>
      </div>
      <p className="fy-receipt-disclaimer">{t("receipt.disclaimer")}</p>
    </div>
  );
}

/** Sender side: check a receipt file (JSON) against this share's link. */
export function ReceiptVerifier({ code, secret, expires }: { code: string; secret: string; expires?: number }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<ReceiptCheck | null>(null);
  if (!flag("RECEIPT_ENABLED")) return null;
  const onFile = async (file?: File) => {
    if (!file) return;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(await file.slice(0, 256 * 1024).text());
    } catch {
      parsed = null;
    }
    setResult(await verifyReceipt(parsed, code, secret, expires));
  };
  return (
    <details className="fy-receipt-verify" data-testid="receipt-verifier">
      <summary>{t("receipt.verifyTitle")}</summary>
      <p className="fy-receipt-sub">{t("receipt.verifyHint")}</p>
      <input type="file" accept="application/json,.json" data-testid="receipt-verify-input" onChange={(e) => void onFile(e.currentTarget.files?.[0])} />
      {result && (
        <p className={result.ok ? "fy-receipt-ok" : "fy-receipt-bad"} role="status" data-testid="receipt-verify-result" data-ok={String(result.ok)}>
          {result.ok ? t("receipt.checkOk") : t(`receipt.check.${result.reason}`)}
        </p>
      )}
    </details>
  );
}
