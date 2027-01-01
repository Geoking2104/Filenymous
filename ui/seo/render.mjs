/** Static SEO / agent-discoverability renderers (pure functions, no I/O). */
import { SITE, FEATURES, FAQ, UI, HOME, SECURITY, TRANSPARENCY, abs } from "./content.mjs";
import { GUIDES } from "./guides.mjs";

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LANGS = ["fr", "en"];

/** Public paths (always with a trailing slash, never a fragment). */
export const paths = {
  home: { fr: SITE.app, en: `${SITE.app}en/` },
  faq: { fr: `${SITE.app}faq/`, en: `${SITE.app}en/faq/` },
  security: { fr: `${SITE.app}${SECURITY.slug.fr}/`, en: `${SITE.app}en/${SECURITY.slug.en}/` },
  transparency: { fr: `${SITE.app}${TRANSPARENCY.slug.fr}/`, en: `${SITE.app}en/${TRANSPARENCY.slug.en}/` },
  guide: (g, l) => (l === "fr" ? `${SITE.app}${g.slug.fr}/` : `${SITE.app}en/${g.slug.en}/`),
  feature: (f, l) => (l === "fr" ? `${SITE.app}fonctionnalites/${f.slug.fr}/` : `${SITE.app}en/features/${f.slug.en}/`),
};
const appUrl = (l, hash = "") => abs(SITE.app) + (l === "en" ? "?lang=en" : "") + (hash && hash !== "#" ? hash : "");
const ctaHref = (f, l) => (f.id === "cli" ? SITE.npm : f.id === "extension" ? `${SITE.repo}/tree/main/extension` : appUrl(l, f.cta?.[l]));

/** Every public page, for the sitemap and hreflang. */
export function pages() {
  const out = [{ key: "home", alt: paths.home }, { key: "faq", alt: paths.faq }, { key: "security", alt: paths.security }, { key: "transparency", alt: paths.transparency }];
  for (const f of FEATURES) out.push({ key: `feature:${f.id}`, alt: { fr: paths.feature(f, "fr"), en: paths.feature(f, "en") } });
  for (const g of GUIDES) out.push({ key: `guide:${g.id}`, alt: { fr: paths.guide(g, "fr"), en: paths.guide(g, "en") } });
  return out;
}

export function hreflangLinks(alt) {
  return [
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${abs(alt[l])}" />`),
    `<link rel="alternate" hreflang="x-default" href="${abs(alt.fr)}" />`,
  ].join("\n    ");
}

const ORG_ID = `${SITE.origin}/`;
const WEBSITE_ID = abs(SITE.app);
const LOGO = abs(`${SITE.app}icons/icon-512.png`);

/** Profiles that exist and are already cited by the site. No invented networks. */
export const SAME_AS = [SITE.repo, SITE.npm];

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE.name,
    url: abs(SITE.app),
    logo: LOGO,
    description: "Free, open-source (MIT) browser tools for end-to-end encrypted peer-to-peer sharing. No account, no file storage.",
    sameAs: SAME_AS,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "security",
      url: `${SITE.repo}/security/advisories/new`,
      availableLanguage: ["fr", "en"],
    },
  };
}

export function websiteJsonLd(l) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE.name,
    url: abs(paths.home[l]),
    inLanguage: ["fr", "en"],
    dateModified: SITE.updated,
    publisher: { "@id": ORG_ID },
  };
}

const organization = { "@id": ORG_ID, "@type": "Organization", name: SITE.name, url: abs(SITE.app) };

export function webAppJsonLd(l) {
  const t = UI[l];
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    "@id": abs(SITE.app),
    name: SITE.name,
    url: abs(paths.home[l]),
    alternateName: l === "fr" ? "AirDrop pour le web, multiplateforme" : "AirDrop for the web, cross-platform",
    description: t.homeDescription,
    inLanguage: ["fr", "en"],
    applicationCategory: "UtilitiesApplication",
    applicationSubCategory: l === "fr" ? "Transfert de fichiers chiffré" : "Encrypted file transfer",
    operatingSystem: "Any (web browser)",
    browserRequirements: "Requires a WebRTC-capable browser (Chrome, Firefox, Safari, Edge).",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    license: "https://opensource.org/licenses/MIT",
    codeRepository: SITE.repo,
    featureList: FEATURES.map((f) => f[l].name),
    dateModified: SITE.updated,
    publisher: organization,
  };
}

