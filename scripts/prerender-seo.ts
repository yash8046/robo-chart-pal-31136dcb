/**
 * Post-build static prerender for every programmatic-SEO route.
 *
 * Reads public/sitemap.xml (the single source of truth for the pSEO URL set),
 * server-renders each supported route with src/entry-seo-ssr.tsx and writes
 * dist/<path>/index.html containing real text + <head> tags.
 *
 * Googlebot, Bingbot and JS-less LLM crawlers (GPTBot, ClaudeBot,
 * PerplexityBot, Google-Extended…) therefore get full content without
 * executing JavaScript; the browser bundle still hydrates on load.
 *
 * Runs via the `postbuild` npm script.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { createServer } from "vite";

const DIST = resolve("dist");
const TEMPLATE_PATH = resolve(DIST, "index.html");
const SITEMAP_PATH = resolve("public/sitemap.xml");
const BASE_URL = "https://algoinsight.in";

// Route prefixes the SSR entry can render. Everything else in the sitemap
// (SPA-only app routes) is skipped.
const SSR_PREFIXES = [
  "/stocks/",
  "/crypto-asset/",
  "/etf/",
  "/indices/",
  "/indicator/",
  "/strategy/",
  "/sector/",
  "/exchange/",
  "/market/",
  "/compare/",
];
const SSR_EXACT = ["/learn"];

function isRenderable(path: string) {
  return SSR_EXACT.includes(path) || SSR_PREFIXES.some((p) => path.startsWith(p));
}

function readSitemapPaths(): string[] {
  if (!existsSync(SITEMAP_PATH)) return [];
  const xml = readFileSync(SITEMAP_PATH, "utf8");
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  return [...new Set(locs.map((l) => l.replace(BASE_URL, "")).filter(isRenderable))];
}

/** Nested pages need absolute asset URLs — the build uses a relative base. */
function absolutizeAssets(html: string) {
  return html
    .replace(/(src|href)="\.\/(?!\/)/g, '$1="/')
    .replace(/(src|href)="assets\//g, '$1="/assets/');
}

function inject(template: string, head: string, body: string, canonicalPath: string) {
  let html = absolutizeAssets(template);

  // Drop the shell's static canonical/OG url so the page-specific ones win.
  html = html
    .replace(/<link rel="canonical"[^>]*>/i, "")
    .replace(/<meta property="og:url"[^>]*>/i, "");

  html = html.replace(
    "</head>",
    `    ${head}\n    <link rel="canonical" href="${BASE_URL}${canonicalPath}" />\n    <meta property="og:url" content="${BASE_URL}${canonicalPath}" />\n  </head>`,
  );

  html = html.replace(
    /<div id="root"><\/div>|<div id="root">\s*<\/div>/,
    `<div id="root">${body}</div>`,
  );

  return html;
}

async function main() {
  if (!existsSync(TEMPLATE_PATH)) {
    console.warn("[prerender-seo] dist/index.html missing — skipping prerender.");
    return;
  }

  const paths = readSitemapPaths();
  if (!paths.length) {
    console.warn("[prerender-seo] no renderable sitemap paths — skipping.");
    return;
  }

  const template = readFileSync(TEMPLATE_PATH, "utf8");

  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "warn",
  });

  let ok = 0;
  let failed = 0;
  try {
    const mod = await vite.ssrLoadModule("/src/entry-seo-ssr.tsx");
    const render = mod.render as (url: string) => { html: string; head: string };

    for (const path of paths) {
      try {
        const { html: body, head } = render(path);
        const out = inject(template, head, body, path);
        const file = resolve(DIST, `.${path}/index.html`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, out);
        ok++;
      } catch (err) {
        failed++;
        if (failed <= 5) {
          console.warn(`[prerender-seo] failed ${path}:`, (err as Error)?.message);
        }
      }
    }
  } finally {
    await vite.close();
  }

  console.log(`[prerender-seo] prerendered ${ok} pages (${failed} failed)`);
}

await main();
