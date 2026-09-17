/**
 * InsightsFeedPage — full-screen vertical insight feed (one item per screen).
 *
 * Content comes from the existing research builders + cached market headlines.
 * Items are materialised lazily in pages of 6 as the reader scrolls, and only
 * items inside a small window around the active index render their full body,
 * so the ~995 research pages are never all in memory. No store subscriptions,
 * no price polling, no realtime connection.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ChevronsUp, ExternalLink, Newspaper } from 'lucide-react';
import StockLogo from '@/components/StockLogo';
import CryptoLogo from '@/components/CryptoLogo';
import {
  buildInsights,
  localInsightCount,
  type InsightItem,
} from '@/lib/insights/insightSources';
import { cachedMarketNews, fetchMarketNews } from '@/lib/insights/marketNews';

const PAGE_SIZE = 6;
const RENDER_WINDOW = 2; // items above/below the active one that render fully

const CATEGORY_STYLES: Record<InsightItem['category'], string> = {
  News: 'bg-primary/12 text-primary',
  Research: 'bg-gain/12 text-gain',
  Analysis: 'bg-warning/12 text-warning',
  Education: 'bg-secondary/40 text-muted-foreground',
};

const ACCENTS = [
  'from-primary/25 via-primary/5',
  'from-gain/25 via-gain/5',
  'from-warning/25 via-warning/5',
  'from-loss/20 via-loss/5',
  'from-accent/25 via-accent/5',
];

function relativeTime(iso?: string): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const mins = Math.round((Date.now() - ts) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

async function openExternal(url: string) {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
      return;
    }
  } catch {
    /* fall through to the web path */
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
  } catch {
    /* popup blocked — nothing else to do */
  }
}

function AssetVisual({ item }: { item: InsightItem }) {
  const asset = item.asset;
  if (asset?.kind === 'crypto' && asset.baseAsset) return <CryptoLogo baseAsset={asset.baseAsset} size={44} />;
  if (asset?.kind === 'stock' && asset.quoteKey) return <StockLogo symbol={asset.quoteKey} name={asset.name} size="md" />;
  return (
    <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/10">
      <Newspaper className="h-5 w-5 text-primary" />
    </div>
  );
}

