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
  "/directory/",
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
const SSR_EXACT = ["/", "/learn", "/about", "/contact", "/editorial-policy", "/privacy", "/terms", "/disclaimer", "/directory"];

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

  // Drop every head tag the page itself owns, so each prerendered document
  // carries exactly one title, description, canonical and OG/Twitter set.
  // Keeping the shell's copies would ship 1000+ pages with duplicate metadata;
  // the page's own tags (rendered below) are the accurate ones.
  html = html
    .replace(/<link rel="canonical"[^>]*>/i, "")
    .replace(/<meta property="og:url"[^>]*>/i, "")
    .replace(/<title>[\s\S]*?<\/title>/i, "")
    .replace(/<meta name="description"[^>]*>/i, "")
    .replace(/<meta property="og:title"[^>]*>/i, "")
    .replace(/<meta property="og:description"[^>]*>/i, "")
    .replace(/<meta name="twitter:title"[^>]*>/i, "")
    .replace(/<meta name="twitter:description"[^>]*>/i, "");

  // The page's own head already carries a self-referencing canonical and
  // og:url, so nothing is appended here — a second pair would be a duplicate.
  if (!head.includes('rel="canonical"')) {
    head += `\n    <link rel="canonical" href="${BASE_URL}${canonicalPath}" />\n    <meta property="og:url" content="${BASE_URL}${canonicalPath}" />`;
  }

  if (/name="robots"/.test(head)) html = html.replace(/<meta name="robots"[^>]*>/i, "");
  html = html.replace("</head>", `    ${head}\n  </head>`);

  html = html.replace(
    /<div id="root"><\/div>|<div id="root">\s*<\/div>/,
    `<div id="root">${body}</div>`,
  );

  return html;
}


// Minimal browser shims: some modules (Supabase client, feature detection)
// touch browser globals at import time. SSR only needs them to exist.
function installBrowserShims() {
  const g = globalThis as any;
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  if (!g.localStorage) g.localStorage = storage;
  if (!g.sessionStorage) g.sessionStorage = storage;
  if (!g.window) {
    g.window = g;
    g.window.location = {
      href: BASE_URL + "/",
      origin: BASE_URL,
      protocol: "https:",
      host: "algoinsight.in",
      hostname: "algoinsight.in",
      port: "",
      pathname: "/",
      search: "",
      hash: "",
    };
    g.location = g.window.location;
    g.window.addEventListener = () => {};
    g.window.removeEventListener = () => {};
    g.window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  }
  // No-op: SSR must never run client-side effect callbacks (react-helmet-async
  // schedules DOM writes through rAF and would touch a non-existent document).
  if (!g.requestAnimationFrame) g.requestAnimationFrame = (_cb: any) => 0 as any;
  if (!g.cancelAnimationFrame) g.cancelAnimationFrame = (id: any) => clearTimeout(id);
  if (g.window && !g.window.requestAnimationFrame) g.window.requestAnimationFrame = g.requestAnimationFrame;
  if (!g.navigator) g.navigator = { userAgent: "node", language: "en-US" };
  if (!g.document) {
    g.document = {
      documentElement: { classList: { add: () => {}, remove: () => {}, contains: () => false } },
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {} }),
      querySelector: () => null,
      querySelectorAll: () => [],
      head: { appendChild: () => {} },
      body: { appendChild: () => {}, classList: { add: () => {}, remove: () => {} } },
      getElementById: () => null,
    };
  }
}

/**
 * Fetch the last daily close for every main stock page from the existing
 * market-data function, and expose it to SSR via globalThis. Failures simply
 * leave that page without a seed (it then shows "—" as before).
 */
