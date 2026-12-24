/** Inline F&O depth ladder — 5-level bid/ask with per-level qty bars
 *  and the total Buy/Sell orders split, rendered inside the parent
 *  (not in an overlaid dialog). Replaces the earlier FnoDepthDialog
 *  per user feedback: the depth should expand within the contract
 *  sheet as a drop-down, not cover the sheet with a modal.
 *
 *  Polls every 2 s in session and once a minute after hours, when the book
 *  cannot change; skips polls while the app is in the background.
 *
 *  After-hours behaviour (ZS parity): the upstream endpoint returns an
 *  empty book once the session closes. We cache the last non-empty
 *  snapshot per contract in localStorage and show it with an
 *  "After hours" badge so the ladder stays populated with the closing
 *  bids/asks + percentage instead of flipping to "unavailable". */
import { Fragment, useEffect, useRef, useState } from 'react';
import { getFnoMarketDepth, type MarketDepth, type FnoDepthExchange } from '@/lib/stocks/stocksApi';
import { cn } from '@/lib/utils';
import { isFnoMarketOpen, isMcxMarketOpen } from '../../../supabase/functions/_shared/options/instruments';

interface Props {
  contractId: string | null;
  exchange?: FnoDepthExchange;
}

interface CachedFnoDepth { depth: MarketDepth; savedAt: number }
const FNO_DEPTH_CACHE_PREFIX = 'depth:fno:v1:';