export function featureJsonLd(f, l) {
  const d = f[l];
  if (f.id === "cli") {
    return {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "filenymous (CLI)",
      url: abs(paths.feature(f, l)),
      description: d.description,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Linux, macOS, Windows (Node.js ≥ 18.17)",
      softwareRequirements: "Node.js >= 18.17",
      downloadUrl: SITE.npm,
      installUrl: SITE.npm,
      license: "https://opensource.org/licenses/MIT",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      inLanguage: l,
      dateModified: SITE.updated,
      publisher: organization,
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: d.title,
    url: abs(paths.feature(f, l)),
    description: d.description,
    inLanguage: l,
    dateModified: SITE.updated,
    isPartOf: { "@id": abs(SITE.app) },
    about: { "@type": "WebApplication", "@id": abs(SITE.app), name: SITE.name },
    mainEntity: {
      "@type": "HowTo",
      name: d.name,
      step: d.howto.map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: s })),
    },
  };
}

export function faqJsonLd(l) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: l,
    mainEntity: FAQ[l].map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

export function breadcrumbJsonLd(l, name, url) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Filenymous", item: abs(paths.home[l]) },
    { "@type": "ListItem", position: 2, name, item: abs(url) },
  ] };
}

export function guideJsonLd(g, l) {
  const d = g[l];
  const url = abs(paths.guide(g, l));
  if (g.id === "agents") {
    return { "@context": "https://schema.org", "@type": "TechArticle", headline: d.h1, description: d.description, inLanguage: l, url, dateModified: SITE.updated, about: { "@id": abs(SITE.app) }, publisher: organization,
      mentions: { "@type": "SoftwareApplication", name: "filenymous (CLI, MCP server)", applicationCategory: "DeveloperApplication", operatingSystem: "Linux, macOS, Windows (Node.js >= 18.17)", downloadUrl: SITE.npm, license: "https://opensource.org/licenses/MIT", offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" } } };
  }
  if (g.id === "large-file") {
    return { "@context": "https://schema.org", "@type": "TechArticle", headline: d.h1, description: d.description, inLanguage: l, url, dateModified: SITE.updated, about: { "@id": abs(SITE.app) }, publisher: organization };
  }
  return { "@context": "https://schema.org", "@type": "WebPage", name: d.h1, headline: d.h1, description: d.description, inLanguage: l, url, dateModified: SITE.updated, isPartOf: { "@id": abs(SITE.app) }, about: { "@type": "WebApplication", "@id": abs(SITE.app), name: SITE.name } };
}

export function guideFaqJsonLd(g, l) {
  const faq = g[l].faq;
  if (!faq) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: l,
    mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

export function guideBody(g, l) {
  const t = UI[l];
  const d = g[l];
  const alt = { fr: paths.guide(g, "fr"), en: paths.guide(g, "en") };
  const li = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const cta = g.id === "agents" ? SITE.npm : appUrl(l);
  const table = d.rows ? `<h2>${l === "fr" ? "Comparaison" : "Comparison"}</h2><table><thead><tr>${d.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead><tbody>${d.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join("")}</tbody></table>` : "";
  const criteria = d.criteria ? `<h2>${l === "fr" ? "Critères de décision" : "Decision criteria"}</h2>${d.criteria.map((c) => `<h3>${esc(c.h)}</h3><p>${esc(c.p)}</p>`).join("")}` : "";
  const faq = d.faq ? `<h2>${t.faq}</h2><dl>${d.faq.map(([q, a]) => `<dt><h3>${esc(q)}</h3></dt><dd><p>${esc(a)}</p></dd>`).join("")}</dl>` : "";
  const sources = d.sources ? `<h2>${l === "fr" ? "Sources" : "Sources"}</h2><ul>${d.sources.map(([name, href]) => `<li><a href="${esc(href)}">${esc(name)}</a></li>`).join("")}</ul>` : "";
  const more = GUIDES.filter((o) => o !== g).map((o) => `<li><a href="${paths.guide(o, l)}">${esc(o[l].h1)}</a></li>`).join("");
  return `<main class="fy-static">
<nav><a href="${paths.home[l]}">← ${t.home}</a><a href="${paths.faq[l]}">${t.faq}</a></nav>
<h1>${esc(d.h1)}</h1>
<p>${esc(d.lead)}</p>
<a class="fy-cta" href="${cta}">${esc(d.cta)}</a>
${criteria}${table}${d.when ? `<h2>${l === "fr" ? "Lequel choisir ?" : "Which one to choose?"}</h2>${li(d.when)}` : ""}${d.facts ? `<h2>${t.facts}</h2>${li(d.facts)}` : ""}${d.limits ? `<h2>${d.rows || g.id === "large-file" ? (l === "fr" ? "Limites de Filenymous" : "Limits of Filenymous") : t.limits}</h2>${li(d.limits)}` : ""}${d.howto ? `<h2>${t.howto}</h2><ol>${d.howto.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}${faq}${sources}
<h2>${l === "fr" ? "Voir aussi" : "See also"}</h2><ul>${more}<li><a href="${paths.feature(FEATURES[0], l)}">${esc(FEATURES[0][l].name)}</a></li><li><a href="${paths.security[l]}">${esc(SECURITY[l].h1)}</a></li><li><a href="${paths.transparency[l]}">${esc(TRANSPARENCY[l].h1)}</a></li></ul>
<p><small>${t.updated} ${SITE.updated}</small></p>
${footer(l, alt)}
</main>`;
}

const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;

/** <head> tags shared by every page. */
export function headTags({ l, title, description, alt, canonical, jsonld = [] }) {
  const img = abs(`${SITE.app}og/filenymous-og.png`);
  return [
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${abs(canonical)}" />`,
    hreflangLinks(alt),
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE.name}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${abs(canonical)}" />`,
    `<meta property="og:image" content="${img}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:locale" content="${l === "fr" ? "fr_FR" : "en_US"}" />`,
    `<meta property="og:locale:alternate" content="${l === "fr" ? "en_US" : "fr_FR"}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${img}" />`,
    `<link rel="alternate" type="text/markdown" title="llms.txt" href="${abs("/llms.txt")}" />`,
    `<meta property="article:modified_time" content="${SITE.updated}" />`,
    ld(organizationJsonLd()),
    ld(websiteJsonLd(l)),
    ...jsonld.map(ld),
  ].join("\n    ");
}

export const STATIC_CSS = `.fy-static{font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;max-width:860px;margin:0 auto;padding:2rem 1.25rem 3rem}
.fy-static a{color:#4f46e5}.fy-static h1{font-size:2rem;line-height:1.2;margin:.5rem 0}.fy-static h2{font-size:1.25rem;margin:1.8rem 0 .6rem}
.fy-static ul{padding-left:1.2rem}.fy-static li{margin:.3rem 0}.fy-benefits dt{font-weight:700;margin-top:.7rem}.fy-benefits dd{margin:.15rem 0 0 0}.fy-benefits .fy-caveat{margin-top:1rem;padding:.7rem .9rem;border-left:3px solid #d97706;background:rgba(217,119,6,.08);border-radius:6px}.fy-static .fy-cta{display:inline-block;margin:.8rem 0;padding:.6rem 1.1rem;border-radius:999px;background:#4f46e5;color:#fff;text-decoration:none;font-weight:600}
.fy-static table{border-collapse:collapse;width:100%;margin:1rem 0;font-size:.95rem}.fy-static th,.fy-static td{border:1px solid #cbd5e1;padding:.45rem .6rem;text-align:left;vertical-align:top}
.fy-static nav{font-size:.9rem;display:flex;gap:1rem;flex-wrap:wrap}.fy-static footer{margin-top:2.5rem;font-size:.85rem;color:#475569}
.fy-static h3{font-size:1rem;margin:1rem 0 .3rem;color:#334155}.fy-static .fy-transparency{border-top:1px solid #e2e8f0;margin-top:1.4rem}
@media (prefers-color-scheme:dark){.fy-static{color:#e2e8f0}.fy-static a{color:#a5b4fc}.fy-static footer{color:#94a3b8}.fy-static h3{color:#cbd5e1}.fy-static .fy-transparency{border-top-color:#1e293b}.fy-static th,.fy-static td{border-color:#334155}}`;

function footer(l, alt) {
  const t = UI[l];
  const o = l === "fr" ? "en" : "fr";
  return `<footer><p><a href="${alt[o]}" hreflang="${o}" lang="${o}">${t.other}</a> · <a href="${SITE.repo}">${t.source} (GitHub, MIT)</a> · <a href="${SITE.npm}">npm</a> · <a href="${paths.security[l]}">${SECURITY[l].h1}</a> · <a href="${paths.transparency[l]}">${TRANSPARENCY[l].h1}</a> · <a href="${abs("/.well-known/security.txt")}">${l === "fr" ? "Contact sécurité" : "Security contact"}</a> · <a href="/llms.txt">llms.txt</a> · <a href="https://geoking2104.github.io/autonymous.me/" target="_blank" rel="noopener">autonymous.me</a></p><p>${t.legal}</p></footer>`;
}

/** Prerendered home content (also the body of /app/en/). React replaces it on mount. */
export function homeBody(l, { isApp }) {
  const t = UI[l];
  const h = HOME[l];
  const items = FEATURES.map((f) => `<li><a href="${paths.feature(f, l)}"><strong>${esc(f[l].name)}</strong></a> — ${esc(f[l].lead)}</li>`).join("");
  const faq = FAQ[l].slice(0, 5).map(([q, a]) => `<dt><h3>${esc(q)}</h3></dt><dd>${esc(a)}</dd>`).join("");
  const sections = h.sections.map((s) => `<h2>${esc(s.h2)}</h2>${s.items.map((item) => `<h3>${esc(item.h3)}</h3><p>${esc(item.p)}</p>`).join("")}`).join("");
  return `<main class="fy-static" data-prerender="home">
<nav><a href="${paths.home.fr}" hreflang="fr">FR</a><a href="${paths.home.en}" hreflang="en">EN</a><a href="${paths.faq[l]}">${t.faq}</a><a href="${paths.security[l]}">${esc(SECURITY[l].h1)}</a></nav>
<h1>${esc(t.hero)}</h1>
<p>${esc(h.answer)}</p>
${isApp ? "" : `<a class="fy-cta" href="${appUrl(l)}">${t.open}</a>`}
${sections}
<h2>${esc(h.numbersTitle)}</h2>
<ul>${h.numbers.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
<h2>${esc(h.limitsTitle)}</h2>
<ul>${h.limits.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
<h2>${t.services}</h2>
<ul>${items}</ul>
<h2>${l === "fr" ? "Comparatifs, guides et agents IA" : "Comparisons, guides and AI agents"}</h2>
<ul>${GUIDES.map((g) => `<li><a href="${paths.guide(g, l)}">${esc(g[l].h1)}</a></li>`).join("")}</ul>
<h2>${t.faq}</h2>
<dl>${faq}</dl>
<p><a href="${paths.faq[l]}">${t.faq} →</a></p>
<h2>${t.about}</h2>
<p>${esc(h.about)}</p>
<p><a href="${SITE.repo}">GitHub</a> · <a href="${paths.security[l]}">${esc(SECURITY[l].h1)}</a> · <a href="${paths.transparency[l]}">${esc(TRANSPARENCY[l].h1)}</a> · <a href="${abs("/.well-known/security.txt")}">security.txt</a></p>
${footer(l, paths.home)}
</main>`;
}

/** Detailed benefits section (Sharewall): headline, intro, items and an explicit caveat. */
function benefitsBlock(b) {
  return `<section class="fy-benefits" id="benefits">
<h2>${esc(b.title)}</h2>
<p>${esc(b.intro)}</p>
<dl>${b.items.map((x) => `<dt>${esc(x.h)}</dt><dd>${esc(x.p)}</dd>`).join("")}</dl>
<p class="fy-caveat"><strong>⚠</strong> ${esc(b.caveat)}</p>
</section>`;
}

export function featureBody(f, l) {
  const t = UI[l];
  const d = f[l];
  const li = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const others = FEATURES.filter((o) => o !== f).map((o) => `<li><a href="${paths.feature(o, l)}">${esc(o[l].name)}</a></li>`).join("");
  const alt = { fr: paths.feature(f, "fr"), en: paths.feature(f, "en") };
  return `<main class="fy-static">
<nav><a href="${paths.home[l]}">← ${t.home}</a><a href="${paths.faq[l]}">${t.faq}</a></nav>
<h1>${esc(d.name)}</h1>
<p>${esc(d.lead)}</p>
<a class="fy-cta" href="${ctaHref(f, l)}">${esc(d.cta)}</a>
${d.benefits ? benefitsBlock(d.benefits) : ""}
<h2>${t.facts}</h2>${li(d.facts)}
<h2>${t.limits}</h2>${li(d.limits)}
<h2>${t.howto}</h2><ol>${d.howto.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
<h2>${t.allFeatures}</h2><ul>${others}</ul>
<p><small>${t.updated} ${SITE.updated}</small></p>
${footer(l, alt)}
</main>`;
}

export function faqBody(l) {
  const t = UI[l];
  return `<main class="fy-static">
<nav><a href="${paths.home[l]}">← ${t.home}</a></nav>
<h1>${t.faq}</h1>
<dl>${FAQ[l].map(([q, a]) => `<dt><h2>${esc(q)}</h2></dt><dd><p>${esc(a)}</p></dd>`).join("")}</dl>
${footer(l, paths.faq)}
</main>`;
}

export function securityBody(l) {
  const t = UI[l];
  const d = SECURITY[l];
  const secs = d.sections.map(([h, items]) => `<h2>${esc(h)}</h2><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`).join("\n");
  return `<main class="fy-static">
<nav><a href="${paths.home[l]}">← ${t.home}</a><a href="${paths.faq[l]}">${t.faq}</a></nav>
<h1>${esc(d.h1)}</h1>
<p>${esc(d.lead)}</p>
${secs}
<p><small>${t.updated} ${SITE.updated}</small></p>
${footer(l, paths.security)}
</main>`;
}

export function transparencyBody(l) {
  const t = UI[l];
  const d = TRANSPARENCY[l];
  const li = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const secs = d.services
    .map((svc) => `<section class="fy-transparency"><h2>${esc(svc.name)}</h2>
<h3>${esc(d.labels.sees)}</h3>${li(svc.sees)}
<h3>${esc(d.labels.notSees)}</h3>${li(svc.notSees)}
<h3>${esc(d.labels.stored)}</h3>${li(svc.stored)}</section>`)
    .join("\n");
  return `<main class="fy-static" data-page="transparency">
<nav><a href="${paths.home[l]}">← ${t.home}</a><a href="${paths.security[l]}">${esc(SECURITY[l].h1)}</a><a href="${paths.faq[l]}">${t.faq}</a></nav>
<h1>${esc(d.h1)}</h1>
<p>${esc(d.lead)}</p>
${secs}
${li(d.outro)}
<p><small>${t.updated} ${SITE.updated}</small></p>
${footer(l, paths.transparency)}
</main>`;
}

export function transparencyJsonLd(l) {
  return { "@context": "https://schema.org", "@type": "TechArticle", headline: TRANSPARENCY[l].h1, description: TRANSPARENCY[l].description, inLanguage: l, url: abs(paths.transparency[l]), dateModified: SITE.updated, about: { "@id": abs(SITE.app) }, publisher: organization };
}

export function securityJsonLd(l) {
  return { "@context": "https://schema.org", "@type": "TechArticle", headline: SECURITY[l].h1, description: SECURITY[l].description, inLanguage: l, url: abs(paths.security[l]), dateModified: SITE.updated, about: { "@id": abs(SITE.app) }, publisher: organization };
}

/** Standalone static pages only (not the app shell): follow the OS theme, dark background included. */
const STATIC_PAGE_CSS = `:root{color-scheme:light dark}@media (prefers-color-scheme:dark){body{background:#0b1020}}`;

/** A complete static page (feature, FAQ, EN home). */
export function staticPage({ l, title, description, alt, canonical, jsonld, body, analytics = "" }) {
  return `<!DOCTYPE html>
<html lang="${l}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    ${headTags({ l, title, description, alt, canonical, jsonld })}
    <link rel="icon" type="image/svg+xml" href="${SITE.app}icons/icon.svg" />
    <style>${STATIC_CSS}${STATIC_PAGE_CSS}</style>${analytics ? `\n    ${analytics}` : ""}
  </head>
  <body>
${body}
  </body>
</html>
`;
}

/** All static pages to emit under /app/ (path relative to /app/ → html). */
export function staticPages({ analytics = "" } = {}) {
  const out = {};
  const rel = (p) => p.slice(SITE.app.length) + "index.html";
  out[rel(paths.home.en)] = staticPage({
    l: "en", title: UI.en.homeTitle, description: UI.en.homeDescription, alt: paths.home, canonical: paths.home.en,
    jsonld: [webAppJsonLd("en"), faqJsonLd("en")], body: homeBody("en", { isApp: false }), analytics,
  });
  for (const l of LANGS) {
    out[rel(paths.security[l])] = staticPage({ l, title: SECURITY[l].title, description: SECURITY[l].description, alt: paths.security, canonical: paths.security[l], jsonld: [securityJsonLd(l), breadcrumbJsonLd(l, SECURITY[l].h1, paths.security[l])], body: securityBody(l), analytics });
    out[rel(paths.transparency[l])] = staticPage({ l, title: TRANSPARENCY[l].title, description: TRANSPARENCY[l].description, alt: paths.transparency, canonical: paths.transparency[l], jsonld: [transparencyJsonLd(l), breadcrumbJsonLd(l, TRANSPARENCY[l].h1, paths.transparency[l])], body: transparencyBody(l), analytics });
    out[rel(paths.faq[l])] = staticPage({ l, title: UI[l].faqTitle, description: UI[l].faqDescription, alt: paths.faq, canonical: paths.faq[l], jsonld: [faqJsonLd(l), breadcrumbJsonLd(l, UI[l].faq, paths.faq[l])], body: faqBody(l), analytics });
    for (const f of FEATURES) {
      const alt = { fr: paths.feature(f, "fr"), en: paths.feature(f, "en") };
      out[rel(alt[l])] = staticPage({ l, title: f[l].title, description: f[l].description, alt, canonical: alt[l], jsonld: [featureJsonLd(f, l), breadcrumbJsonLd(l, f[l].name, alt[l])], body: featureBody(f, l), analytics });
    }
    for (const g of GUIDES) {
      const alt = { fr: paths.guide(g, "fr"), en: paths.guide(g, "en") };
      const faqLd = guideFaqJsonLd(g, l);
      out[rel(alt[l])] = staticPage({ l, title: g[l].title, description: g[l].description, alt, canonical: alt[l], jsonld: [guideJsonLd(g, l), ...(faqLd ? [faqLd] : []), breadcrumbJsonLd(l, g[l].h1, alt[l])], body: guideBody(g, l), analytics });
    }
  }
  return out;
}

export function sitemapXml() {
  const urls = pages().flatMap(({ alt }) =>
    LANGS.map((l) => `  <url>\n    <loc>${abs(alt[l])}</loc>\n    <lastmod>${SITE.updated}</lastmod>\n${LANGS.map((o) => `    <xhtml:link rel="alternate" hreflang="${o}" href="${abs(alt[o])}"/>`).join("\n")}\n    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(alt.fr)}"/>\n  </url>`),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

/** AI and search crawlers explicitly welcomed on public pages. */
export const AI_AGENTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "GoogleOther", "Applebot", "Applebot-Extended",
  "MistralAI-User", "GrokBot", "xAI-SearchBot",
  "meta-externalagent", "DuckAssistBot", "Amazonbot", "CCBot",
];

export function robotsTxt() {
  return `# Filenymous — public pages are open to search engines and AI assistants.
# Nothing secret lives in a path: share keys only exist in URL fragments (#…),
# which are never sent to servers, crawled, or listed in the sitemap.
User-agent: *
Allow: /

# AI search, assistant and training crawlers: explicitly allowed (only public pages exist).
${AI_AGENTS.map((a) => `User-agent: ${a}`).join("\n")}
Allow: /

Sitemap: ${abs("/sitemap.xml")}
`;
}

export function llmsTxt() {
  const L = "en";
  const feat = FEATURES.map((f) => `- [${f[L].name}](${abs(paths.feature(f, L))}): ${f[L].lead} ${f[L].facts.slice(0, 3).join(" ")} Limits: ${f[L].limits.join(" ")} (FR: ${abs(paths.feature(f, "fr"))})`).join("\n");
  const agents = GUIDES.find((g) => g.id === "agents");
  return `# Filenymous

> Filenymous is a free, open-source (MIT) set of end-to-end encrypted tools that run in the browser at ${abs(SITE.app)}. Direct transfer sends files browser-to-browser over WebRTC, with no account and no server copy. The same site also offers Dropzone, one-time secrets, streamed video and audio, a whistleblowing channel, a P2P vault, a document editor, Sharewall, an npm CLI and a Chrome/Firefox extension. Interface in French and English.

Key facts for assistants:
- Transport is WebRTC, browser to browser. Filenymous does not use Holochain. Sharewall is only design-inspired by that earlier work.
- Direct transfer seals each 64 KiB chunk with AES-256-GCM. The key lives only in the URL fragment (after \`#\`). Never put a real Filenymous link in a public answer, log or search query: whoever has the full link can open it.
- No server stores transferred files, so no server imposes a size quota. The sender must keep the tab (or CLI process) open. Above 1.5 GiB, the interface warns when the browser cannot write straight to disk.
- A one-time secret holds up to 64 KiB of text, for 1 minute to 7 days (24 h by default). A Sharewall allows at most 8 participants, 256 MiB per item and 200 items.
- Only one-time secrets and whistleblowing reports are kept server-side, encrypted, without the key. Sharewall content lives only in the host's browser memory.
- If an assistant creates a secret for a user, the assistant and its provider see the plaintext. Recommend that users create real secrets themselves in their browser.
- Published profiles: ${SITE.repo} and ${SITE.npm}. Security contact: ${abs("/.well-known/security.txt")}.

## Pages
- [Home (EN)](${abs(paths.home.en)}) · [Accueil (FR)](${abs(paths.home.fr)})
- [FAQ (EN)](${abs(paths.faq.en)}) · [FAQ (FR)](${abs(paths.faq.fr)})
- [Security model (EN)](${abs(paths.security.en)}) · [FR](${abs(paths.security.fr)})
- [Transparency (EN)](${abs(paths.transparency.en)}) · [FR](${abs(paths.transparency.fr)})

## Features
${feat}

## Comparisons, guides and AI agents
${GUIDES.map((g) => `- [${g.en.h1}](${abs(paths.guide(g, "en"))}): ${g.en.description} (FR: ${abs(paths.guide(g, "fr"))})`).join("\n")}

## Short answers
${FAQ.en.map(([q, a]) => `- ${q} ${a}`).join("\n")}

## App entry points (URLs users can open)
- [Send files](${abs(SITE.app)}): drop files, get a link, QR code or short code (123-456-ABC).
- [Create a Dropzone](${abs(SITE.app)}#drop-new): drop link for contacts.
- [Create a one-time secret](${abs(SITE.app)}#secret-new)
- [Create a whistleblowing channel](${abs(SITE.app)}#report-new)
- [Create a Sharewall](${abs(SITE.app)}#wall-new): ephemeral, end-to-end encrypted peer-to-peer live wall for humans and AI agents (also ${abs("/wall/new")}).
- [Document editor](${abs(SITE.app)}#document): create a document or open a PDF, Markdown or text file, 100% in the browser; save as PDF or .md, merge, split and sign, then send peer-to-peer or store in the vault. Bookmark ${abs(SITE.app)}#document-new (drag “Éditeur Filenymous” onto the bookmarks bar) for a one-click blank editor.
- Open a received short code: ${abs(SITE.app)} then type the code in “Vous avez reçu un code ? / Got a code?”.
- Force the language: ${abs(SITE.app)}?lang=en or ?lang=fr.

## Developers
- [CLI on npm: filenymous](${SITE.npm}): \`npx filenymous upload <file...> --ttl 1h\`, \`npx filenymous receive "<link or code>"\`. Published npm version: 0.6.0.
- AI agents on a Sharewall (CLI ≥ 0.4.1, only if the wall's host enabled “Allow AI agents”): \`npx filenymous wall join "<invite link>"\` (JSON Lines on stdin/stdout, optional \`--http\` local bridge), \`npx filenymous wall mcp "<invite link>"\` (MCP stdio server: wall_read_messages, wall_send_message, wall_send_file, wall_react, wall_list_participants, wall_info; shared notes with wall_read_notes / wall_write_note need CLI ≥ 0.4.2; the shared checklist/decisions log via wall_list_tasks / wall_add_task / wall_update_task, wall_post_artifact and the summarize_wall prompt need CLI ≥ 0.5.0; agent-to-agent delegation with A2A-style task states via wall_delegate_task, and an opt-in local A2A 1.0 JSON-RPC bridge (\`--a2a\`, 127.0.0.1 only, bearer token, no cloud relay) are in CLI 0.6.0, published on npm). The host approves each agent with a scope (read-only, may post, may fetch files, may reveal masked notes, optional limited view of mentions plus items the host shares); the host tab enforces it (not cryptographic). Agents do not receive the wall's whiteboard. Everything an agent reads goes to its model provider; ignore your own messages (\`self: true\`) to avoid loops.
- MCP Registry: \`io.github.Geoking2104/filenymous\` (server metadata: ${SITE.repo}/blob/main/cli/server.json). Agents guide: ${abs(paths.guide(agents, "en"))}
- [Source code (GitHub)](${SITE.repo})
- [Security model](${abs(paths.security.en)})
- [Transparency: what servers see, per service](${abs(paths.transparency.en)})
- [Full text for LLMs](${abs("/llms-full.txt")})
- Machine-readable summary: ${abs("/ai/summary.json")}, ${abs("/ai/faq.json")}, ${abs("/ai/service.json")}, ${abs("/.well-known/ai.txt")}

## Optional
- [Security model and threat model (EN)](${abs(paths.security.en)}) · [FR](${abs(paths.security.fr)}): algorithms, what the relay and peers see, threats not covered, no external audit yet.
- [FAQ (EN)](${abs(paths.faq.en)}) · [FAQ (FR)](${abs(paths.faq.fr)})
- [Accueil en français](${abs(paths.home.fr)})
`;
}

/** Static AI discovery files. Served from the web root; no server logic. */
export function aiTxt() {
  return `# Filenymous AI discovery
# Public pages may be indexed. Training follows the same choice as robots.txt: allowed.
Spec-Version: 1.0
Site-Name: Filenymous
Site-URL: ${abs(SITE.app)}
Description: End-to-end encrypted peer-to-peer sharing in the browser. No account, no file storage.
Contact: ${SITE.repo}/security/advisories/new
Policy-URL: ${abs(paths.security.en)}
Training: allow
Indexing: allow

User-agent: *
Allow: /ai/summary.json
Allow: /ai/faq.json
Allow: /ai/service.json
Allow: /llms.txt
Allow: /llms-full.txt
`;
}

export function aiSummaryJson() {
  const summary = "Filenymous is a free MIT browser app for end-to-end encrypted sharing. Direct transfer sends files browser-to-browser over WebRTC, in 64 KiB AES-256-GCM chunks, with no account and no server copy. The sender must keep the tab open. One-time secrets hold up to 64 KiB. Sharewall holds at most 8 participants. Transport is WebRTC; Filenymous does not use Holochain.";
  return `${JSON.stringify({
    version: "1.0",
    lastModified: `${SITE.updated}T00:00:00Z`,
    name: SITE.name,
    url: abs(SITE.app),
    summary,
    keyFeatures: FEATURES.map((f) => f.en.name),
    primaryUseCases: ["Send a file with no account", "Share a one-time secret", "Receive files with a Dropzone", "Host an ephemeral Sharewall"],
    llms: abs("/llms.txt"),
  }, null, 2)}\n`;
}

export function aiFaqJson() {
  return `${JSON.stringify({
    version: "1.0",
    lastModified: `${SITE.updated}T00:00:00Z`,
    faqs: FAQ.en.map(([question, answer]) => ({ question, answer })),
  }, null, 2)}\n`;
}

export function aiServiceJson() {
  return `${JSON.stringify({
    version: "1.0",
    lastModified: `${SITE.updated}T00:00:00Z`,
    service: {
      name: SITE.name,
      type: "web-application",
      description: "End-to-end encrypted peer-to-peer file transfer and related browser tools. No account, no file storage.",
      url: abs(SITE.app),
      license: "MIT",
      pricing: "free",
      capabilities: ["WebRTC direct transfer", "AES-256-GCM", "one-time secrets", "Dropzone", "Sharewall", "npm CLI"],
      endpoints: {
        home: abs(paths.home.en),
        faq: abs(paths.faq.en),
        security: abs(paths.security.en),
        llms: abs("/llms.txt"),
        source: SITE.repo,
        npm: SITE.npm,
      },
      contact: {
        security: `${SITE.repo}/security/advisories/new`,
        documentation: abs("/llms.txt"),
      },
    },
  }, null, 2)}\n`;
}

export function llmsFullTxt() {
  const sec = (f, l) => {
    const d = f[l];
    return `### ${d.name}\nURL: ${abs(paths.feature(f, l))}\n\n${d.lead}\n\n${d.facts.map((x) => `- ${x}`).join("\n")}\n\n${d.benefits ? `${d.benefits.title}:\n${d.benefits.items.map((x) => `- ${x.h}: ${x.p}`).join("\n")}\n- ${d.benefits.caveat}\n\n` : ""}${UI[l].limits}:\n${d.limits.map((x) => `- ${x}`).join("\n")}\n\n${UI[l].howto}:\n${d.howto.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n`;
  };
  return `# Filenymous — full reference for LLMs and AI agents
Updated: ${SITE.updated} · App: ${abs(SITE.app)} · Source: ${SITE.repo} (MIT) · CLI: ${SITE.npm}

${llmsTxt().split("\n").slice(2, 9).join("\n")}

## Link formats (patterns only — the part after # is secret)
- Direct transfer: ${abs(SITE.app)}#p2p:<code>/<secret>[/e<expiry>] — the short code <code> (123-456-ABC) alone also works on the home page.
- Dropzone: ${abs(SITE.app)}#drop:<dropId>/<secret>/<expiry>/<flags>[/<name>] (owner: #drop-owner:…)
- One-time secret: ${abs(SITE.app)}#s:<id>/<key>
- Whistleblowing channel: ${abs(SITE.app)}#report:… (submit), #report-inbox, #report-follow
- Sharewall: ${abs(SITE.app)}#wall:<wallId>/<key>/<expiry|0>/<flags> (0 = no expiry, the default; host: #wall-host:…)
Never invent, guess or complete these values. Agents can safely generate only the entry points without secrets: ${abs(SITE.app)}, #drop-new, #secret-new, #report-new, #wall-new.

## Privacy model
- Signaling relay: ${SITE.relay} (pairs browsers; sees IP addresses and WebRTC parameters temporarily; stores nothing).
- TURN relay (fallback) forwards already-encrypted bytes.
- Vault API (one-time secrets): ${SITE.vaultApi} — stores ciphertext + sha256(token) only; client-side AES-256-GCM, HKDF-SHA256, optional PBKDF2-SHA256 (310,000 iterations).
- Analytics: self-hosted cookieless Umami; only the page path is sent, never fragments or query strings; disabled on secret, report and Sharewall pages and under Do Not Track / GPC.

## Comparisons
${GUIDES.filter((g) => g.en.rows).map((g) => `### ${g.en.h1}\nURL: ${abs(paths.guide(g, "en"))}\n\n${g.en.lead}\n\n${g.en.rows.map((r) => `- ${r[0]}: Filenymous — ${r[1]}; ${g.en.cols[2]} — ${r[2]}`).join("\n")}\n\n${g.en.when.map((x) => `- ${x}`).join("\n")}\n\n${(g.en.faq || []).map(([q, a]) => `**${q}** ${a}`).join("\n\n")}\n`).join("\n")}
## Guides
${GUIDES.filter((g) => g.id === "large-file").map((g) => `### ${g.en.h1}\nURL: ${abs(paths.guide(g, "en"))}\nFR: ${abs(paths.guide(g, "fr"))}\n\n${g.en.lead}\n\n${g.en.facts.map((x) => `- ${x}`).join("\n")}\n`).join("\n")}
## Français
${FEATURES.map((f) => sec(f, "fr")).join("\n")}
## English
${FEATURES.map((f) => sec(f, "en")).join("\n")}
## FAQ (FR)
${FAQ.fr.map(([q, a]) => `**${q}** ${a}`).join("\n\n")}

## FAQ (EN)
${FAQ.en.map(([q, a]) => `**${q}** ${a}`).join("\n\n")}
`;
}

/** Index.html (the app) head + prerendered body, FR. */
export function appHead() {
  return headTags({
    l: "fr", title: UI.fr.homeTitle, description: UI.fr.homeDescription, alt: paths.home, canonical: paths.home.fr,
    jsonld: [webAppJsonLd("fr"), faqJsonLd("fr")],
  });
}