function InsightScreen({
  item,
  active,
  onOpenAsset,
}: {
  item: InsightItem;
  active: boolean;
  onOpenAsset: (path: string) => void;
}) {
  const time = relativeTime(item.publishedAt);
  const accent = ACCENTS[item.accent % ACCENTS.length];

  return (
    <article
      data-insight-id={item.id}
      className="flex h-[100dvh] snap-start flex-col overflow-hidden"
    >
      {/* Visual band */}
      <div className={`relative shrink-0 bg-gradient-to-b ${accent} to-transparent px-5 pb-4 pt-[max(4.5rem,calc(env(safe-area-inset-top,0px)+4rem))]`}>
        <div className="flex items-center gap-3">
          <AssetVisual item={item} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold text-foreground">
              {item.asset?.label ?? item.sourceName ?? 'Market'}
            </p>
            <p className="truncate text-[10px] text-muted-foreground/60">
              {item.asset?.name ?? (item.sourceName ? 'Market news' : 'AlgoInsight research')}
            </p>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wide whitespace-nowrap ${CATEGORY_STYLES[item.category]}`}>
            {item.category}
          </span>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[max(5rem,calc(env(safe-area-inset-bottom,0px)+4.5rem))]">
        <h2 className="text-[19px] font-bold leading-tight text-foreground">{item.headline}</h2>
        <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">{item.summary}</p>

        {active && item.sections?.map((s) => (
          <div key={s.heading} className="mt-4 rounded-2xl glass-surface p-3.5">
            <h3 className="text-[12px] font-semibold text-foreground/90">{s.heading}</h3>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground/80">{s.body}</p>
          </div>
        ))}

        {item.sourceName && (
          <p className="mt-4 text-[10px] leading-relaxed text-muted-foreground/60">
            Reported by {item.sourceName}{time ? ` · ${time}` : ''}. Headline and reporting belong to the
            original publisher; AlgoInsight links to it for context and does not claim it as its own reporting.
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          {item.asset?.appPath && (
            <button
              type="button"
              onClick={() => onOpenAsset(item.asset!.appPath!)}
              className="rounded-full bg-primary px-4 py-2 text-[12px] font-semibold text-primary-foreground active:scale-95"
            >
              Open {item.asset.label}
            </button>
          )}
          {item.sourceUrl && (
            <button
              type="button"
              onClick={() => openExternal(item.sourceUrl!)}
              className="flex items-center gap-1 rounded-full glass-surface px-4 py-2 text-[12px] font-semibold text-foreground active:scale-95"
            >
              Read at {item.sourceName} <ExternalLink className="h-3 w-3" />
            </button>
          )}
          {item.researchUrl && (
            <button
              type="button"
              onClick={() => openExternal(item.researchUrl!)}
              className="flex items-center gap-1 rounded-full glass-surface px-4 py-2 text-[12px] font-semibold text-foreground active:scale-95"
            >
              Read Full Research <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>

        <p className="mt-5 text-[9px] leading-relaxed text-muted-foreground/40">
          Research and education only. Nothing here is investment advice or a recommendation to transact.
        </p>
      </div>
    </article>
  );
}

export default function InsightsFeedPage() {
  const navigate = useNavigate();
  const { startId } = useParams<{ startId?: string }>();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(1);
  const [activeIndex, setActiveIndex] = useState(0);
  const [news, setNews] = useState<InsightItem[]>(() => cachedMarketNews());

  const total = localInsightCount();
  const local = useMemo(() => buildInsights(0, Math.min(pages * PAGE_SIZE, total)), [pages, total]);

  const items = useMemo(() => {
    const merged = [...news.slice(0, 4), ...local];
    const seen = new Set<string>();
    return merged.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
  }, [news, local]);

  useEffect(() => {
    let alive = true;
    fetchMarketNews().then((n) => {
      if (alive && n.length) setNews(n);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Jump to the tapped card's item on first paint.
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !startId) return;
    const target = decodeURIComponent(startId);
    const idx = items.findIndex((i) => i.id === target);
    if (idx < 0) return;
    jumped.current = true;
    const el = scrollerRef.current?.querySelector<HTMLElement>(`[data-insight-id="${CSS.escape(target)}"]`);
    if (el) {
      el.scrollIntoView({ block: 'start' });
      setActiveIndex(idx);
    }
  }, [items, startId]);

  // Track the visible item and extend the list before the reader hits the end.
  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const idx = Math.round(el.scrollTop / Math.max(1, el.clientHeight));
    setActiveIndex((prev) => (prev === idx ? prev : idx));
    if (idx >= items.length - 3 && local.length < total) setPages((p) => p + 1);
  }, [items.length, local.length, total]);

  return (
    <main className="fixed inset-0 z-[120] bg-background">
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.75rem))]">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="pointer-events-auto grid h-11 w-11 place-items-center rounded-full glass-surface active:scale-95"
        >
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <span className="pointer-events-none rounded-full glass-surface px-3 py-1.5 text-[10px] font-semibold text-muted-foreground">
          Market Insights
        </span>
      </header>

      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain scrollbar-none"
        style={{ scrollBehavior: 'auto' }}
      >
        {items.map((item, i) => (
          <InsightScreen
            key={item.id}
            item={item}
            active={Math.abs(i - activeIndex) <= RENDER_WINDOW}
            onOpenAsset={(path) => navigate(path)}
          />
        ))}
      </div>

      {activeIndex === 0 && items.length > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+1rem))] flex flex-col items-center gap-1 text-muted-foreground/50">
          <ChevronsUp className="h-4 w-4 animate-bounce" />
          <span className="text-[9px] font-medium">Swipe up for more</span>
        </div>
      )}
    </main>
  );
}
