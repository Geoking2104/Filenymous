import { describe, expect, it } from "vitest";
import fr from "../i18n/locales/fr.json";
import en from "../i18n/locales/en.json";
import { signReceipt } from "../protocol/receipt";
import { buildReceiptPdf, receiptFileName, receiptRows, type ReceiptLabels } from "./receiptExport";

const labels = (l: typeof fr): ReceiptLabels => ({
  title: l.receipt.pdfTitle,
  disclaimer: l.receipt.disclaimer,
  fields: l.receipt.fields,
  files: l.receipt.files,
  verifyHow: l.receipt.verifyHow,
  yes: l.receipt.yes,
  no: l.receipt.no,
});

describe("receipt export", async () => {
  const r = await signReceipt("123456ABC", "AAECAwQFBgcICQoLDA0ODw", {
    files: [{ size: 3, hash: "a".repeat(64) }],
    totalSize: 3,
    startedAt: "2026-12-07T10:00:00.000Z",
    downloadedAt: "2026-12-07T10:00:01.000Z",
    downloaderEphemeralId: "abcdefghijklmnop",
    passwordProtected: false,
    expires: 1999999999,
    resumed: 0,
  });

  it("builds a PDF in French (accents, WinAnsi) and English", async () => {
    for (const l of [fr, en]) {
      const pdf = await buildReceiptPdf(r, labels(l as typeof fr));
      expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe("%PDF-");
      expect(pdf.byteLength).toBeGreaterThan(1500);
    }
  });

  it("rows and file names carry no file name", () => {
    const rows = receiptRows(r, labels(fr));
    expect(rows.map(([k]) => k)).toContain(fr.receipt.fields.expires);
    expect(receiptFileName(r, "json")).toMatch(/^filenymous-receipt-2026-12-07-[0-9a-f]{8}\.json$/);
  });
});
