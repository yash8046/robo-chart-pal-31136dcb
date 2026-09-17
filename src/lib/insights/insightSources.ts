/**
 * insightSources — the content layer behind the "Market Insights" section and
 * the full-screen vertical insight feed.
 *
 * IMPORTANT: this file creates NO new content store. Every insight is derived
 * from the research material the app already ships:
 *   - src/lib/seo/assetCatalog.ts   (the asset universe used by the ~995 pages)
 *   - src/lib/seo/contentBuilder.ts (the same builder the research pages use)
 *   - src/lib/seo/sectorProfiles.ts (hand-written sector reference copy)
 * Prices are read from the existing quote caches only (discoverCache /
 * lastPriceCache) — this module never issues a network or realtime request, so
 * it adds zero polling on top of the shared live price feed.
 */

import {
  CRYPTO_ASSETS,
  INDEX_ASSETS,
  INDIA_TOP_STOCKS,
  INDICATORS,
  SECTORS,
  STRATEGIES,
  topUsStocks,
} from '@/lib/seo/assetCatalog';
import { sectorProfile } from '@/lib/seo/sectorProfiles';
import { buildAssetContent, type AssetOverviewData } from '@/lib/seo/contentBuilder';
import { readCachedQuote } from '@/lib/discoverCache';
import { getLastQuote } from '@/lib/lastPriceCache';

export type InsightCategory = 'News' | 'Research' | 'Analysis' | 'Education';

export interface InsightAssetTag {
  kind: 'stock' | 'crypto' | 'index' | 'sector';
  /** Display symbol / short label, e.g. RELIANCE, BTC, NIFTY 50. */
  label: string;
  name: string;
  /** In-app route for the asset, when one exists. */
  appPath?: string;
  /** Yahoo-style symbol or crypto pair, used for logos and quote cache keys. */
  quoteKey?: string;
  baseAsset?: string;
}

export interface InsightSection {
  heading: string;
  body: string;
}

export interface InsightItem {
  id: string;
  category: InsightCategory;
  headline: string;
  /** 1–2 line preview summary. */
  summary: string;
  asset?: InsightAssetTag;
  /** Longer body, only present for research/analysis/education items. */
  sections?: InsightSection[];
  /** Canonical AlgoInsight research page for this item, when one exists. */
  researchUrl?: string;
  /** External news attribution. Never rewritten as AlgoInsight reporting. */
  sourceName?: string;
  sourceUrl?: string;
  publishedAt?: string;
  /** Stable 0–5 accent index so cards look varied but never random per render. */
  accent: number;
}

/* ── helpers ─────────────────────────────────────────────── */

const RESEARCH_ORIGIN = 'https://algoinsight.in';

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Day-stable rotation offset so the rail changes daily, not per render. */
function dayIndex(): number {
  return Math.floor(Date.now() / 86_400_000);
}

function sentences(text: string, count: number): string {
  const parts = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.slice(0, count).join(' ');
}

function clamp(text: string, max = 190): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Best-effort price snapshot from the caches the home screen already fills. */
function cachedQuote(key: string, kind: 'stock' | 'crypto'): { price?: number; changePct?: number } {
  const fromDiscover = readCachedQuote(key);
  if (fromDiscover) return { price: fromDiscover.price, changePct: fromDiscover.changePct };
  const last = getLastQuote(`${kind}:${key}`);
  if (last) return { price: last.price, changePct: last.change };
  return {};
}

function fmtMoney(price: number, currency: 'INR' | 'USD'): string {
  const sym = currency === 'INR' ? '₹' : '$';
  return `${sym}${price.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', {
    maximumFractionDigits: price >= 100 ? 2 : 4,
  })}`;
}

/* ── candidate pool ──────────────────────────────────────── */

type Candidate =
  | { type: 'stock'; ticker: string; symbol: string; name: string; sector: string; region: 'india' | 'us' }
  | { type: 'crypto'; slug: string; pair: string; symbol: string; name: string }
  | { type: 'index'; slug: string; symbol: string; name: string; region: 'us' | 'india' | 'global' }
  | { type: 'sector'; slug: string; name: string }
  | { type: 'indicator'; slug: string; name: string; summary: string; category: string }
  | { type: 'strategy'; slug: string; name: string; summary: string };

