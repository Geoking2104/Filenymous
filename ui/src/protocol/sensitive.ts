/**
 * Sensitive file-name heuristic (FR-05.5). Client-side only: a regex on the
 * name, no server call, no telemetry. It only suggests (password, short
 * expiry, stop after the download); it never blocks.
 */
const SENSITIVE = [
  /pass(?:port|eport)/i,
  /\biban\b|\brib\b|relev[ée]\s*d.?identit[ée]\s*bancaire/i,
  /password|mots?[\s_-]*de[\s_-]*passe|\bmdp\b|passwd/i,
  /secret/i,
  /carte[\s_-]*(?:d.?identit[ée]|vitale|grise)|\bcni\b|identity[\s_-]*card|\bid[\s_-]*card\b/i,
  /bulletin[\s_-]*de[\s_-]*(?:paie|salaire)|fiche[\s_-]*de[\s_-]*paie|payslip|pay[\s_-]*stub/i,
  /avis[\s_-]*d.?imp[oô]t|tax[\s_-]*return/i,
  /private[\s_-]*key|\.(?:pem|key|p12|pfx|kdbx)$|id_(?:rsa|ed25519)\b|\.env$/i,
];

export function isSensitiveName(name: string): boolean {
  // Underscores / dots count as separators (passport_scan.pdf, my.iban.pdf).
  const n = String(name || "").normalize("NFC");
  const spaced = n.replace(/[_.]+/g, " ");
  return SENSITIVE.some((re) => re.test(n) || re.test(spaced));
}

export function sensitiveNames(names: string[]): string[] {
  return names.filter(isSensitiveName);
}
