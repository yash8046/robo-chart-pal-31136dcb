// Compute a small set of contextually relevant internal links for any asset
// page. Every SEO page uses this to build "Similar assets", "Also in this
// sector", "Related indicators/strategies" internal-link modules — a
// non-negotiable pSEO signal.

import { US_STOCK_UNIVERSE } from "@/data/usStockUniverse";
import {
  CRYPTO_ASSETS,
  INDIA_TOP_STOCKS,
  INDICATORS,
  STRATEGIES,
} from "./assetCatalog";

export interface InternalLink {
  href: string;
  label: string;
  sub?: string;
}

/** Related stock tickers in the same sector as `symbol`. */
export function relatedStocks(symbol: string, limit = 6): InternalLink[] {
  const sym = symbol.toUpperCase();
  const us = US_STOCK_UNIVERSE.find((s) => s.symbol === sym);
  if (us) {
    return US_STOCK_UNIVERSE.filter((s) => s.sector === us.sector && s.symbol !== sym)
      .slice(0, limit)
      .map((s) => ({
        href: `/stocks/${s.symbol.toLowerCase()}`,
        label: s.name,
        sub: s.symbol,
      }));
  }
  const ind = INDIA_TOP_STOCKS.find((s) => s.symbol === sym);
  if (ind) {
    return INDIA_TOP_STOCKS.filter((s) => s.sector === ind.sector && s.symbol !== sym)
      .slice(0, limit)
      .map((s) => ({ href: `/stocks/${s.ticker}`, label: s.name, sub: s.symbol.replace(".NS", "") }));
  }
  return [];
}

/** Related crypto assets (top by list order, excluding self). */
export function relatedCrypto(slug: string, limit = 6): InternalLink[] {
  return CRYPTO_ASSETS.filter((c) => c.slug !== slug)
    .slice(0, limit)
    .map((c) => ({ href: `/crypto-asset/${c.slug}`, label: c.name, sub: c.symbol }));
}

/** Cross-links to educational indicator pages. */
export function popularIndicators(limit = 6): InternalLink[] {
  return INDICATORS.slice(0, limit).map((i) => ({
    href: `/indicator/${i.slug}`,
    label: i.name,
  }));
}

/** Cross-links to strategy pages. */
export function popularStrategies(limit = 6): InternalLink[] {
  return STRATEGIES.slice(0, limit).map((s) => ({
    href: `/strategy/${s.slug}`,
    label: s.name,
  }));
}

/** Comparison links for a stock — top 3 sector peers. */
export function comparisonLinks(symbol: string, limit = 3): InternalLink[] {
  const peers = relatedStocks(symbol, limit);
  return peers.map((p) => ({
    href: `/compare/${symbol.toLowerCase()}-vs-${p.sub?.toLowerCase() ?? p.label.toLowerCase()}`,
    label: `${symbol.toUpperCase()} vs ${p.sub ?? p.label}`,
  }));
}
