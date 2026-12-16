/** Inline F&O depth ladder — 5-level bid/ask with per-level qty bars
 *  and the total Buy/Sell orders split, rendered inside the parent
 *  (not in an overlaid dialog). Replaces the earlier FnoDepthDialog
 *  per user feedback: the depth should expand within the contract
 *  sheet as a drop-down, not cover the sheet with a modal.
 *
 *  Polls every 2 s while mounted and unmounts stop the poll (parent
 *  only renders this when the collapsible is open). Falls back to a
 *  "Live depth unavailable" line when the contractId isn't in the
 *  upstream (off-hours, unknown weekly series, non-NSE/BSE contract). */
import { useEffect, useRef, useState } from 'react';
import { getFnoMarketDepth, type MarketDepth, type FnoDepthExchange } from '@/lib/stocks/stocksApi';
import { cn } from '@/lib/utils';

interface Props {
  contractId: string | null;
  exchange?: FnoDepthExchange;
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
  const [depth, setDepth] = useState<MarketDepth | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setErr] = useState(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    if (!contractId) { setErr(true); setLoading(false); return; }
    aliveRef.current = true;
    setLoading(true);
    // Don't reset depth on contract/exchange change — we want to keep
    // whatever's on screen while the next fetch is in flight.
    setErr(false);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const d = await getFnoMarketDepth(contractId, exchange);
        if (!aliveRef.current) return;
        // Only replace the on-screen snapshot when the new one is real
        // data. A null / empty response (market closed, upstream hiccup,
        // weekly expiry gone) leaves the last good snapshot visible so
        // the depth doesn't flash in and out as the market goes closed.
        if (d && (d.bids.length + d.asks.length) > 0) {
          setDepth(d);
          setErr(false);
        } else if (!depth) {
          setErr(true);
        }
        setLoading(false);
      } catch {
        if (aliveRef.current && !depth) { setErr(true); setLoading(false); }
      }
      if (aliveRef.current) timer = setTimeout(tick, 2000);
    };
    tick();
    return () => { aliveRef.current = false; if (timer) clearTimeout(timer); };
    // Intentionally omit `depth` from deps — it changes every tick and would
    // re-run the effect instead of keeping the poll going.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId, exchange]);

  if (loading && !depth) {
    return <p className="py-3 text-center text-[11px] text-muted-foreground">Loading depth…</p>;
  }
  if (!depth || (depth.bids.length + depth.asks.length === 0)) {
    return <p className="py-3 text-center text-[11px] text-muted-foreground">Live depth unavailable for this contract.</p>;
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
            <>
              <DepthRow key={`b-${i}`} side="bid" price={b?.price} qty={b?.quantity} fillPct={bPct} />
              <DepthRow key={`a-${i}`} side="ask" price={a?.price} qty={a?.quantity} fillPct={aPct} />
            </>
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