async function seedStockQuotes(
  paths: string[],
  resolveStockTicker: (t: string) => { symbol: string; region: "us" | "india" } | null,
  seedFromRaw: (symbol: string, data: unknown) => unknown,
) {
  const out = new Map<string, { symbol: string; seed: unknown }>();
  if (process.env.SEO_SKIP_QUOTES === "1") return out;
  const env = existsSync(resolve(".env")) ? readFileSync(resolve(".env"), "utf8") : "";
  const url = process.env.VITE_SUPABASE_URL ?? env.match(/VITE_SUPABASE_URL="?([^"\n]+)/)?.[1];
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.match(/VITE_SUPABASE_PUBLISHABLE_KEY="?([^"\n]+)/)?.[1];
  if (!url || !key) return out;

  const jobs = paths
    .filter((p) => /^\/stocks\/[^/]+$/.test(p))
    .map((p) => ({ path: p, meta: resolveStockTicker(p.split("/")[2]) }))
    .filter((j) => j.meta);
  const map: Record<string, unknown> = {};
  let i = 0;
  const started = Date.now();
  async function worker() {
    while (i < jobs.length && Date.now() - started < 120_000) {
      const job = jobs[i++];
      const symbol = job.meta!.symbol;
      try {
        const res = await fetch(`${url}/functions/v1/yahoo-finance`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: key!, Authorization: `Bearer ${key}` },
          // Without region the function assumes an Indian listing and appends ".NS"
          // (AAPL -> AAPL.NS, "No data found"), so US tickers must say so.
          body: JSON.stringify({ symbol, region: job.meta!.region === "us" ? "US" : "IN", interval: "1d", range: "1y", skipCache: false }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) continue;
        const seed = seedFromRaw(symbol, await res.json());
        if (seed) {
          map[symbol] = seed;
          out.set(job.path, { symbol, seed });
        }
      } catch {
        /* leave unseeded */
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  (globalThis as any).__SEO_QUOTE_SEED__ = map;
  console.log(`[prerender-seo] seeded ${out.size}/${jobs.length} stock quotes`);
  return out;
}

async function main() {
  // Native (Capacitor) builds ship no crawlable pages — prerendering 1000+
  // routes there only makes the Android/iOS build slow.
  if (process.env.CAP_BUILD === "1") {
    console.log("[prerender-seo] CAP_BUILD=1 — native build, skipping prerender.");
    return;
  }

  installBrowserShims();

  if (!existsSync(TEMPLATE_PATH)) {
    console.warn("[prerender-seo] dist/index.html missing — skipping prerender.");
    return;
  }

  const MAX_PRERENDER_PAGES = Number(process.env.MAX_PRERENDER_PAGES ?? 1500);
  const sitemapPaths = readSitemapPaths();
  if (!sitemapPaths.length) {
    console.warn("[prerender-seo] no renderable sitemap paths — skipping.");
    return;
  }

  const template = readFileSync(TEMPLATE_PATH, "utf8");

  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "warn",
  });

  const MIN_WORDS = Number(process.env.MIN_PRERENDER_WORDS ?? 250);
  const thin: string[] = [];
  let ok = 0;
  let failed = 0;
  try {
    const catalog = await vite.ssrLoadModule("/src/lib/seo/assetCatalog.ts");
    const universe = await vite.ssrLoadModule("/src/data/usStockUniverse.ts");
    const seedMod = await vite.ssrLoadModule("/src/lib/seo/quoteSeed.ts");

    // Sub-analysis pages are out of the sitemap (noindex) but must still be
    // prerendered so users and crawlers following links get real HTML.
    const usTop = (universe.US_STOCK_UNIVERSE as { symbol: string }[]).slice(0, 30).map((s) => s.symbol.toLowerCase());
    const india = (catalog.INDIA_TOP_STOCKS as { ticker: string }[]).map((s) => s.ticker);
    const subPaths = [...new Set([...usTop, ...india])].flatMap((t) =>
      (catalog.STOCK_SUB_ANALYSIS as readonly string[]).map((topic) => `/stocks/${t}/${topic}`),
    );
    const paths = [...new Set([...sitemapPaths, ...subPaths])].slice(0, MAX_PRERENDER_PAGES);

    const seeds = await seedStockQuotes(sitemapPaths, catalog.resolveStockTicker, seedMod.seedFromRaw);

    const mod = await vite.ssrLoadModule("/src/entry-seo-ssr.tsx");
    const render = mod.render as (url: string) => { html: string; head: string };

    for (const path of paths) {
      try {
        const { html: body, head: pageHead } = render(path);
        let head = pageHead;
        const s = seeds.get(path);
        if (s) {
          // Same seed for the browser's first render; it then fetches live.
          const json = JSON.stringify({ [s.symbol]: s.seed }).replace(/</g, "\\u003c");
          head += `\n    <script>window.__SEO_QUOTE_SEED__=${json}</script>`;
        }
        const out = inject(template, head, body, path);
        const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        const words = text ? text.split(" ").length : 0;
        if (words < MIN_WORDS) {
          thin.push(`${path} (${words} words)`);
        }
        const file = path === "/" ? resolve(DIST, "index.html") : resolve(DIST, `.${path}/index.html`);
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
  if (thin.length) {
    console.warn(
      `[prerender-seo] WARNING: ${thin.length} page(s) rendered below ${MIN_WORDS} words — first 10:\n  ${thin
        .slice(0, 10)
        .join("\n  ")}`,
    );
  }
}

// Hard wall-clock budget. If rendering ever stalls (a hung SSR module, an
// esbuild worker deadlock), exit successfully instead of hanging the release
// build until the platform's deadline kills it. dist/ is already complete.
const BUDGET_MS = Number(process.env.PRERENDER_BUDGET_MS ?? 8 * 60 * 1000);
const watchdog = setTimeout(() => {
  console.warn(`[prerender-seo] budget of ${BUDGET_MS}ms exceeded — exiting.`);
  process.exit(0);
}, BUDGET_MS);
watchdog.unref?.();

const startedAt = Date.now();
try {
  await main();
  console.log(`[prerender-seo] done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
} catch (err) {
  // Prerendering is a best-effort SEO enhancement. The SPA bundle in dist/ is
  // already complete at this point, so a transform/esbuild crash here (often
  // an out-of-memory in constrained CI runners) must never fail the release.
  console.warn("[prerender-seo] skipped due to error:", (err as Error)?.message ?? err);
}

// The SSR modules and Vite's own workers leave handles/timers open, so Node
// never reaches a natural exit and the build appears to hang forever. Force it.
clearTimeout(watchdog);
process.exit(0);
