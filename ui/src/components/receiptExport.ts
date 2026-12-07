import type { TransferReceipt } from "../protocol/receipt";

export interface ReceiptLabels {
  title: string;
  disclaimer: string;
  fields: Record<string, string>;
  files: string;
  verifyHow: string;
  yes: string;
  no: string;
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const receiptFileName = (r: TransferReceipt, ext: "json" | "pdf") =>
  `filenymous-receipt-${r.downloadedAt.slice(0, 10)}-${r.shareIdHash.slice(0, 8)}.${ext}`;

export function downloadReceiptJson(r: TransferReceipt) {
  save(new Blob([`${JSON.stringify(r, null, 2)}\n`], { type: "application/json" }), receiptFileName(r, "json"));
}

/** Text lines of the receipt, also used for the PDF (no file names: privacy). */
export function receiptRows(r: TransferReceipt, L: ReceiptLabels): Array<[string, string]> {
  return [
    [L.fields.shareIdHash, r.shareIdHash],
    [L.fields.totalSize, `${r.totalSize} B`],
    [L.fields.startedAt, r.startedAt],
    [L.fields.downloadedAt, r.downloadedAt],
    [L.fields.downloaderEphemeralId, r.downloaderEphemeralId],
    [L.fields.passwordProtected, r.passwordProtected ? L.yes : L.no],
    ...(r.expires ? ([[L.fields.expires, new Date(r.expires * 1000).toISOString()]] as Array<[string, string]>) : []),
    [L.fields.resumed, String(r.resumed)],
    [L.fields.integrity, r.integrity],
    [L.fields.alg, r.alg],
  ];
}

/** PDF export (pdf-lib, MIT, already a dependency; loaded on demand). */
export async function downloadReceiptPdf(r: TransferReceipt, L: ReceiptLabels) {
  const bytes = await buildReceiptPdf(r, L);
  save(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), receiptFileName(r, "pdf"));
}

export async function buildReceiptPdf(r: TransferReceipt, L: ReceiptLabels): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(L.title);
  doc.setProducer("Filenymous");
  doc.setCreator("Filenymous");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  let page = doc.addPage([595.28, 841.89]);
  const M = 50;
  let y = 790;
  const width = 595.28 - 2 * M;
  const ensure = (h: number) => {
    if (y - h < M) {
      page = doc.addPage([595.28, 841.89]);
      y = 790;
    }
  };
  const wrap = (text: string, f: typeof font, size: number, w: number) => {
    const out: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(next, size) > w && line) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  };
  const para = (text: string, f = font, size = 10, color = rgb(0.1, 0.1, 0.12)) => {
    for (const l of wrap(text, f, size, width)) {
      ensure(size + 4);
      page.drawText(l, { x: M, y, size, font: f, color });
      y -= size + 4;
    }
  };
  para(L.title, bold, 18);
  y -= 6;
  para(L.disclaimer, font, 9, rgb(0.45, 0.25, 0.05));
  y -= 8;
  for (const [k, v] of receiptRows(r, L)) {
    ensure(26);
    page.drawText(k, { x: M, y, size: 9, font: bold });
    y -= 12;
    page.drawText(v, { x: M, y, size: 8.5, font: mono });
    y -= 14;
  }
  y -= 4;
  para(L.files, bold, 11);
  r.files.forEach((f, i) => {
    ensure(26);
    page.drawText(`#${i + 1} · ${f.size} B`, { x: M, y, size: 9, font });
    y -= 12;
    page.drawText(f.hash, { x: M, y, size: 8.5, font: mono });
    y -= 14;
  });
  y -= 4;
  para(L.fields.signature, bold, 11);
  ensure(14);
  page.drawText(r.signature, { x: M, y, size: 8.5, font: mono });
  y -= 22;
  para(L.verifyHow, font, 9);
  y -= 6;
  para("JSON :", bold, 9);
  for (const l of JSON.stringify(r).match(/.{1,92}/g) ?? []) {
    ensure(11);
    page.drawText(l, { x: M, y, size: 7, font: mono, color: rgb(0.3, 0.3, 0.35) });
    y -= 9;
  }
  return doc.save();
}
