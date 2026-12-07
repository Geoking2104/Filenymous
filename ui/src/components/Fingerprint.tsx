import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { shareFingerprint, type ShareFingerprint } from "../protocol/fingerprint";

/** Computes the share fingerprint from the link parts (sender, or receiver with a full link). */
export function useShareFingerprint(code?: string, secret?: string, expires?: number): ShareFingerprint | null {
  const [fp, setFp] = useState<ShareFingerprint | null>(null);
  useEffect(() => {
    if (!code || !secret) {
      setFp(null);
      return;
    }
    let alive = true;
    void shareFingerprint(code, secret, expires).then((f) => alive && setFp(f)).catch(() => alive && setFp(null));
    return () => {
      alive = false;
    };
  }, [code, secret, expires]);
  return fp;
}

/** FR-05.1: 4 words + XXXX-XXXX that both sides compare before opening a sensitive file. */
export default function Fingerprint({ fp, role }: { fp: ShareFingerprint | null | undefined; role: "sender" | "receiver" }) {
  const { t } = useTranslation();
  if (!fp) return null;
  return (
    <div className="fy-fingerprint" data-testid={`fingerprint-${role}`} role="group" aria-label={t("safety.fingerprint.title")}>
      <div className="fy-fingerprint-head">🔏 {t("safety.fingerprint.title")}</div>
      <div className="fy-fingerprint-words" data-testid="fingerprint-words">{fp.words.join(" · ")}</div>
      <div className="fy-fingerprint-code" data-testid="fingerprint-code">{fp.code}</div>
      <p className="fy-fingerprint-hint">{t(role === "sender" ? "safety.fingerprint.senderHint" : "safety.fingerprint.receiverHint")}</p>
    </div>
  );
}
