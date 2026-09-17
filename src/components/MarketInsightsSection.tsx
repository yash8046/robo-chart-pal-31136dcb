/**
 * MarketInsightsSection — horizontal content-discovery rail on the Stocks home
 * screen, sitting between "Recently Viewed" and "Stocks You May Like".
 *
 * It subscribes to no store and issues no price request: preview copy comes
 * from the existing research content builders, and prices (when shown at all)
 * come from the caches the home screen already fills. Tapping a card opens the
 * full-screen vertical insight feed at /insights.
 */

import { memo, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Newspaper } from 'lucide-react';
import StockLogo from '@/components/StockLogo';
import CryptoLogo from '@/components/CryptoLogo';
import { buildInsights, type InsightItem } from '@/lib/insights/insightSources';
import { cachedMarketNews, fetchMarketNews } from '@/lib/insights/marketNews';

const CATEGORY_STYLES: Record<InsightItem['category'], string> = {
  News: 'bg-primary/12 text-primary',
  Research: 'bg-gain/12 text-gain',
  Analysis: 'bg-warning/12 text-warning',
  Education: 'bg-secondary/40 text-muted-foreground',
};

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

function AssetIcon({ item }: { item: InsightItem }) {
  const asset = item.asset;
  if (asset?.kind === 'crypto' && asset.baseAsset) {
    return <CryptoLogo baseAsset={asset.baseAsset} size={28} />;
  }
  if (asset?.kind === 'stock' && asset.quoteKey) {
    return <StockLogo symbol={asset.quoteKey} name={asset.name} size="sm" />;
  }
  return (
    <div className="grid h-7 w-7 place-items-center rounded-lg bg-primary/10">
      <Newspaper className="h-3.5 w-3.5 text-primary" />
    </div>
  );
}

function InsightCard({ item, onOpen }: { item: InsightItem; onOpen: () => void }) {
  const time = relativeTime(item.publishedAt);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-w-[230px] max-w-[240px] flex-shrink-0 flex-col gap-2 rounded-3xl glass-surface p-3.5 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex items-center gap-2">
        <AssetIcon item={item} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-bold text-foreground">
            {item.asset?.label ?? 'Market'}
          </p>
          <p className="truncate text-[9px] text-muted-foreground/60">
            {item.asset?.name ?? (item.sourceName ? 'Market news' : 'AlgoInsight research')}
          </p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[8px] font-semibold uppercase tracking-wide whitespace-nowrap ${CATEGORY_STYLES[item.category]}`}>
          {item.category}
        </span>
      </div>

      <p className="line-clamp-2 text-[12px] font-semibold leading-snug text-foreground/90">
        {item.headline}
      </p>
      <p className="line-clamp-2 text-[10px] leading-relaxed text-muted-foreground/70">
        {item.summary}
      </p>

      <div className="mt-auto flex items-center justify-between pt-0.5">
        <span className="truncate text-[9px] text-muted-foreground/50">
          {item.sourceName ? `${item.sourceName}${time ? ` · ${time}` : ''}` : 'AlgoInsight'}
        </span>
        <ChevronRight className="h-3 w-3 text-muted-foreground/40" />
      </div>
    </button>
  );
}

function MarketInsightsSection() {
  const navigate = useNavigate();
  // Local research previews build synchronously from in-memory catalogs.
  const local = useMemo(() => buildInsights(0, 6), []);
  const [news, setNews] = useState<InsightItem[]>(() => cachedMarketNews());

  useEffect(() => {
    let alive = true;
    fetchMarketNews().then((items) => {
      if (alive && items.length) setNews(items);
    });
    return () => {
      alive = false;
    };
  }, []);

  const cards = useMemo(() => [...news.slice(0, 2), ...local].slice(0, 5), [news, local]);
  if (cards.length === 0) return null;

  const open = (id?: string) => navigate(id ? `/insights/${encodeURIComponent(id)}` : '/insights');

  return (
    <section aria-label="Market Insights">
      <div className="mb-2.5 flex items-end justify-between px-1">
        <div>
          <h2 className="text-[13px] font-medium text-foreground">Market Insights</h2>
          <p className="text-[9px] text-muted-foreground/50">Latest market news • Research • Analysis</p>
        </div>
        <button
          type="button"
          onClick={() => open()}
          className="flex items-center gap-0.5 rounded-full px-2 py-1 text-[10px] font-semibold text-primary active:scale-95"
        >
          View All <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1 scrollbar-thin">
        {cards.map((item) => (
          <InsightCard key={item.id} item={item} onOpen={() => open(item.id)} />
        ))}
      </div>
    </section>
  );
}

export default memo(MarketInsightsSection);
