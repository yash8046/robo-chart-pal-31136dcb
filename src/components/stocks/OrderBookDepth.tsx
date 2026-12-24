// Level-II order book (top-5 bids / top-5 asks) — the view ZeroStake renders
// on its stock-detail sheet. Each row has a proportional green/red fill bar
// scaled against the max quantity on that side, so the heaviest level reads
// at a glance. The totals strip at the bottom shows aggregate buy-vs-sell
// pressure as a single proportional bar (same look as StockMarketDepth, kept
// here so both pieces render in one card).
//
// Data source: /market/depth → upstream `tr_live_book`. Polls every 5 s while
// the component is mounted. Empty levels (market closed, delisted symbol) are
// rendered as a quiet placeholder — same behaviour as the simpler totals view.

import { useEffect, useRef, useState } from 'react';
import { getMarketDepth, type NseExchange, type MarketDepth } from '@/lib/stocks/stocksApi';

const POLL_MS = 5_000;

// Cache the last non-empty book in localStorage so the ladder stays
// populated after market close (ZS parity). Shows an "After hours"
// badge on the totals strip.
interface CachedBook { depth: MarketDepth; savedAt: number }
const BOOK_CACHE_PREFIX = 'depth:book:v1:';

function readBookCache(key: string): CachedBook | null {
  try {
    const raw = localStorage.getItem(BOOK_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedBook;
    if (!parsed?.depth || !Number.isFinite(parsed.savedAt)) return null;
    return parsed;
  } catch { return null; }
}

function writeBookCache(key: string, depth: MarketDepth): void {
  try {
    if ((depth.bids?.length ?? 0) + (depth.asks?.length ?? 0) === 0) return;
    localStorage.setItem(BOOK_CACHE_PREFIX + key, JSON.stringify({ depth, savedAt: Date.now() } satisfies CachedBook));
  } catch { /* quota or private mode */ }
}

function bookAgeLabel(ms: number): string {
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

const fmtQty = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)}Cr`;
  if (n >= 100_000) return `${(n / 100_000).toFixed(2)}L`;
  if (n >= 1000) return n.toLocaleString('en-IN');
  return String(Math.round(n));
};

const fmtPrice = (n: number): string =>
  n > 0 ? `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';

