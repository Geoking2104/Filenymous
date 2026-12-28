import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useI18n } from "@/lib/talk/i18n";

import { inviteUrl, regenerateInvite, type Circle } from "@/lib/talk/model";

function printSheet(name: string, svg: string, copy: { brand: string; scan: string; note: string }) {
  const win = window.open("", "_blank", "noopener,width=520,height=760");
  if (!win) return;
  const doc = win.document;
  doc.title = name;
  const style = doc.createElement("style");
  style.textContent =
    "body{margin:0;padding:48px 40px;color:#141414;background:#f4f1ea;font-family:Georgia,serif}" +
    "p{font-family:system-ui,sans-serif}h1{font-weight:500;font-size:42px;margin:0 0 8px}" +
    ".meta{font:12px system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase}" +
    ".qr{width:240px;height:240px;margin:28px 0;background:#fff}.qr svg{width:100%;height:100%}";
  doc.head.append(style);
  const meta = doc.createElement("p");
  meta.className = "meta";
  meta.textContent = copy.brand;
  const title = doc.createElement("h1");
  title.textContent = name;
  const lead = doc.createElement("p");
  lead.textContent = copy.scan;
  const qr = doc.createElement("div");
  qr.className = "qr";
  if (svg.trim().startsWith("<svg")) qr.innerHTML = svg;
  const note = doc.createElement("p");
  note.textContent = copy.note;
  doc.body.append(meta, title, lead, qr, note);
  win.focus();
  win.print();
}


export function Poster({
  circle,
  open,
  onOpenChange,
  canRevoke,
}: {
  circle: Circle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canRevoke: boolean;
}) {
  const { t, intl } = useI18n();
  const url = typeof window === "undefined" ? "" : inviteUrl(circle);
  const [svg, setSvg] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !url) return;
    let alive = true;
    void import("qrcode").then(async (QR) => {
      const toString = QR.toString ?? QR.default.toString;
      const markup = await toString(url, {
        type: "svg",
        margin: 1,
        color: { dark: "#243040", light: "#ffffff" },
        errorCorrectionLevel: "M",
      });
      if (alive) setSvg(markup);
    });
    return () => {
      alive = false;
    };
  }, [open, url]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  function printPoster() {
    printSheet(circle.name, svg, { brand: t("poster.brand"), scan: t("poster.scan"), note: t("poster.note") });
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={circle.name}
      description={t("poster.desc")}
    >
      <div className="border-line mx-auto mb-4 size-52 rounded-xl border bg-surface p-2" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-muted mb-4 text-sm break-all">{url}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void copy()}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? t("poster.copied") : t("poster.copy")}
        </Button>
        <Button variant="line" onClick={printPoster} disabled={!svg}>
          {t("poster.print")}
        </Button>
        {canRevoke ? (
          <Button variant="quiet" onClick={() => regenerateInvite(circle.id)}>
            {t("poster.revoke")}
          </Button>
        ) : null}
      </div>
      <p className="text-subtle mt-4 text-sm">
        {t("poster.uses", {
          count: circle.inviteUses,
          max: circle.inviteMax,
          date: new Intl.DateTimeFormat(intl, { dateStyle: "medium" }).format(circle.inviteExp),
        })}
      </p>
    </Modal>
  );
}
