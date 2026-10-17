// On-demand HTML renderer for programmatic-SEO landing pages ("ISR").
//
// Serves fully-formed HTML for any /stocks, /crypto-asset, /indices, /etf,
// /indicator, /strategy, /sector, /exchange, /market, /compare, /learn URL.
// Cached to the `seo-cache` Supabase Storage bucket with a 24h TTL so the
// same URL doesn't re-hit Yahoo/Binance on every crawler visit.
//
// Usage from a crawler / social preview:
//   GET /functions/v1/render-seo-page?path=/stocks/aapl
//   GET /functions/v1/render-seo-page?path=/crypto-asset/bitcoin
//
// verify_jwt = false. Returns 200 with text/html, 404 for unknown paths.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "seo-cache";
const CACHE_TTL_MS = 24 * 60 * 60_000;
const SITE = "https://algoinsight.in";
const OG_ENDPOINT = `${SUPABASE_URL}/functions/v1/og-image`;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false },
});

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function safeKey(path: string): string {
  return path.replace(/^\/+/, "").replace(/[^a-zA-Z0-9._/-]/g, "_") + ".html";
}

async function readCache(path: string): Promise<string | null> {
  const key = safeKey(path);
  const { data, error } = await admin.storage.from(BUCKET).download(key);
  if (error || !data) return null;
  try {
    const meta = await admin.storage.from(BUCKET).list("", {
      search: key,
      limit: 1,
    });
    const updatedAt = meta.data?.[0]?.updated_at
      ? new Date(meta.data[0].updated_at).getTime()
      : 0;
    if (Date.now() - updatedAt > CACHE_TTL_MS) return null;
    return await data.text();
  } catch {
    return null;
  }
}

async function writeCache(path: string, html: string) {
  const key = safeKey(path);
  try {
    await admin.storage.from(BUCKET).upload(key, new Blob([html], { type: "text/html" }), {
      upsert: true,
      contentType: "text/html",
    });
  } catch (e) {
    console.warn("[render-seo-page] cache write failed", e);
  }
}

// ---------- Route resolution ----------

interface RouteInfo {
  kind: "stock" | "crypto" | "index" | "etf" | "indicator" | "strategy" |
    "sector" | "exchange" | "market" | "compare" | "learn" | "home";
  symbol?: string;
  slug?: string;
  topic?: string;
  displayName: string;
}

const INDIA_MAP: Record<string, string> = {
  reliance: "Reliance Industries", tcs: "Tata Consultancy Services",
  hdfcbank: "HDFC Bank", infy: "Infosys", icicibank: "ICICI Bank",
  hindunilvr: "Hindustan Unilever", itc: "ITC Limited", sbin: "State Bank of India",
  bhartiartl: "Bharti Airtel", kotakbank: "Kotak Mahindra Bank", lt: "Larsen & Toubro",
  axisbank: "Axis Bank", asianpaint: "Asian Paints", maruti: "Maruti Suzuki",
  sunpharma: "Sun Pharmaceutical", titan: "Titan Company", wipro: "Wipro",
  hcltech: "HCL Technologies", ultracemco: "UltraTech Cement", nestleind: "Nestle India",
  bajfinance: "Bajaj Finance", adaniports: "Adani Ports", powergrid: "Power Grid",
  ntpc: "NTPC", tatamotors: "Tata Motors", tatasteel: "Tata Steel",
  coalindia: "Coal India", grasim: "Grasim Industries", "jsw-steel": "JSW Steel",
};

function resolveRoute(path: string): RouteInfo | null {
  const clean = path.replace(/\/+$/, "") || "/";
  if (clean === "/" || clean === "/learn") {
    return { kind: clean === "/learn" ? "learn" : "home", displayName: "Algo Insight" };
  }
  const parts = clean.split("/").filter(Boolean);
  const [head, a, b] = parts;
  if (head === "stocks" && a) {
    const t = a.toLowerCase();
    const isIndian = t in INDIA_MAP;
    const symbol = isIndian ? `${t.toUpperCase()}.NS` : t.toUpperCase();
    const displayName = INDIA_MAP[t] ?? t.toUpperCase();
    return { kind: "stock", symbol, slug: t, topic: b, displayName };
  }
  if (head === "crypto-asset" && a) {
    const s = a.toLowerCase();
    const pair = s.replace(/-/g, "").toUpperCase() + "USDT";
    return { kind: "crypto", symbol: pair, slug: s, displayName: s.replace(/-/g, " ") };
  }
  if (head === "indices" && a) {
    return { kind: "index", slug: a, displayName: a.replace(/-/g, " ").toUpperCase() };
  }
  if (head === "etf" && a) {
    return { kind: "etf", symbol: a.toUpperCase(), slug: a, displayName: a.toUpperCase() };
  }
  if (head === "indicator" && a) {
    return { kind: "indicator", slug: a, displayName: a.replace(/-/g, " ") };
  }
  if (head === "strategy" && a) {
    return { kind: "strategy", slug: a, displayName: a.replace(/-/g, " ") };
  }
  if (head === "sector" && a) return { kind: "sector", slug: a, displayName: a.replace(/-/g, " ") };
  if (head === "exchange" && a) return { kind: "exchange", slug: a, displayName: a.toUpperCase() };
  if (head === "market" && a) return { kind: "market", slug: a, displayName: a.toUpperCase() };
  if (head === "compare" && a) return { kind: "compare", slug: a, displayName: a.replace(/-vs-/g, " vs ") };
  return null;
}

