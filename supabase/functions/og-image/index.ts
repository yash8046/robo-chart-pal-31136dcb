// Dynamic Open Graph image generator for programmatic-SEO landing pages.
// Returns a 1200x630 SVG with the asset's ticker, name, price and change.
// Called as:
//   GET /og-image?kind=stock&symbol=AAPL
//   GET /og-image?kind=crypto&symbol=BTCUSDT
//   GET /og-image?kind=index&symbol=%5EGSPC&title=S%26P%20500
//   GET /og-image?kind=generic&title=Top%20Gainers&subtitle=NSE%20today
//
// verify_jwt = false (public; social crawlers can't send JWTs).
//
// SVG is returned with `Content-Type: image/svg+xml`. Modern OG crawlers
// (Facebook, Twitter, LinkedIn, Slack, Telegram, Discord) all accept SVG.
// Cached at the edge for 6h to keep upstream API calls low.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

type CacheEntry = { expires: number; body: string };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 6 * 60 * 60_000;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchStock(symbol: string) {
  try {
    const r = await fetch(
      `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbol)}`,
      { headers: { "User-Agent": "Mozilla/5.0 (Algo Insight og-image)" } },
    );
    if (!r.ok) return null;
    const j = await r.json();
    const q = j?.quoteResponse?.result?.[0];
    if (!q) return null;
    return {
      name: q.longName || q.shortName || symbol,
      price: q.regularMarketPrice,
      change: q.regularMarketChange,
      changePct: q.regularMarketChangePercent,
      currency: q.currency || "USD",
    };
  } catch {
    return null;
  }
}

async function fetchCrypto(pair: string) {
  try {
    const r = await fetch(
      `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`,
    );
    if (!r.ok) return null;
    const j = await r.json();
    const price = parseFloat(j.lastPrice);
    const change = parseFloat(j.priceChange);
    const changePct = parseFloat(j.priceChangePercent);
    return {
      name: pair.replace(/USDT$/, ""),
      price: isFinite(price) ? price : undefined,
      change: isFinite(change) ? change : undefined,
      changePct: isFinite(changePct) ? changePct : undefined,
      currency: "USD",
    };
  } catch {
    return null;
  }
}

function fmtPrice(p: number | undefined, currency: string): string {
  if (p === undefined || !isFinite(p)) return "—";
  const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : "";
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return sym + p.toLocaleString(locale, {
    maximumFractionDigits: p < 1 ? 6 : p < 100 ? 2 : 2,
  });
}

function fmtChange(pct: number | undefined): { text: string; color: string } {
  if (pct === undefined || !isFinite(pct)) return { text: "", color: "#94a3b8" };
  const sign = pct >= 0 ? "+" : "";
  return {
    text: `${sign}${pct.toFixed(2)}%`,
    color: pct >= 0 ? "#22c55e" : "#ef4444",
  };
}

function buildSvg(opts: {
  title: string;
  subtitle: string;
  price: string;
  change: { text: string; color: string };
  badge: string;
}): string {
  const { title, subtitle, price, change, badge } = opts;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#050914"/>
      <stop offset="55%" stop-color="#0b1428"/>
      <stop offset="100%" stop-color="#131a3a"/>
    </linearGradient>
    <radialGradient id="glow" cx="80%" cy="20%" r="60%">
      <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#3b82f6" stop-opacity="0"/>
      <stop offset="50%" stop-color="#60a5fa" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g font-family="'Inter', 'Segoe UI', system-ui, sans-serif">
    <text x="72" y="110" font-size="28" fill="#94a3b8" font-weight="500" letter-spacing="4">
      ${esc(badge.toUpperCase())}
    </text>
    <text x="72" y="205" font-size="88" fill="#f8fafc" font-weight="800">
      ${esc(title).slice(0, 32)}
    </text>
    <text x="72" y="270" font-size="34" fill="#cbd5e1" font-weight="500">
      ${esc(subtitle).slice(0, 60)}
    </text>
    <rect x="72" y="320" width="1056" height="2" fill="url(#line)"/>
    <text x="72" y="440" font-size="120" fill="#f8fafc" font-weight="700" font-variant-numeric="tabular-nums">
      ${esc(price)}
    </text>
    <text x="72" y="500" font-size="46" fill="${change.color}" font-weight="600" font-variant-numeric="tabular-nums">
      ${esc(change.text)}
    </text>
    <g transform="translate(72, 560)">
      <circle cx="14" cy="14" r="14" fill="#3b82f6"/>
      <text x="46" y="22" font-size="26" fill="#e2e8f0" font-weight="600">Algo Insight</text>
      <text x="46" y="52" font-size="20" fill="#64748b" font-weight="500">algoinsight.in</text>
    </g>
  </g>
</svg>`;
}

serve(async (req) => {
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") ?? "generic";
  const symbol = (url.searchParams.get("symbol") ?? "").trim();
  const titleParam = url.searchParams.get("title");
  const subtitleParam = url.searchParams.get("subtitle");

  const cacheKey = url.search;
  const now = Date.now();
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > now) {
    return new Response(hit.body, {
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=21600, s-maxage=21600",
      },
    });
  }

  let title = titleParam || symbol || "Algo Insight";
  let subtitle = subtitleParam || "Live market intelligence";
  let price = "—";
  let change = { text: "", color: "#94a3b8" };
  let badge = "MARKETS";

  try {
    if (kind === "stock" && symbol) {
      const q = await fetchStock(symbol);
      badge = symbol.endsWith(".NS") || symbol.endsWith(".BO") ? "NSE / BSE" : "US MARKETS";
      if (q) {
        title = symbol.replace(/\.(NS|BO)$/, "");
        subtitle = q.name.slice(0, 60);
        price = fmtPrice(q.price, q.currency);
        change = fmtChange(q.changePct);
      }
    } else if (kind === "crypto" && symbol) {
      const q = await fetchCrypto(symbol);
      badge = "CRYPTO";
      title = symbol.replace(/USDT$/, "");
      if (q) {
        subtitle = `${symbol} · 24h`;
        price = fmtPrice(q.price, "USD");
        change = fmtChange(q.changePct);
      }
    } else if (kind === "index" && symbol) {
      const q = await fetchStock(symbol);
      badge = "INDEX";
      if (q) {
        subtitle = q.name.slice(0, 60);
        price = fmtPrice(q.price, q.currency);
        change = fmtChange(q.changePct);
      }
    } else if (kind === "etf" && symbol) {
      const q = await fetchStock(symbol);
      badge = "ETF";
      if (q) {
        title = symbol.toUpperCase();
        subtitle = q.name.slice(0, 60);
        price = fmtPrice(q.price, q.currency);
        change = fmtChange(q.changePct);
      }
    } else {
      badge = (url.searchParams.get("badge") ?? "ALGOINSIGHT").toString();
    }
  } catch (e) {
    console.warn("[og-image] build failed", e);
  }

  const body = buildSvg({ title, subtitle, price, change, badge });
  cache.set(cacheKey, { body, expires: now + TTL_MS });

  return new Response(body, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=21600, s-maxage=21600",
      "access-control-allow-origin": "*",
    },
  });
});
