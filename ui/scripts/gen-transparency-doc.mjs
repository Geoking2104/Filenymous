// Regenerates docs/TRANSPARENCY.md from ui/seo/content.mjs (TRANSPARENCY).
// Usage: node ui/scripts/gen-transparency-doc.mjs  (seo.test.ts checks it is in sync)
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TRANSPARENCY } from "../seo/content.mjs";

export function transparencyMarkdown() {
  let md = "# Transparency — what servers see / Transparence — ce que voient les serveurs\n\n"
    + "Public pages: <https://filenymous.eu/app/en/transparency/> · <https://filenymous.eu/app/transparence/>\n\n"
    + "**Source of truth:** `ui/seo/content.mjs` (`TRANSPARENCY`). This file is generated from it by\n"
    + "`node ui/scripts/gen-transparency-doc.mjs`; update both in the same PR whenever what a server\n"
    + "can see changes (spec FR-07.3, Definition of Done).\n\n";
  for (const l of ["en", "fr"]) {
    const d = TRANSPARENCY[l];
    md += `## ${d.h1}\n\n${d.lead}\n\n`;
    for (const s of d.services) {
      const list = (arr) => arr.map((x) => `  - ${x}`).join("\n");
      md += `### ${s.name}\n\n- **${d.labels.sees}**:\n${list(s.sees)}\n- **${d.labels.notSees}**:\n${list(s.notSees)}\n- **${d.labels.stored}**:\n${list(s.stored)}\n\n`;
    }
    md += d.outro.map((x) => `> ${x}`).join("\n>\n") + "\n\n";
  }
  return md.trimEnd() + "\n";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(dirname(fileURLToPath(import.meta.url)), "../../docs/TRANSPARENCY.md");
  writeFileSync(out, transparencyMarkdown());
  console.log(`wrote ${out}`);
}
