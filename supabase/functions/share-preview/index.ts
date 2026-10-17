// Public share-preview endpoint.
//
// Returns HTML with per-asset Open Graph tags for social-media crawlers
// (WhatsApp, Telegram, FB, Slack, Twitter), and redirects real humans into
// the app at https://algoinsight.in/#/r/{kind}/{id}.
//
// This solves the "every shared link looks the same" problem caused by:
//   1. HashRouter — crawlers ignore everything after `#`
//   2. SPA — crawlers don't execute JS, so react-helmet can't help
//
// Called via:  GET /share-preview?kind=stock&id=CRM
//              GET /share-preview?kind=crypto&id=BTCUSDT
//
// verify_jwt = false (public; crawlers can't send JWTs)

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const WEB_BASE = "https://algoinsight.in";
const FALLBACK_OG_IMAGE = `${WEB_BASE}/og-image.jpg?v=2`;

// Short in-memory cache so repeated crawler hits don't spam Yahoo
type CacheEntry = { expires: number; html: string };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 5 * 60_000; // 5 minutes

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isCrawler(ua: string): boolean {
  if (!ua) return true; // no UA → treat as crawler (be safe)
  const re =
    /facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|TelegramBot|WhatsApp|Discordbot|SkypeUriPreview|redditbot|Applebot|Googlebot|bingbot|DuckDuckBot|Baiduspider|YandexBot|Embedly|vkShare|W3C_Validator|Pinterest|XING-contenttabreceiver|Iframely|Bytespider/i;
  return re.test(ua);
}

function formatPriceINR(n: number): string {
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function formatPriceUSD(n: number): string {
  return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

async function fetchStockMeta(symbol: string): Promise<{ name: string; price?: number; isIndian: boolean }> {
  const isIndian = symbol.endsWith(".NS") || symbol.endsWith(".BO");
  try {
    const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbol)}`;
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Algo Insight share-preview)" },
    });
    if (!r.ok) throw new Error("yahoo " + r.status);
    const j = await r.json();
    const q = j?.quoteResponse?.result?.[0];
    if (q) {
      return {
        name: q.longName || q.shortName || symbol,
        price: typeof q.regularMarketPrice === "number" ? q.regularMarketPrice : undefined,
        isIndian,
      };
    }
  } catch (e) {
    console.warn("[share-preview] stock fetch failed", symbol, e);
  }
  return { name: symbol, isIndian };
}

async function fetchCryptoMeta(pair: string): Promise<{ name: string; price?: number }> {
  try {
    const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(pair)}`);
    if (r.ok) {
      const j = await r.json();
      const p = parseFloat(j.price);
      return { name: pair, price: isFinite(p) ? p : undefined };
    }
  } catch (e) {
    console.warn("[share-preview] crypto fetch failed", pair, e);
  }
  return { name: pair };
}

function stockLogoUrl(symbol: string): string {
  // Strip exchange suffixes for the logo lookup
  const base = symbol.replace(/\.(NS|BO)$/i, "").replace(/\./g, "_");
  // We can't verify existence at request time; the renderer falls back if 404.
  // Crawlers prefer the og:image we declare, so we point to the brand banner
  // as the *declared* image and surface the small logo via og:image:secondary.
  return `${WEB_BASE}/stock-logos/${base}.svg`;
}