export function OrderBookDepth({ symbol, exchange = 'NSE' }: { symbol: string; exchange?: NseExchange }) {
  const cacheKey = `${exchange}:${symbol.toUpperCase()}`;
  const [cached, setCached] = useState<CachedBook | null>(() => readBookCache(cacheKey));
  const [live, setLive] = useState<MarketDepth | null>(null);
  const [loading, setLoading] = useState(!cached);
  const aliveRef = useRef(true);

  useEffect(() => {
    setCached(readBookCache(cacheKey));
    setLive(null);
    setLoading(true);
  }, [cacheKey]);

  useEffect(() => {
    aliveRef.current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const d = await getMarketDepth(symbol, exchange);
        if (aliveRef.current) {
          setLive(d);
          setLoading(false);
          if (d && (d.bids.length + d.asks.length > 0)) {
            writeBookCache(cacheKey, d);
            setCached({ depth: d, savedAt: Date.now() });
          }
        }
      } catch {
        if (aliveRef.current) setLoading(false);
      }
      if (aliveRef.current) timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => { aliveRef.current = false; if (timer) clearTimeout(timer); };
  }, [symbol, exchange, cacheKey]);

  const liveHasLevels = (live?.bids.length ?? 0) + (live?.asks.length ?? 0) > 0;
  const depth: MarketDepth | null = liveHasLevels ? live : (cached?.depth ?? live);
  const isSnapshot = !liveHasLevels && !!cached;
  const bids = (depth?.bids ?? []).slice(0, 5);
  const asks = (depth?.asks ?? []).slice(0, 5);
  const totalBuyQty = depth?.totalBuyQty ?? bids.reduce((s, r) => s + r.quantity, 0);
  const totalSellQty = depth?.totalSellQty ?? asks.reduce((s, r) => s + r.quantity, 0);
  const total = totalBuyQty + totalSellQty;
  const buyPct = total > 0 ? Math.round((totalBuyQty / total) * 1000) / 10 : 0;
  const sellPct = total > 0 ? 100 - buyPct : 0;

  // Fill-bar scale: per-side max determines 100% so the deepest level maxes
  // out its own column (mirrors ZeroStake). Falls back to 1 to avoid /0.
  const maxBid = Math.max(1, ...bids.map(b => b.quantity));
  const maxAsk = Math.max(1, ...asks.map(a => a.quantity));

  const hasLevels = bids.length > 0 || asks.length > 0;

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 p-3">
      {loading && !cached ? (
        <div className="py-4 text-center text-xs text-muted-foreground/60">Loading order book…</div>
      ) : !hasLevels ? (
        <p className="py-3 text-center text-[11px] text-muted-foreground/60">
          Order book appears once the stock trades in a live session.
        </p>
      ) : (
        <>
          {/* After-hours badge — shown when live book is empty and we're
              serving a cached snapshot. */}
          {isSnapshot && cached && (
            <div className="mb-1 flex items-center justify-end">
              <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-warning">
                After hours · {bookAgeLabel(Date.now() - cached.savedAt)}
              </span>
            </div>
          )}
          {/* Column headers */}
          <div className="grid grid-cols-2 gap-3 px-1 pb-2 text-[10.5px] text-muted-foreground/60">
            <div className="flex justify-between">
              <span>Bid price</span>
              <span>Qty</span>
            </div>
            <div className="flex justify-between">
              <span>Ask price</span>
              <span>Qty</span>
            </div>
          </div>

          {/* Five bid/ask rows side-by-side */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              {Array.from({ length: 5 }).map((_, i) => {
                const b = bids[i];
                const pct = b ? Math.min(100, (b.quantity / maxBid) * 100) : 0;
                return <DepthRow key={`b${i}`} side="bid" price={b?.price} qty={b?.quantity} pct={pct} />;
              })}
            </div>
            <div className="space-y-1.5">
              {Array.from({ length: 5 }).map((_, i) => {
                const a = asks[i];
                const pct = a ? Math.min(100, (a.quantity / maxAsk) * 100) : 0;
                return <DepthRow key={`a${i}`} side="ask" price={a?.price} qty={a?.quantity} pct={pct} />;
              })}
            </div>
          </div>

          {/* Totals strip */}
          <div className="mt-3 border-t border-border/40 pt-3">
            <div className="flex items-center justify-between text-[11px]">
              <div>
                <p className="text-muted-foreground/60">Buy orders</p>
                <p className="font-mono text-sm font-bold text-foreground tabular-nums">{buyPct.toFixed(2)}%</p>
              </div>
              <div className="text-right">
                <p className="text-muted-foreground/60">Sell orders</p>
                <p className="font-mono text-sm font-bold text-foreground tabular-nums">{sellPct.toFixed(2)}%</p>
              </div>
            </div>
            <div className="relative mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted/20">
              <div className="h-full bg-gain transition-all duration-300" style={{ width: `${buyPct}%` }} />
              <div
                className="absolute top-0 h-full bg-loss transition-all duration-300"
                style={{ left: `${buyPct}%`, width: `${sellPct}%` }}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function DepthRow({ side, price, qty, pct }: { side: 'bid' | 'ask'; price: number | undefined; qty: number | undefined; pct: number }) {
  const isBid = side === 'bid';
  const colorText = isBid ? 'text-gain' : 'text-loss';
  const fillBg = isBid ? 'bg-gain/15' : 'bg-loss/15';
  // Bid fill grows from the LEFT, ask fill grows from the RIGHT, matching the
  // reference layout (reads toward the midpoint, away from the price column).
  const fillAnchor = isBid ? 'left-0' : 'right-0';
  const hasData = price != null && price > 0;

  return (
    <div className="relative h-7 rounded-md overflow-hidden">
      <div
        className={`absolute top-0 ${fillAnchor} h-full ${fillBg} transition-[width] duration-300`}
        style={{ width: hasData ? `${pct}%` : '0%' }}
      />
      <div className="relative flex h-full items-center justify-between px-2 text-[12px] font-mono tabular-nums">
        <span className={`${colorText} ${hasData ? 'font-semibold' : 'opacity-30'}`}>
          {hasData ? fmtPrice(price!) : '—'}
        </span>
        <span className={`${colorText} ${hasData ? 'font-semibold' : 'opacity-30'}`}>
          {hasData ? fmtQty(qty ?? 0) : '—'}
        </span>
      </div>
    </div>
  );
}
