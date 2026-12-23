// Market Depth + OHLC tile for the stock detail page.
// Shows aggregate buy/sell pressure (totals + bar) and a small OHLC candle,
// matching the layout ZeroStake renders on its stock sheet. Data source is
// the upstream `tr_live_book` CASH endpoint, proxied through the `market-data`
// edge function. Polls every 5s while the market is open.
//
// After-hours behaviour (ZS parity): the upstream endpoint returns an empty
// book once the session closes. We cache the last non-empty snapshot per
// (symbol, exchange) in localStorage and show it with an "After hours" badge
// so the user still sees the closing buy/sell percentage, instead of a dead
// "No market depth" strip.
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3 } from 'lucide-react';
import { getMarketDepth, type NseExchange, type MarketDepth } from '@/lib/stocks/stocksApi';

interface Props {
  symbol: string;
  exchange?: NseExchange;
  ohlc?: { open: number | null; high: number | null; low: number | null; close: number | null };
}

interface CachedDepth {
  depth: MarketDepth;
  savedAt: number;
}

const DEPTH_CACHE_PREFIX = 'depth:cash:v1:';

function readCachedDepth(key: string): CachedDepth | null {
  try {
    const raw = localStorage.getItem(DEPTH_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedDepth;
    if (!parsed?.depth || !Number.isFinite(parsed.savedAt)) return null;
    return parsed;
  } catch { return null; }
}

function writeCachedDepth(key: string, depth: MarketDepth): void {
  try {
    const total = (depth.totalBuyQty ?? 0) + (depth.totalSellQty ?? 0);
    if (total <= 0) return;
    localStorage.setItem(DEPTH_CACHE_PREFIX + key, JSON.stringify({ depth, savedAt: Date.now() } satisfies CachedDepth));
  } catch { /* quota or private mode */ }
}

function fmtAgeLabel(ms: number): string {
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  return `${days} d ago`;
}

const fmtQty = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)}Cr`;
  if (n >= 100_000) return `${(n / 100_000).toFixed(2)}L`;
  if (n >= 1000) return n.toLocaleString('en-IN');
  return String(Math.round(n));
};

const fmtPrice = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(n) ? '—' : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function StockMarketDepth({ symbol, exchange = 'NSE', ohlc }: Props) {
  const cacheKey = `${exchange}:${symbol.toUpperCase()}`;
  // Hydrate from the last-known snapshot first so the strip never flashes
  // empty while the first fetch is in flight (ZS parity).
  const [cached, setCached] = useState<CachedDepth | null>(() => readCachedDepth(cacheKey));
  const [live, setLive] = useState<MarketDepth | null>(null);
  const [loading, setLoading] = useState(!cached);
  const aliveRef = useRef(true);

  // Re-hydrate when the (symbol, exchange) key changes so a tab switch
  // lands on the right stock's last snapshot instantly.
  useEffect(() => {
    setCached(readCachedDepth(cacheKey));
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
          if (d) {
            const total = (d.totalBuyQty ?? 0) + (d.totalSellQty ?? 0);
            if (total > 0) {
              writeCachedDepth(cacheKey, d);
              setCached({ depth: d, savedAt: Date.now() });
            }
          }
        }
      } catch {
        if (aliveRef.current) setLoading(false);
      }
      if (aliveRef.current) timer = setTimeout(tick, 5000);
    };
    tick();
    return () => { aliveRef.current = false; if (timer) clearTimeout(timer); };
  }, [symbol, exchange, cacheKey]);

  // Prefer live when it has data, otherwise fall back to the cached
  // snapshot so the bar keeps reading after market close.
  const liveTotal = (live?.totalBuyQty ?? 0) + (live?.totalSellQty ?? 0);
  const depth: MarketDepth | null = liveTotal > 0 ? live : (cached?.depth ?? live);
  const isSnapshot = liveTotal <= 0 && !!cached;
  const total = (depth?.totalBuyQty ?? 0) + (depth?.totalSellQty ?? 0);
  const buyPct = total > 0 ? Math.round(((depth?.totalBuyQty ?? 0) / total) * 1000) / 10 : 0;
  const sellPct = total > 0 ? 100 - buyPct : 0;
  const ageLabel = isSnapshot && cached ? fmtAgeLabel(Date.now() - cached.savedAt) : null;

  return (
    <div className="space-y-3">
      {/* Market Depth card */}
      <div className="rounded-2xl bg-card/40 p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-primary/10 p-1">
              <BarChart3 className="w-3.5 h-3.5 text-primary" />
            </span>
            <span className="text-xs font-semibold text-foreground/80">Market Depth</span>
          </div>
          {/* After-hours badge — shown only when we're serving a cached
              snapshot because the upstream live book is empty. */}
          {isSnapshot && (
            <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-warning">
              After hours · {ageLabel}
            </span>
          )}
        </div>

        {loading && !cached ? (
          <div className="flex items-center justify-between text-xs text-muted-foreground/60 py-2">
            <span>Loading depth…</span>
          </div>
        ) : total <= 0 ? (
          <p className="text-[11px] text-muted-foreground/60 py-2">
            Depth will appear once the stock has traded in a live session.
          </p>
        ) : (
          <>
            <div className="flex justify-between mb-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <ArrowUp className="w-3 h-3 text-gain" />
                  <span className="text-[10px] text-muted-foreground/70 uppercase tracking-wider">Buy Orders</span>
                </div>
                <p className="text-sm font-bold text-gain tabular-nums mt-0.5">{fmtQty(depth?.totalBuyQty ?? 0)}</p>
              </div>
              <div className="text-right">
                <div className="flex items-center gap-1.5 justify-end">
                  <ArrowDown className="w-3 h-3 text-loss" />
                  <span className="text-[10px] text-muted-foreground/70 uppercase tracking-wider">Sell Orders</span>
                </div>
                <p className="text-sm font-bold text-loss tabular-nums mt-0.5">{fmtQty(depth?.totalSellQty ?? 0)}</p>
              </div>
            </div>

            {/* Proportional bar */}
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted/20">
              <div className="h-full bg-gain transition-all duration-300" style={{ width: `${buyPct}%` }} />
              <div
                className="absolute top-0 h-full bg-loss transition-all duration-300"
                style={{ left: `${buyPct}%`, width: `${sellPct}%` }}
              />
            </div>

            <div className="flex justify-between mt-2">
              <span className="text-[11px] font-semibold text-gain">{buyPct.toFixed(1)}%</span>
              <span className="text-[11px] font-semibold text-loss">{sellPct.toFixed(1)}%</span>
            </div>
          </>
        )}
      </div>

      {/* OHLC candle tile */}
      {ohlc && (ohlc.open != null || ohlc.high != null || ohlc.low != null || ohlc.close != null) && (
        <OhlcCandleTile ohlc={ohlc} />
      )}
    </div>
  );
}

function OhlcCandleTile({ ohlc }: { ohlc: { open: number | null; high: number | null; low: number | null; close: number | null } }) {
  const { open: o, high: h, low: l, close: c } = ohlc;
  // Values for the SVG candle. Fall back to 0 so NaN never leaks into transforms.
  const high = h ?? Math.max(o ?? 0, c ?? 0);
  const low = l ?? Math.min(o ?? Infinity, c ?? Infinity);
  const range = Math.max(0.001, high - low);
  const scale = 100 / range; // candle plotted in a 100-unit tall box
  const y = (v: number) => Math.max(0, Math.min(100, (high - v) * scale));
  const bullish = (c ?? 0) >= (o ?? 0);
  const bodyTop = y(Math.max(o ?? 0, c ?? 0));
  const bodyBot = y(Math.min(o ?? 0, c ?? 0));

  return (
    <div className="rounded-2xl border border-gain/30 bg-card/40 p-4">
      <div className="flex items-center gap-4">
        <div className="flex-1 space-y-2">
          <OhlcRow label="O" value={o} color="text-gain" />
          <OhlcRow label="H" value={h} color="text-gain" />
          <OhlcRow label="L" value={l} color="text-gain" />
          <OhlcRow label="C" value={c} color="text-gain" />
        </div>
        <svg viewBox="0 0 20 120" width="36" height="140" className="shrink-0">
          {/* wick */}
          <line
            x1="10" x2="10"
            y1={10 + y(high) * 1.0}
            y2={10 + y(low) * 1.0}
            stroke={bullish ? 'hsl(var(--gain))' : 'hsl(var(--loss))'}
            strokeWidth="1.5"
          />
          {/* body */}
          <rect
            x="4"
            y={10 + bodyTop}
            width="12"
            height={Math.max(2, bodyBot - bodyTop)}
            fill={bullish ? 'hsl(var(--gain))' : 'hsl(var(--loss))'}
            rx="1"
          />
        </svg>
      </div>
    </div>
  );
}

function OhlcRow({ label, value, color }: { label: string; value: number | null | undefined; color: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-sm font-bold text-foreground/70 w-4">{label}:</span>
      <span className={`text-sm font-bold tabular-nums ${color}`}>{fmtPrice(value)}</span>
    </div>
  );
}