// ---------- Quote fetch ----------

interface Quote {
  price?: number; changePct?: number; name?: string;
  currency?: string; dayHigh?: number; dayLow?: number;
  weekHigh52?: number; weekLow52?: number; marketCap?: number;
}

async function fetchQuote(route: RouteInfo): Promise<Quote> {
  try {
    if (route.kind === "stock" || route.kind === "index" || route.kind === "etf") {
      const sym = route.symbol ?? route.slug ?? "";
      if (!sym) return {};
      const r = await fetch(
        `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(sym)}`,
        { headers: { "User-Agent": "Mozilla/5.0 (Algo Insight render)" } },
      );
      if (!r.ok) return {};
      const j = await r.json();
      const q = j?.quoteResponse?.result?.[0];
      if (!q) return {};
      return {
        price: q.regularMarketPrice,
        changePct: q.regularMarketChangePercent,
        name: q.longName || q.shortName,
        currency: q.currency,
        dayHigh: q.regularMarketDayHigh,
        dayLow: q.regularMarketDayLow,
        weekHigh52: q.fiftyTwoWeekHigh,
        weekLow52: q.fiftyTwoWeekLow,
        marketCap: q.marketCap,
      };
    }
    if (route.kind === "crypto" && route.symbol) {
      const r = await fetch(
        `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(route.symbol)}`,
      );
      if (!r.ok) return {};
      const j = await r.json();
      return {
        price: parseFloat(j.lastPrice),
        changePct: parseFloat(j.priceChangePercent),
        name: route.displayName,
        currency: "USD",
        dayHigh: parseFloat(j.highPrice),
        dayLow: parseFloat(j.lowPrice),
      };
    }
  } catch (e) {
    console.warn("[render-seo-page] quote fetch failed", e);
  }
  return {};
}

// ---------- HTML template ----------

function fmt(n: number | undefined, currency = "USD"): string {
  if (n === undefined || !isFinite(n)) return "—";
  const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : "";
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return sym + n.toLocaleString(locale, {
    maximumFractionDigits: n < 1 ? 6 : 2,
  });
}

function pctFmt(p: number | undefined): string {
  if (p === undefined || !isFinite(p)) return "—";
  return `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`;
}

function buildHtml(path: string, route: RouteInfo, quote: Quote): string {
  const canonical = `${SITE}${path}`;
  const currency = quote.currency ?? (route.symbol?.endsWith(".NS") ? "INR" : "USD");
  const priceStr = fmt(quote.price, currency);
  const changeStr = pctFmt(quote.changePct);
  const changeColor = (quote.changePct ?? 0) >= 0 ? "#22c55e" : "#ef4444";

  const displayTicker = route.symbol?.replace(/\.(NS|BO)$/, "") ?? route.slug ?? route.displayName;
  const fullName = quote.name || route.displayName;
  const topic = route.topic ? ` ${route.topic.replace(/-/g, " ")}` : "";

  const titleMap: Record<RouteInfo["kind"], string> = {
    stock: `${displayTicker}${topic} — price, chart & AI insight | Algo Insight`,
    crypto: `${route.displayName} price, chart & AI insight | Algo Insight`,
    index: `${route.displayName} — level, chart & analysis | Algo Insight`,
    etf: `${displayTicker} ETF — price, holdings & analysis | Algo Insight`,
    indicator: `${route.displayName} indicator — how it works | Algo Insight`,
    strategy: `${route.displayName} strategy — rules & example | Algo Insight`,
    sector: `${route.displayName} sector — stocks & performance | Algo Insight`,
    exchange: `${route.displayName} listed stocks & indices | Algo Insight`,
    market: `${route.displayName} market overview | Algo Insight`,
    compare: `${route.displayName} — side-by-side comparison | Algo Insight`,
    learn: `Learn markets, indicators and strategies | Algo Insight`,
    home: `Algo Insight — live market intelligence, AI insight & paper trading`,
  };
  const title = titleMap[route.kind];
  const description = `${fullName} live price ${priceStr} (${changeStr}). Technicals, fundamentals and observational AI insight — no advice.`;

  const ogImage = `${OG_ENDPOINT}?kind=${route.kind}&symbol=${encodeURIComponent(route.symbol ?? route.slug ?? "")}&title=${encodeURIComponent(displayTicker)}&subtitle=${encodeURIComponent(fullName)}`;

  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: route.kind, item: `${SITE}/${route.kind === "crypto" ? "crypto-asset" : route.kind === "stock" ? "stocks" : route.kind}` },
      { "@type": "ListItem", position: 3, name: fullName, item: canonical },
    ],
  };
  const product = (route.kind === "stock" || route.kind === "etf" || route.kind === "index") ? {
    "@context": "https://schema.org",
    "@type": "FinancialProduct",
    name: fullName,
    identifier: displayTicker,
    url: canonical,
    ...(quote.price !== undefined ? {
      offers: { "@type": "Offer", price: quote.price, priceCurrency: currency },
    } : {}),
  } : null;

  const bodyIntro = `${fullName} last traded at ${priceStr}, ${(quote.changePct ?? 0) >= 0 ? "up" : "down"} ${changeStr} on the session. This page tracks live price action, key technicals and an observational AI insight — for educational context only, never as advice.`;

  const stats = [
    ["Price", priceStr],
    ["Day change", changeStr],
    ["Day range", quote.dayLow !== undefined && quote.dayHigh !== undefined ? `${quote.dayLow.toFixed(2)} – ${quote.dayHigh.toFixed(2)}` : "—"],
    ["52W range", quote.weekLow52 !== undefined && quote.weekHigh52 !== undefined ? `${quote.weekLow52.toFixed(2)} – ${quote.weekHigh52.toFixed(2)}` : "—"],
  ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}"/>