function buildHtml(opts: {
  title: string;
  description: string;
  ogImage: string;
  canonical: string;
  appUrl: string;
}): string {
  const { title, description, ogImage, canonical, appUrl } = opts;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${esc(canonical)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Algo Insight" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(canonical)}" />
<meta property="og:image" content="${esc(ogImage)}" />
<meta property="og:image:secure_url" content="${esc(ogImage)}" />
<meta property="og:image:width" content="1216" />
<meta property="og:image:height" content="640" />
<meta property="og:image:alt" content="${esc(title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(ogImage)}" />
<meta http-equiv="refresh" content="0; url=${esc(appUrl)}" />
<link rel="icon" href="${WEB_BASE}/favicon.png" type="image/png" />
<style>
  body{margin:0;background:#000;color:#fff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;}
  a{color:#2DD4BF;text-decoration:none;font-weight:600;}
</style>
</head>
<body>
<div>
  <h1 style="font-size:18px;font-weight:700;margin:0 0 8px;">${esc(title)}</h1>
  <p style="font-size:13px;color:#999;margin:0 0 16px;">${esc(description)}</p>
  <a href="${esc(appUrl)}">Open in Algo Insight →</a>
</div>
<script>location.replace(${JSON.stringify(appUrl)});</script>
</body>
</html>`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*" } });
  }

  const url = new URL(req.url);
  const kind = (url.searchParams.get("kind") || "").toLowerCase() as "stock" | "crypto";
  const id = (url.searchParams.get("id") || "").trim();

  if ((kind !== "stock" && kind !== "crypto") || !id) {
    return new Response("Bad request: provide ?kind=stock|crypto&id=SYMBOL", {
      status: 400,
      headers: { "content-type": "text/plain" },
    });
  }

  const safeId = id.replace(/[^A-Za-z0-9._-]/g, "");
  const appUrl = `${WEB_BASE}/#/r/${kind}/${encodeURIComponent(safeId)}`;
  const canonical = `${url.origin}${url.pathname}?kind=${kind}&id=${encodeURIComponent(safeId)}`;
  const ua = req.headers.get("user-agent") || "";

  // Real humans get a 302 straight to the app; only crawlers (and our own
  // debug requests with ?debug=1) get the rendered HTML.
  if (!isCrawler(ua) && url.searchParams.get("debug") !== "1") {
    return new Response(null, {
      status: 302,
      headers: { Location: appUrl, "Cache-Control": "no-store" },
    });
  }

  const cacheKey = `${kind}:${safeId}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return new Response(cached.html, {
      headers: { "content-type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
    });
  }

  let title: string;
  let description: string;
  let ogImage = FALLBACK_OG_IMAGE;

  if (kind === "stock") {
    const meta = await fetchStockMeta(safeId);
    const priceText = meta.price !== undefined
      ? (meta.isIndian ? formatPriceINR(meta.price) : formatPriceUSD(meta.price))
      : "";
    title = priceText
      ? `${meta.name} (${safeId}) — ${priceText} · Algo Insight`
      : `${meta.name} (${safeId}) · Algo Insight`;
    description = priceText
      ? `Live chart, AI insight & paper trading for ${meta.name}. Current price ${priceText}.`
      : `Live chart, AI insight & paper trading for ${meta.name} on Algo Insight.`;
    // Use the stock logo if we have one bundled; otherwise stay on the brand banner.
    // We can't HEAD-check from here cheaply, so we just declare it — crawlers
    // that fail to fetch will fall back to the static og:image we already set
    // via og:image:secondary order (most use the first declared).
    // Keeping FALLBACK_OG_IMAGE is the safest universally-supported choice.
    ogImage = FALLBACK_OG_IMAGE;
  } else {
    const meta = await fetchCryptoMeta(safeId);
    const priceText = meta.price !== undefined ? formatPriceUSD(meta.price) : "";
    const pretty = safeId.replace(/USDT$/i, "/USDT").replace(/BUSD$/i, "/BUSD");
    title = priceText
      ? `${pretty} — ${priceText} · Algo Insight`
      : `${pretty} · Algo Insight`;
    description = priceText
      ? `Live ${pretty} chart, AI insight & paper trading on Algo Insight. Current price ${priceText}.`
      : `Live ${pretty} chart, AI insight & paper trading on Algo Insight.`;
    ogImage = FALLBACK_OG_IMAGE;
  }

  const html = buildHtml({ title, description, ogImage, canonical, appUrl });

  cache.set(cacheKey, { expires: Date.now() + TTL_MS, html });
  if (cache.size > 500) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
  }

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
});
