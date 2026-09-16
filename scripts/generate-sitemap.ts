// Runs before `vite dev` and `vite build` (predev/prebuild hooks); writes public/sitemap.xml.
//
// Generates BOTH the legacy in-app SPA routes (kept for continuity — HashRouter
// URLs are not indexable but staying in the sitemap does no harm) AND every
// public programmatic-SEO landing page under /stocks, /crypto-asset, /indices,
// /etf, /indicator, /strategy, /sector, /exchange, /market, /compare, /learn.

import { writeFileSync } from "fs";
import { resolve } from "path";

const BASE_URL = "https://algoinsight.in";

interface SitemapEntry {
  path: string;
  lastmod?: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
}

const legacyEntries: SitemapEntry[] = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/learn", changefreq: "weekly", priority: "0.7" },
  { path: "/privacy", changefreq: "yearly", priority: "0.3" },
  { path: "/terms", changefreq: "yearly", priority: "0.3" },
  { path: "/disclaimer", changefreq: "yearly", priority: "0.3" },
];

// ---------------- Programmatic SEO datasets (inline copies) ----------------
// Kept inline so this script doesn't rely on @/ path aliases at build-tool time.

const CRYPTO_SLUGS = [
  "bitcoin", "ethereum", "solana", "bnb", "xrp", "cardano", "dogecoin", "avalanche",
  "polkadot", "polygon", "chainlink", "tron", "litecoin", "shiba-inu", "uniswap",
  "cosmos", "arbitrum", "optimism", "aptos", "near", "sui", "pepe", "toncoin",
  "stellar", "hedera", "filecoin", "ethereum-classic", "vechain", "algorand",
  "internet-computer",
];

const INDEX_SLUGS = [
  "sp500", "nasdaq", "dow-jones", "russell-2000", "vix",
  "nifty-50", "sensex", "nifty-bank", "nifty-it", "nifty-next-50",
];

const ETF_TICKERS = [
  "spy", "qqq", "vti", "voo", "iwm", "dia", "gld", "slv", "tlt", "xle",
  "xlf", "xlk", "xlv", "arkk", "eem", "efa",
];

const INDICATOR_SLUGS = [
  "rsi", "macd", "moving-average", "bollinger-bands", "fibonacci", "adx",
  "atr", "supertrend", "stochastic", "cci", "obv", "vwap",
  "support-resistance", "pivot-points", "ichimoku",
];

const STRATEGY_SLUGS = [
  "golden-cross", "death-cross", "breakout", "macd-crossover", "rsi-divergence",
  "bollinger-squeeze", "moving-average-crossover", "supertrend-flip",
  "gap-and-go", "opening-range-breakout",
];

const SECTOR_SLUGS = [
  "technology", "financials", "healthcare", "energy", "consumer",
  "industrials", "materials", "utilities", "communication", "real-estate",
  "auto", "media", "fintech", "banking",
];

const EXCHANGE_SLUGS = ["nasdaq", "nyse", "nse", "bse"];

const MARKET_SLUGS = ["us", "india", "crypto"];

const INDIA_TOP_TICKERS = [
  "reliance", "tcs", "hdfcbank", "infy", "icicibank", "hindunilvr", "itc",
  "sbin", "bhartiartl", "kotakbank", "lt", "axisbank", "asianpaint", "maruti",
  "sunpharma", "titan", "wipro", "hcltech", "ultracemco", "nestleind",
  "bajfinance", "adaniports", "powergrid", "ntpc", "tatamotors", "tatasteel",
  "coalindia", "onerc", "grasim", "jsw-steel",
];

const STOCK_SUB_ANALYSIS = [
  "rsi", "macd", "moving-average", "bollinger-bands", "fibonacci",
  "support-resistance", "price-prediction", "paper-trading", "backtest",
];

// Load the US stock universe from source without depending on the TS alias.
// We keep it optional so this script still runs even if the module isn't
// importable (falls back to a small hard-coded list).
async function loadUsTickers(): Promise<string[]> {
  try {
    const mod = await import(new URL("../src/data/usStockUniverse.ts", import.meta.url).href);
    const list = (mod.US_STOCK_UNIVERSE ?? []) as { symbol: string }[];
    if (list.length) return list.map((s) => s.symbol.toLowerCase());
  } catch {
    // fall through
  }
  return [
    "aapl","msft","googl","amzn","meta","nvda","tsla","brk-b","jpm","v",
    "wmt","xom","unh","ma","pg","jnj","hd","lly","abbv","cost","avgo",
    "orcl","adbe","nflx","crm","amd","intc","dis","ko","pep",
  ];
}