/** Built once per session — plain array references, nothing loaded eagerly. */
function candidatePool(): Candidate[] {
  const stocks: Candidate[] = INDIA_TOP_STOCKS.slice(0, 18).map((s) => ({
    type: 'stock' as const, ticker: s.ticker, symbol: s.symbol, name: s.name, sector: s.sector, region: 'india' as const,
  }));
  const us: Candidate[] = topUsStocks(14).map((s: any) => ({
    type: 'stock' as const,
    ticker: String(s.ticker ?? s.symbol ?? '').toLowerCase(),
    symbol: String(s.symbol ?? s.ticker ?? '').toUpperCase(),
    name: String(s.name ?? s.symbol ?? ''),
    sector: String(s.sector ?? ''),
    region: 'us' as const,
  })).filter((s) => Boolean(s.symbol));
  const crypto: Candidate[] = CRYPTO_ASSETS.slice(0, 12).map((c) => ({
    type: 'crypto' as const, slug: c.slug, pair: c.pair, symbol: c.symbol, name: c.name,
  }));
  const indices: Candidate[] = INDEX_ASSETS.map((i) => ({
    type: 'index' as const, slug: i.slug, symbol: i.symbol, name: i.name, region: i.region,
  }));
  const sectors: Candidate[] = SECTORS.map((s) => ({ type: 'sector', slug: s.slug, name: s.name }));
  const indicators: Candidate[] = INDICATORS.map((i) => ({
    type: 'indicator', slug: i.slug, name: i.name, summary: i.summary, category: i.category,
  }));
  const strategies: Candidate[] = STRATEGIES.map((s) => ({
    type: 'strategy', slug: s.slug, name: s.name, summary: s.summary,
  }));

  // Interleave kinds so the feed alternates rather than showing 18 stocks first.
  const groups = [stocks, crypto, indices, us, sectors, indicators, strategies];
  const out: Candidate[] = [];
  for (let i = 0; i < 24; i++) {
    for (const g of groups) if (g[i]) out.push(g[i]);
  }
  return out;
}

let pool: Candidate[] | null = null;
function getPool(): Candidate[] {
  if (!pool) pool = candidatePool();
  return pool;
}

/* ── item builders ───────────────────────────────────────── */

function buildAssetInsight(a: AssetOverviewData, opts: {
  id: string;
  asset: InsightAssetTag;
  researchUrl: string;
  hasQuote: boolean;
  changePct?: number;
  priceLabel?: string;
}): InsightItem {
  const built = buildAssetContent(a);
  const headline = opts.hasQuote && opts.changePct !== undefined
    ? `${a.name} ${opts.changePct >= 0 ? 'holds a firmer tone' : 'trades on the softer side'} at ${opts.priceLabel}`
    : `${a.name} (${a.symbol}) research snapshot`;

  const summary = opts.hasQuote
    ? clamp(sentences(built.intro, 2))
    : clamp(sentences(built.sections[0]?.body ?? built.intro, 2));

  return {
    id: opts.id,
    category: opts.hasQuote ? 'Analysis' : 'Research',
    headline,
    summary,
    asset: opts.asset,
    sections: built.sections.slice(0, 3),
    researchUrl: opts.researchUrl,
    accent: hash(opts.id) % 5,
  };
}