<link rel="canonical" href="${esc(canonical)}"/>
<meta property="og:type" content="article"/>
<meta property="og:site_name" content="Algo Insight"/>
<meta property="og:title" content="${esc(title)}"/>
<meta property="og:description" content="${esc(description)}"/>
<meta property="og:url" content="${esc(canonical)}"/>
<meta property="og:image" content="${esc(ogImage)}"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${esc(title)}"/>
<meta name="twitter:description" content="${esc(description)}"/>
<meta name="twitter:image" content="${esc(ogImage)}"/>
<script type="application/ld+json">${JSON.stringify(breadcrumb)}</script>
${product ? `<script type="application/ld+json">${JSON.stringify(product)}</script>` : ""}
<style>
  :root{color-scheme:dark light}
  body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',Inter,sans-serif;background:#0a0a0f;color:#f1f5f9;line-height:1.6}
  main{max-width:820px;margin:0 auto;padding:32px 20px 96px}
  header{display:flex;justify-content:space-between;align-items:center;padding-bottom:24px;border-bottom:1px solid #1f2937}
  h1{font-size:2rem;margin:24px 0 8px}
  .price{font-size:2.5rem;font-weight:700;font-variant-numeric:tabular-nums}
  .change{font-weight:600;font-size:1.1rem;color:${changeColor}}
  .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin:24px 0}
  .card{background:#111827;border:1px solid #1f2937;border-radius:12px;padding:16px}
  .card .l{color:#94a3b8;font-size:.85rem;text-transform:uppercase;letter-spacing:1px}
  .card .v{font-size:1.15rem;font-weight:600;margin-top:6px}
  p{color:#cbd5e1}
  a.cta{display:inline-block;margin-top:24px;background:#3b82f6;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600}
  a.cta:hover{background:#2563eb}
  footer{margin-top:48px;padding-top:24px;border-top:1px solid #1f2937;color:#64748b;font-size:.85rem}
</style>
</head>
<body>
<main>
  <header>
    <strong>Algo Insight</strong>
    <nav><a href="/" style="color:#94a3b8;text-decoration:none">Home</a></nav>
  </header>
  <h1>${esc(fullName)}${topic ? ` – ${esc(topic.trim())}` : ""}</h1>
  <div class="price">${esc(priceStr)}</div>
  <div class="change">${esc(changeStr)}</div>
  <p>${esc(bodyIntro)}</p>
  <div class="grid">
    ${stats.map(([l, v]) => `<div class="card"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join("")}
  </div>
  <a class="cta" href="${esc(canonical)}">Open live chart & AI insight →</a>
  <footer>
    Educational information only, not investment advice. Data may be delayed.
    Live experience at <a href="${esc(canonical)}" style="color:#60a5fa">${esc(canonical)}</a>.
  </footer>
</main>
</body>
</html>`;
}

// ---------- Handler ----------

serve(async (req) => {
  const url = new URL(req.url);
  const path = url.searchParams.get("path") ?? "/";
  if (!path.startsWith("/") || path.length > 200) {
    return new Response("bad path", { status: 400 });
  }

  const route = resolveRoute(path);
  if (!route) return new Response("not found", { status: 404 });

  const bypass = url.searchParams.get("nocache") === "1";
  if (!bypass) {
    const cached = await readCache(path);
    if (cached) {
      return new Response(cached, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=3600, s-maxage=86400",
          "x-seo-cache": "HIT",
        },
      });
    }
  }

  const quote = await fetchQuote(route);
  const html = buildHtml(path, route, quote);
  await writeCache(path, html);

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=86400",
      "x-seo-cache": "MISS",
    },
  });
});
