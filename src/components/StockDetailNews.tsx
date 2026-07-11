import { useFinnhub } from '@/hooks/useFinnhub';
import { Newspaper, ExternalLink } from 'lucide-react';

interface NewsItem {
  category: string;
  datetime: number;
  headline: string;
  id: number;
  image: string;
  related: string;
  source: string;
  summary: string;
  url: string;
}

function timeAgo(ts: number): string {
  const diff = Date.now() / 1000 - ts;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function StockDetailNews({ symbol }: { symbol: string }) {
  const { data, loading, error } = useFinnhub<NewsItem[]>('company-news', symbol);

  if (loading) {
    return (
      <div className="space-y-2.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl bg-card/40 p-4 h-24 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center">
        <p className="text-xs text-muted-foreground/60">News temporarily unavailable</p>
      </div>
    );
  }

  const items = (data || []).filter(n => n.headline).slice(0, 30);

  if (!items.length) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center">
        <Newspaper className="w-8 h-8 mx-auto text-muted-foreground/40 mb-2" />
        <p className="text-xs text-muted-foreground/60">No recent news for this stock</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {items.map((n) => (
        <a
          key={n.id}
          href={n.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-2xl bg-card/40 p-4 active:scale-[0.99] transition-transform"
        >
          <div className="flex gap-3">
            {n.image ? (
              <img
                src={n.image}
                alt=""
                loading="lazy"
                className="w-16 h-16 rounded-xl object-cover flex-shrink-0 bg-muted/20"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-muted/20 flex items-center justify-center flex-shrink-0">
                <Newspaper className="w-5 h-5 text-muted-foreground/40" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="text-[10px] font-bold text-primary uppercase tracking-wider truncate">{n.source}</span>
                <span className="text-[10px] text-muted-foreground/50">· {timeAgo(n.datetime)}</span>
              </div>
              <p className="text-[13px] font-semibold text-foreground leading-snug line-clamp-2 mb-1">{n.headline}</p>
              {n.summary && (
                <p className="text-[11px] text-muted-foreground/70 line-clamp-2 leading-snug">{n.summary}</p>
              )}
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-muted-foreground/40 flex-shrink-0 mt-1" />
          </div>
        </a>
      ))}
    </div>
  );
}
