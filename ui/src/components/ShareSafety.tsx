import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * FR-05.2: separate "Copy link" / "Copy password" actions (never one combined
 * button) and the two-channel advice. Local only: no event leaves the page.
 */
export function PasswordCopy({ password }: { password: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!password) return null;
  const copy = async () => {
    if (!(await writeClipboard(password))) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="fy-two-channel" data-testid="two-channel">
      <button type="button" className="v3-copy-btn" data-testid="copy-password" onClick={() => void copy()}>
        {copied ? `✓ ${t("safety.password.copied")}` : `🔑 ${t("safety.password.copy")}`}
      </button>
      <p className="fy-two-channel-hint" data-testid="two-channel-hint">{t("safety.password.hint")}</p>
    </div>
  );
}

/** FR-05.7: shown right after a link with a key in it was copied. */
export function CopiedLinkWarning({ show }: { show: boolean }) {
  const { t } = useTranslation();
  if (!show) return null;
  return (
    <p className="fy-copy-warning" role="status" data-testid="copy-warning">
      ⚠ {t("safety.copyWarning")}
    </p>
  );
}

/** FR-05.5: suggestion only (never blocks) when a file name looks sensitive. */
export function SensitiveHint({ names }: { names: string[] }) {
  const { t } = useTranslation();
  if (names.length === 0) return null;
  return (
    <div className="v3-warn fy-sensitive" role="note" data-testid="sensitive-hint">
      <strong>🛡 {t("safety.sensitive.title")}</strong>
      <p>{t("safety.sensitive.body", { names: names.slice(0, 3).join(", ") })}</p>
    </div>
  );
}

/** FR-05.3: link previews never consume a one-time secret. */
export function PreviewSafeBadge() {
  const { t } = useTranslation();
  return (
    <p className="fy-preview-safe" data-testid="preview-safe-badge" title={t("safety.previewSafe.detail")}>
      🛡 {t("safety.previewSafe.badge")}
    </p>
  );
}