function readFnoCache(key: string): CachedFnoDepth | null {
  try {
    const raw = localStorage.getItem(FNO_DEPTH_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedFnoDepth;
    if (!parsed?.depth || !Number.isFinite(parsed.savedAt)) return null;
    return parsed;
  } catch { return null; }
}

function writeFnoCache(key: string, depth: MarketDepth): void {
  try {
    if ((depth.bids?.length ?? 0) + (depth.asks?.length ?? 0) === 0) return;
    localStorage.setItem(FNO_DEPTH_CACHE_PREFIX + key, JSON.stringify({ depth, savedAt: Date.now() } satisfies CachedFnoDepth));
  } catch { /* quota or private mode */ }
}

function ageLabel(ms: number): string {
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

const fmtQty = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)}Cr`;
  if (n >= 100_000) return `${(n / 100_000).toFixed(2)}L`;
  if (n >= 1000) return n.toLocaleString('en-IN');
  return String(Math.round(n));
};

const fmtPrice = (n: number): string =>
  `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function FnoDepthInline({ contractId, exchange = 'NSE' }: Props) {
  const cacheKey = `${exchange}:${contractId ?? ''}`;
  // Hydrate from the last-known snapshot so the ladder stays populated
  // after market close instead of flipping to "unavailable".
  const [cached, setCached] = useState<CachedFnoDepth | null>(() => (contractId ? readFnoCache(cacheKey) : null));
  const [live, setLive] = useState<MarketDepth | null>(null);
  const [loading, setLoading] = useState(!cached);
  const aliveRef = useRef(true);

  // Re-hydrate when the contract/exchange changes.
  useEffect(() => {
    setCached(contractId ? readFnoCache(cacheKey) : null);
    setLive(null);
    setLoading(true);
  }, [cacheKey, contractId]);

  useEffect(() => {
    if (!contractId) { setLoading(false); return; }
    aliveRef.current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wait = () => {
      const open = exchange === 'MCX' ? isMcxMarketOpen(Date.now()) : isFnoMarketOpen(Date.now());
      if (aliveRef.current) timer = setTimeout(tick, open ? 2000 : 60_000);
    };
    const tick = async () => {
      if (document.hidden) { wait(); return; }
      try {
        const d = await getFnoMarketDepth(contractId, exchange);
        if (!aliveRef.current) return;
        if (d && (d.bids.length + d.asks.length) > 0) {
          setLive(d);
          writeFnoCache(cacheKey, d);
          setCached({ depth: d, savedAt: Date.now() });
        } else {
          setLive(d); // keep live null-marker but don't clear cached
        }
        setLoading(false);
      } catch {
        if (aliveRef.current) setLoading(false);
      }
      wait();
    };
    tick();
    return () => { aliveRef.current = false; if (timer) clearTimeout(timer); };
  }, [contractId, exchange, cacheKey]);

  // Prefer live when it has data, otherwise the cached snapshot. Mark
  // as snapshot when the ladder isn't live so the UI can badge it.
  const liveHasData = (live?.bids.length ?? 0) + (live?.asks.length ?? 0) > 0;
  const depth: MarketDepth | null = liveHasData ? live : (cached?.depth ?? live);
  const isSnapshot = !liveHasData && !!cached;

  if (loading && !depth) {
    return <p className="py-3 text-center text-[11px] text-muted-foreground">Loading depth…</p>;
  }
  if (!depth || (depth.bids.length + depth.asks.length === 0)) {
    const open = exchange === 'MCX' ? isMcxMarketOpen(Date.now()) : isFnoMarketOpen(Date.now());
    return <p className="py-3 text-center text-[11px] text-muted-foreground">{open ? 'No buy or sell orders for this contract right now.' : 'The order book is empty while the market is closed.'}</p>;
  }

  // "Buy / Sell orders" percentages are a share of the TOTAL QUANTITY sitting
  // on the book (not order count — Groww doesn't expose an order count on
  // F&O depth, so it's the best proxy). Labelled accordingly so it isn't
  // misread as "number of orders".
  const total = (depth.totalBuyQty ?? 0) + (depth.totalSellQty ?? 0);
  const buyPct = total > 0 ? (depth.totalBuyQty / total) * 100 : 0;
  const sellPct = total > 0 ? 100 - buyPct : 0;
  const maxBid = Math.max(1, ...depth.bids.map(l => l.quantity));
  const maxAsk = Math.max(1, ...depth.asks.map(l => l.quantity));

  return (
    <>
      {isSnapshot && cached && (
        <div className="mb-1 flex items-center justify-end">
          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-warning">
            After hours · {ageLabel(Date.now() - cached.savedAt)} ago
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-3 text-[10px]">
        <div className="flex items-center justify-between pb-1 text-muted-foreground">
          <span>Bid price</span><span>Qty</span>
        </div>
        <div className="flex items-center justify-between pb-1 text-muted-foreground">
          <span>Ask price</span><span>Qty</span>
        </div>
        {Array.from({ length: 5 }).map((_, i) => {
          const b = depth.bids[i];
          const a = depth.asks[i];
          const bPct = b ? Math.max(6, (b.quantity / maxBid) * 100) : 0;
          const aPct = a ? Math.max(6, (a.quantity / maxAsk) * 100) : 0;
          return (
            <Fragment key={i}>
              <DepthRow side="bid" price={b?.price} qty={b?.quantity} fillPct={bPct} />
              <DepthRow side="ask" price={a?.price} qty={a?.quantity} fillPct={aPct} />
            </Fragment>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-3 text-[10px]">
        <div className="text-muted-foreground">Bid qty share</div>
        <div className="text-right text-muted-foreground">Ask qty share</div>
        <div className="pt-0.5 text-[12px] font-semibold text-foreground">{buyPct.toFixed(2)}%</div>
        <div className="pt-0.5 text-right text-[12px] font-semibold text-foreground">{sellPct.toFixed(2)}%</div>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="flex h-full">
          <div className="h-full bg-gain" style={{ width: `${buyPct}%` }} />
          <div className="h-full bg-loss" style={{ width: `${sellPct}%` }} />
        </div>
      </div>
    </>
  );
}

function DepthRow({ side, price, qty, fillPct }: { side: 'bid' | 'ask'; price?: number; qty?: number; fillPct: number }) {
  const empty = price == null || qty == null;
  return (
    <div className={cn('relative my-0.5 flex items-center justify-between overflow-hidden rounded-sm px-2 py-1 text-[11px]', side === 'bid' ? 'text-gain' : 'text-loss')}>
      <div
        className={cn('absolute inset-y-0 opacity-20', side === 'bid' ? 'left-0 bg-gain' : 'right-0 bg-loss')}
        style={{ width: `${fillPct}%` }}
        aria-hidden
      />
      <span className="relative z-10 font-mono tabular-nums">{empty ? '—' : fmtPrice(price!)}</span>
      <span className="relative z-10 font-mono font-semibold tabular-nums">{empty ? '—' : fmtQty(qty!)}</span>
    </div>
  );
}
