// @ts-expect-error plain ESM module without types
import { GUIDES } from "../seo/guides.mjs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM module without types
import * as seo from "../seo/render.mjs";
// @ts-expect-error plain ESM module without types
import { FEATURES, SITE } from "../seo/content.mjs";

const ORIGIN = "https://filenymous.eu";
const urlsIn = (s: string) => s.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];

describe("SEO / agent discoverability output", () => {
  it("sitemap lists absolute public URLs only: no fragment, no query, reciprocal hreflang", () => {
    const xml: string = seo.sitemapXml();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.length).toBe(2 * (4 + FEATURES.length + GUIDES.length)); // home, FAQ, security, transparency
    expect(new Set(locs).size).toBe(locs.length);
    for (const u of urlsIn(xml).filter((u) => u.startsWith(ORIGIN))) {
      expect(u).not.toMatch(/[#?]/);
      expect(u.startsWith(`${ORIGIN}/app/`)).toBe(true);
    }
    for (const { alt } of seo.pages()) {
      for (const l of ["fr", "en"]) expect(xml).toContain(`hreflang="${l}" href="${ORIGIN}${alt[l]}"`);
    }
  });

  it("every sitemap URL has a static page (or is the app)", () => {
    const pages = seo.staticPages() as Record<string, string>;
    for (const { alt } of seo.pages()) {
      for (const l of ["fr", "en"]) {
        const p: string = alt[l];
        if (p === SITE.app) continue;
        expect(pages[p.slice(SITE.app.length) + "index.html"], p).toBeTruthy();
      }
    }
  });

  it("static pages are self-contained HTML with canonical, hreflang, valid JSON-LD and no fragment links but documented entry points", () => {
    const pages = seo.staticPages() as Record<string, string>;
    for (const [name, html] of Object.entries(pages)) {
      expect(html, name).toMatch(/^<!DOCTYPE html>/);
      expect(html).toMatch(/<html lang="(fr|en)">/);
      expect(html).toContain('rel="canonical"');
      expect(html).toContain('hreflang="x-default"');
      expect(html).toMatch(/<h1>[^<]+<\/h1>/);
      for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) expect(() => JSON.parse(m[1])).not.toThrow();
      for (const u of urlsIn(html)) {
        const hash = u.split("#")[1]?.replace(/[.,;:]+$/, "");
        if (hash !== undefined) expect(["drop-new", "secret-new", "report-new", "wall-new", "safe", "document", "document-new"]).toContain(hash);
      }
      expect(html).not.toMatch(/file\.?pizza/i);
    }
  });

  it("robots.txt allows all public pages and names the main AI crawlers", () => {
    const r: string = seo.robotsTxt();
    expect(r).not.toMatch(/Disallow:\s*\/\S*/);
    for (const a of ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "PerplexityBot", "Google-Extended", "Applebot-Extended", "MistralAI-User", "GrokBot"]) expect(r).toContain(`User-agent: ${a}`);
    expect(r).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });

  it("llms.txt follows the llmstxt.org shape and warns about secrets and AI-created secrets", () => {
    const t: string = seo.llmsTxt();
    expect(t.split("\n")[0]).toBe("# Filenymous");
    expect(t).toMatch(/\n> .+/);
    expect(t).toMatch(/\n## Features\n/);
    expect(t).toMatch(/assistant and its provider see the plaintext/);
    expect(t).toContain("Document (editor and PDF)");
    expect(t).toMatch(/save as PDF or \.md/);

    const full: string = seo.llmsFullTxt();
    expect(full).toContain("#s:<id>/<key>");
    expect(full).not.toMatch(/#s:[A-Za-z0-9_-]{22}\//); // patterns only, never a real id
    expect(full.length).toBeLessThan(60_000);
  });

  it("app head carries FR title/description, OG image and parseable JSON-LD", () => {
    const h: string = seo.appHead();
    expect(h).toContain('<link rel="canonical" href="https://filenymous.eu/app/" />');
    expect(h).toContain('property="og:image" content="https://filenymous.eu/app/og/filenymous-og.png"');
    for (const m of h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) expect(JSON.parse(m[1])["@context"]).toBe("https://schema.org");
    expect(seo.homeBody("fr", { isApp: true })).toContain("<h1>Partage instantané et confidentiel, sans compte ni cloud.</h1>");
    expect(seo.homeBody("en", { isApp: false })).toContain("<h1>Instant share with confidence, no account, no cloud.</h1>");
    expect(h).toContain('"@type":"Organization"');
    expect(h).toContain('"@type":"WebSite"');
    expect(h).toContain("https://github.com/Geoking2104/Filenymous");
    expect(h).toContain("article:modified_time");
  });

  it("homepage answers first with figures, H2/H3, and no Holochain claim", () => {
    for (const l of ["fr", "en"] as const) {
      const html: string = seo.homeBody(l, { isApp: l === "fr" });
      expect(html).toMatch(/64 (Kio|KiB)/);
      expect(html).toContain("AES-256-GCM");
      expect((html.match(/<h2>/g) ?? []).length).toBeGreaterThanOrEqual(4);
      expect((html.match(/<h3>/g) ?? []).length).toBeGreaterThanOrEqual(3);
      expect(html).not.toMatch(/Holochain/);
    }
  });

  it("comparison pages expose criteria, limits, FAQ schema and official sources", () => {
    const pages = seo.staticPages() as Record<string, string>;
    for (const name of ["comparatif/filenymous-vs-wetransfer/index.html", "en/compare/filenymous-vs-wetransfer/index.html", "comparatif/filenymous-vs-airdrop/index.html", "en/compare/filenymous-vs-airdrop/index.html"]) {
      const html = pages[name];
      expect(html, name).toContain("FAQPage");
      expect(html).toContain("<h3>");
      expect(html).toMatch(/wetransfer\.com|support\.apple\.com/);
    }
    expect(pages["comparatif/filenymous-vs-airdrop/index.html"]).not.toContain("AirDrop pour le web");
    expect(pages["guides/envoyer-gros-fichier-sans-compte/index.html"]).toContain("64 Kio");
  });

  it("titles stay within 60 characters and discovery files stay factual", async () => {
    // @ts-expect-error plain ESM module without types
    const { FEATURES, UI, SECURITY, TRANSPARENCY } = await import("../seo/content.mjs");
    // @ts-expect-error plain ESM module without types
    const { GUIDES } = await import("../seo/guides.mjs");
    const titles = [UI.fr.homeTitle, UI.en.homeTitle, UI.fr.faqTitle, UI.en.faqTitle, SECURITY.fr.title, SECURITY.en.title, TRANSPARENCY.fr.title, TRANSPARENCY.en.title, ...FEATURES.flatMap((f: { fr: { title: string }; en: { title: string } }) => [f.fr.title, f.en.title]), ...GUIDES.flatMap((g: { fr: { title: string }; en: { title: string } }) => [g.fr.title, g.en.title])];
    for (const title of titles) expect(title.length, title).toBeLessThanOrEqual(60);
    // @ts-expect-error plain ESM module without types
    const { rootFiles } = await import("../seo/vite-plugin.mjs");
    const files = rootFiles() as Record<string, string>;
    expect(files[".well-known/ai.txt"]).toContain("Site-Name: Filenymous");
    expect(JSON.parse(files["ai/summary.json"]).summary.length).toBeLessThanOrEqual(800);
    expect(JSON.parse(files["ai/faq.json"]).faqs.length).toBeGreaterThan(3);
    expect(JSON.parse(files["ai/service.json"]).service.name).toBe("Filenymous");
    expect(seo.llmsTxt()).toContain("/app/guides/envoyer-gros-fichier-sans-compte/");
    expect(seo.llmsTxt()).toContain("does not use Holochain");
    expect(seo.llmsTxt()).not.toMatch(/Filenymous uses Holochain/);
  });
});

describe("static pages analytics", () => {
  it("reuse the exact privacy-guarded Umami block of index.html", async () => {
    // @ts-expect-error plain ESM module without types
    const { umamiSnippet } = await import("../seo/vite-plugin.mjs");
    const { readFileSync } = await import("node:fs");
    const snip: string = umamiSnippet(readFileSync(`${process.cwd()}/index.html`, "utf8"));
    expect(snip).toContain('data-exclude-hash", "true"');
    expect(snip).toContain('data-exclude-search", "true"');
    expect(snip).toContain('data-do-not-track", "true"');
    expect(snip).toContain("/^#(s:|report|wall)/");
    expect(snip).toContain("umami/script.js");
    expect(snip).toContain('addEventListener("load"');
    expect(snip).not.toMatch(/<script[^>]*\sdefer[^>]*umami\/script\.js/);
    const pages = seo.staticPages({ analytics: snip }) as Record<string, string>;
    for (const html of Object.values(pages)) expect(html).toContain(snip);
  });
});

describe("transparency page and security.txt (FR-07)", () => {
  it("renders FR + EN transparency pages, one section per service, linked from every footer", async () => {
    // @ts-expect-error plain ESM module without types
    const { TRANSPARENCY } = await import("../seo/content.mjs");
    const pages = seo.staticPages() as Record<string, string>;
    const fr = pages["transparence/index.html"];
    const en = pages["en/transparency/index.html"];
    expect(fr).toContain('<html lang="fr">');
    expect(en).toContain('<html lang="en">');
    for (const [html, l] of [[fr, "fr"], [en, "en"]] as const) {
      const d = TRANSPARENCY[l];
      expect((html.match(/class="fy-transparency"/g) ?? []).length).toBe(d.services.length);
      expect(html).toContain(d.labels.sees);
      expect(html).toContain(d.labels.notSees);
    }
    // Same services, same order in both languages.
    expect(TRANSPARENCY.fr.services.length).toBe(TRANSPARENCY.en.services.length);
    expect(fr).toContain("Ce que le serveur voit");
    expect(fr).toContain("code court seul");
    expect(pages["securite/index.html"]).toContain('href="/app/transparence/"');
    expect(pages["en/security/index.html"]).toContain('href="/app/en/transparency/"');
    expect(seo.sitemapXml()).toContain(`${ORIGIN}/app/transparence/`);
  });

  it("security.txt follows RFC 9116 and invents no PGP key", async () => {
    // @ts-expect-error plain ESM module without types
    const { securityTxt } = await import("../seo/content.mjs");
    // @ts-expect-error plain ESM module without types
    const { rootFiles } = await import("../seo/vite-plugin.mjs");
    const txt: string = securityTxt(new Date("2026-12-07T10:00:00Z"));
    expect(txt).toMatch(/^Contact: https:\/\/github\.com\/Geoking2104\/Filenymous\/security\/advisories\/new$/m);
    expect(txt).toMatch(/^Expires: 2027-12-07T00:00:00Z$/m);
    expect(txt).toMatch(/^Policy: https:\/\/github\.com\/Geoking2104\/Filenymous\/blob\/main\/SECURITY\.md$/m);
    expect(txt).toMatch(/^Canonical: https:\/\/filenymous\.eu\/\.well-known\/security\.txt$/m);
    expect(txt).not.toMatch(/^Encryption:/m);
    expect(txt).toContain("PLACEHOLDER");
    expect(Object.keys(rootFiles())).toContain(".well-known/security.txt");
  });
});

describe("docs/TRANSPARENCY.md", () => {
  it("is in sync with ui/seo/content.mjs (run node ui/scripts/gen-transparency-doc.mjs)", async () => {
    // @ts-expect-error plain ESM module without types
    const { transparencyMarkdown } = await import("../scripts/gen-transparency-doc.mjs");
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(`${process.cwd()}/../docs/TRANSPARENCY.md`, "utf8")).toBe(transparencyMarkdown());
  });
});
