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

/**
 * Take the `limit` entries that follow `selfIdx` in `list`, wrapping around.
 * Because every stock links to its successors in the same sector, every stock
 * also receives links from its predecessors — no page in a sector is orphaned.
 */
function cyclicNeighbours<T>(list: T[], selfIdx: number, limit: number): T[] {
  const out: T[] = [];
  for (let i = 1; i < list.length && out.length < limit; i++) {
    out.push(list[(selfIdx + i) % list.length]);
  }
  return out;
}

/** Related stock tickers in the same sector as `symbol` (padded with same-market peers). */
export function relatedStocks(symbol: string, limit = 8): InternalLink[] {
  const sym = symbol.toUpperCase();
  const us = US_STOCK_UNIVERSE.find((s) => s.symbol === sym);
  if (us) {
    const sector = US_STOCK_UNIVERSE.filter((s) => s.sector === us.sector);
    let picks = cyclicNeighbours(sector, sector.indexOf(us), limit);
    if (picks.length < limit) {
      const rest = US_STOCK_UNIVERSE.filter((s) => s.sector !== us.sector);
      const start = US_STOCK_UNIVERSE.indexOf(us) % Math.max(rest.length, 1);
      picks = picks.concat(cyclicNeighbours(rest, start - 1 < 0 ? rest.length - 1 : start - 1, limit - picks.length + 1).slice(0, limit - picks.length));
    }
    return picks.map((s) => ({ href: `/stocks/${s.symbol.toLowerCase()}`, label: s.name, sub: s.symbol }));
  }
  const ind = INDIA_TOP_STOCKS.find((s) => s.symbol === sym);
  if (ind) {
    const sector = INDIA_TOP_STOCKS.filter((s) => s.sector === ind.sector);
    let picks = cyclicNeighbours(sector, sector.indexOf(ind), limit);
    if (picks.length < limit) {
      const rest = INDIA_TOP_STOCKS.filter((s) => s.sector !== ind.sector);
      const start = INDIA_TOP_STOCKS.indexOf(ind) % Math.max(rest.length, 1);
      picks = picks.concat(cyclicNeighbours(rest, start - 1 < 0 ? rest.length - 1 : start - 1, limit - picks.length + 1).slice(0, limit - picks.length));
    }
    return picks.map((s) => ({ href: `/stocks/${s.ticker}`, label: s.name, sub: s.symbol.replace(".NS", "") }));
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