function buildInsight(c: Candidate): InsightItem | null {
  switch (c.type) {
    case 'stock': {
      const q = cachedQuote(c.symbol, 'stock');
      const currency: 'INR' | 'USD' = c.region === 'india' ? 'INR' : 'USD';
      const hasQuote = Number.isFinite(q.price) && (q.price as number) > 0;
      const displaySymbol = c.symbol.replace(/\.(NS|BO)$/i, '');
      return buildAssetInsight(
        {
          name: c.name,
          symbol: displaySymbol,
          kind: 'stock',
          sector: c.sector || undefined,
          region: c.region,
          exchange: c.region === 'india' ? 'NSE' : undefined,
          price: hasQuote ? q.price : undefined,
          currency,
          changePct: hasQuote ? q.changePct : undefined,
        },
        {
          id: `stock:${c.ticker}`,
          asset: {
            kind: 'stock',
            label: displaySymbol,
            name: c.name,
            appPath: `/stock/${displaySymbol}`,
            quoteKey: c.symbol,
          },
          researchUrl: `${RESEARCH_ORIGIN}/stocks/${c.ticker}`,
          hasQuote,
          changePct: hasQuote ? q.changePct : undefined,
          priceLabel: hasQuote ? fmtMoney(q.price as number, currency) : undefined,
        },
      );
    }
    case 'crypto': {
      const q = cachedQuote(c.pair, 'crypto');
      const hasQuote = Number.isFinite(q.price) && (q.price as number) > 0;
      return buildAssetInsight(
        {
          name: c.name,
          symbol: c.symbol,
          kind: 'crypto',
          region: 'global',
          price: hasQuote ? q.price : undefined,
          currency: 'USD',
          changePct: hasQuote ? q.changePct : undefined,
        },
        {
          id: `crypto:${c.slug}`,
          asset: {
            kind: 'crypto',
            label: c.symbol,
            name: c.name,
            appPath: `/crypto/${c.pair}`,
            quoteKey: c.pair,
            baseAsset: c.symbol,
          },
          researchUrl: `${RESEARCH_ORIGIN}/crypto-asset/${c.slug}`,
          hasQuote,
          changePct: hasQuote ? q.changePct : undefined,
          priceLabel: hasQuote ? fmtMoney(q.price as number, 'USD') : undefined,
        },
      );
    }
    case 'index': {
      const q = cachedQuote(c.symbol, 'stock');
      const hasQuote = Number.isFinite(q.price) && (q.price as number) > 0;
      const currency: 'INR' | 'USD' = c.region === 'india' ? 'INR' : 'USD';
      return buildAssetInsight(
        {
          name: c.name,
          symbol: c.symbol,
          kind: 'index',
          region: c.region,
          price: hasQuote ? q.price : undefined,
          currency,
          changePct: hasQuote ? q.changePct : undefined,
        },
        {
          id: `index:${c.slug}`,
          asset: { kind: 'index', label: c.name, name: c.name, quoteKey: c.symbol },
          researchUrl: `${RESEARCH_ORIGIN}/indices/${c.slug}`,
          hasQuote,
          changePct: hasQuote ? q.changePct : undefined,
          priceLabel: hasQuote ? fmtMoney(q.price as number, currency) : undefined,
        },
      );
    }
    case 'sector': {
      const profile = sectorProfile(c.slug);
      if (!profile) return null;
      return {
        id: `sector:${c.slug}`,
        category: 'Research',
        headline: `What actually moves ${c.name}`,
        summary: clamp(sentences(profile.drivers, 1)),
        asset: { kind: 'sector', label: c.name, name: `${c.name} sector` },
        sections: [
          { heading: `Inside the ${c.name} sector`, body: profile.composition },
          { heading: 'What moves it', body: profile.drivers },
          { heading: 'Risks to understand', body: profile.risks },
        ],
        researchUrl: `${RESEARCH_ORIGIN}/sector/${c.slug}`,
        accent: hash(c.slug) % 5,
      };
    }
    case 'indicator':
      return {
        id: `indicator:${c.slug}`,
        category: 'Education',
        headline: c.name,
        summary: clamp(sentences(c.summary, 2)),
        sections: [{ heading: `How ${c.name} is read`, body: c.summary }],
        researchUrl: `${RESEARCH_ORIGIN}/indicator/${c.slug}`,
        accent: hash(c.slug) % 5,
      };
    case 'strategy':
      return {
        id: `strategy:${c.slug}`,
        category: 'Education',
        headline: c.name,
        summary: clamp(sentences(c.summary, 2)),
        sections: [{ heading: 'How the setup is defined', body: c.summary }],
        researchUrl: `${RESEARCH_ORIGIN}/strategy/${c.slug}`,
        accent: hash(c.slug) % 5,
      };
    default:
      return null;
  }
}

/**
 * Build `count` insights starting at `offset` in the day-rotated pool.
 * Only the requested slice is materialised — the other ~980 research pages are
 * never touched, so nothing large is held in memory.
 */
export function buildInsights(offset: number, count: number): InsightItem[] {
  const p = getPool();
  if (p.length === 0) return [];
  const start = dayIndex() + offset;
  const out: InsightItem[] = [];
  for (let i = 0; i < count; i++) {
    const item = buildInsight(p[(start + i) % p.length]);
    if (item) out.push(item);
  }
  return out;
}

/** Total number of local (non-news) insights available. */
export function localInsightCount(): number {
  return getPool().length;
}