function urlEntry(path: string, opts: Partial<SitemapEntry> = {}): SitemapEntry {
  return { path, changefreq: opts.changefreq ?? "weekly", priority: opts.priority ?? "0.5" };
}

async function buildEntries(): Promise<SitemapEntry[]> {
  const usTickers = await loadUsTickers();
  const entries: SitemapEntry[] = [...legacyEntries];

  MARKET_SLUGS.forEach((s) => entries.push(urlEntry(`/market/${s}`, { changefreq: "daily", priority: "0.9" })));
  INDEX_SLUGS.forEach((s) => entries.push(urlEntry(`/indices/${s}`, { changefreq: "daily", priority: "0.8" })));
  ETF_TICKERS.forEach((t) => entries.push(urlEntry(`/etf/${t}`, { changefreq: "daily", priority: "0.7" })));
  CRYPTO_SLUGS.forEach((s) => entries.push(urlEntry(`/crypto-asset/${s}`, { changefreq: "daily", priority: "0.8" })));

  usTickers.forEach((t) => entries.push(urlEntry(`/stocks/${t}`, { changefreq: "daily", priority: "0.7" })));
  INDIA_TOP_TICKERS.forEach((t) => entries.push(urlEntry(`/stocks/${t}`, { changefreq: "daily", priority: "0.8" })));

  // Sub-analysis pages for a curated set (top ~30 US + all India) to avoid
  // sitemap bloat while still exposing the deep pages to Google.
  const primaryStocks = new Set<string>([...usTickers.slice(0, 30), ...INDIA_TOP_TICKERS]);
  primaryStocks.forEach((t) => {
    STOCK_SUB_ANALYSIS.forEach((topic) =>
      entries.push(urlEntry(`/stocks/${t}/${topic}`, { changefreq: "weekly", priority: "0.5" })),
    );
  });

  INDICATOR_SLUGS.forEach((s) => entries.push(urlEntry(`/indicator/${s}`, { changefreq: "monthly", priority: "0.6" })));
  STRATEGY_SLUGS.forEach((s) => entries.push(urlEntry(`/strategy/${s}`, { changefreq: "monthly", priority: "0.6" })));
  SECTOR_SLUGS.forEach((s) => entries.push(urlEntry(`/sector/${s}`, { changefreq: "weekly", priority: "0.6" })));
  EXCHANGE_SLUGS.forEach((s) => entries.push(urlEntry(`/exchange/${s}`, { changefreq: "weekly", priority: "0.6" })));

  // Trust / policy pages — required for advertising review and for humans.
  ["/about", "/contact", "/editorial-policy"].forEach((p) =>
    entries.push(urlEntry(p, { changefreq: "monthly", priority: "0.6" })),
  );

  // Browsable directories (must mirror DIRECTORIES in src/pages/seo/DirectoryPages.tsx)
  const DIRECTORY_SIZES: Record<string, number> = {
    "stocks-india": INDIA_TOP_TICKERS.length,
    "stocks-us": usTickers.length,
    crypto: CRYPTO_SLUGS.length,
    etf: ETF_TICKERS.length,
    indices: INDEX_SLUGS.length,
    sectors: SECTOR_SLUGS.length,
    exchanges: EXCHANGE_SLUGS.length,
    indicators: INDICATOR_SLUGS.length,
    strategies: STRATEGY_SLUGS.length,
  };
  const DIRECTORY_PAGE_SIZE = 60;
  entries.push(urlEntry("/directory", { changefreq: "weekly", priority: "0.8" }));
  Object.entries(DIRECTORY_SIZES).forEach(([slug, count]) => {
    entries.push(urlEntry(`/directory/${slug}`, { changefreq: "weekly", priority: "0.7" }));
    const pages = Math.ceil(count / DIRECTORY_PAGE_SIZE);
    for (let p = 2; p <= pages; p++) {
      entries.push(urlEntry(`/directory/${slug}/page/${p}`, { changefreq: "weekly", priority: "0.5" }));
    }
  });

  return entries;
}

function generateSitemap(entries: SitemapEntry[]) {
  // No <lastmod>: we have no authoritative, page-specific "last significant
  // change" timestamp, and stamping the generation date on every URL is a
  // false signal that crawlers learn to ignore.
  const urls = entries.map((e) =>
    [
      `  <url>`,
      `    <loc>${BASE_URL}${e.path}</loc>`,
      e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
      e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
      e.priority ? `    <priority>${e.priority}</priority>` : null,
      `  </url>`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...urls,
    `</urlset>`,
  ].join("\n");
}

const entries = await buildEntries();
writeFileSync(resolve("public/sitemap.xml"), generateSitemap(entries));
console.log(`sitemap.xml written (${entries.length} entries)`);
