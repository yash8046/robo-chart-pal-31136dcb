/**
 * marketNews — short third-party market headlines shown alongside AlgoInsight's
 * own research inside the Market Insights feed.
 *
 * Attribution rules (non-negotiable): the original publisher name, publication
 * time and link are always preserved and displayed. AlgoInsight never presents
 * third-party reporting as its own.
 *
 * Delivery reuses the existing edge-function + Yahoo Finance data path the app
 * already relies on for quotes and movers. Responses are cached in
 * sessionStorage for 10 minutes so opening the feed repeatedly costs nothing.
 */

import { supabase } from '@/integrations/supabase/client';
import type { InsightItem } from './insightSources';

const CACHE_KEY = 'ai_market_news_v1';
const TTL_MS = 10 * 60_000;

interface RawNews {
  id: string;
  title: string;
  summary?: string;
  link: string;
  source: string;
  publishedAt?: string;
  symbol?: string;
  assetName?: string;
}

let inflight: Promise<InsightItem[]> | null = null;

function readCache(): InsightItem[] | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { items: InsightItem[]; ts: number };
    if (!parsed?.items || Date.now() - parsed.ts > TTL_MS) return null;
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCache(items: InsightItem[]) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ items, ts: Date.now() }));
  } catch {
    /* private mode / quota — cache is best-effort */
  }
}

function toInsight(n: RawNews, i: number): InsightItem {
  return {
    id: `news:${n.id}`,
    category: 'News',
    headline: n.title,
    summary: n.summary?.trim() || `Reported by ${n.source}.`,
    sourceName: n.source,
    sourceUrl: n.link,
    publishedAt: n.publishedAt,
    asset: n.symbol
      ? {
          kind: 'stock',
          label: n.symbol.replace(/\.(NS|BO)$/i, ''),
          name: n.assetName || n.symbol,
          appPath: `/stock/${n.symbol.replace(/\.(NS|BO)$/i, '')}`,
          quoteKey: n.symbol,
        }
      : undefined,
    accent: i % 5,
  };
}

/** Cached market headlines. Resolves to [] when the source is unavailable. */
export function fetchMarketNews(): Promise<InsightItem[]> {
  const cached = readCache();
  if (cached) return Promise.resolve(cached);
  if (inflight) return inflight;

  inflight = supabase.functions
    .invoke('market-news', { body: { limit: 12 } })
    .then(({ data, error }) => {
      if (error || !data?.items?.length) return [];
      const items = (data.items as RawNews[]).map(toInsight);
      writeCache(items);
      return items;
    })
    .catch(() => [])
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/** Synchronous read of already-cached headlines (no network). */
export function cachedMarketNews(): InsightItem[] {
  return readCache() ?? [];
}
