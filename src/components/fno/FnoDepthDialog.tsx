/** F&O live market-depth dialog — 5-level bid/ask ladder with per-level
 *  qty bars + total buy/sell percentage, matching the look of the
 *  ZeroStake sheet. Fetches on open and every 2 s thereafter while
 *  mounted; the dialog closes stop the poll. Falls back to a "Live
 *  depth unavailable" state when the contract isn't in the upstream
 *  (off-hours, unknown weekly series, or non-NSE/BSE contracts). */
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getFnoMarketDepth, type MarketDepth, type NseExchange } from '@/lib/stocks/stocksApi';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contractId: string | null;
  exchange?: NseExchange;
  title: string;
  subtitle?: string;
}

const fmtQty = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)}Cr`;
  if (n >= 100_000) return `${(n / 100_000).toFixed(2)}L`;
  if (n >= 1000) return n.toLocaleString('en-IN');
  return String(Math.round(n));
};

const fmtPrice = (n: number): string => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function FnoDepthDialog({ open, onOpenChange, contractId, exchange = 'NSE', title, subtitle }: Props) {
  const [depth, setDepth] = useState<MarketDepth | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    if (!open || !contractId) return;
    aliveRef.current = true;
    setLoading(true);
    setErr(false);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const d = await getFnoMarketDepth(contractId, exchange);
        if (!aliveRef.current) return;
        setDepth(d);
        setErr(d == null || ((d.bids.length + d.asks.length) === 0));
        setLoading(false);
      } catch {
        if (aliveRef.current) { setErr(true); setLoading(false); }
      }
      if (aliveRef.current) timer = setTimeout(tick, 2000);
    };
    tick();
    return () => { aliveRef.current = false; if (timer) clearTimeout(timer); };
  }, [open, contractId, exchange]);

  const total = (depth?.totalBuyQty ?? 0) + (depth?.totalSellQty ?? 0);
  const buyPct = total > 0 ? ((depth?.totalBuyQty ?? 0) / total) * 100 : 0;
  const sellPct = total > 0 ? 100 - buyPct : 0;

  // Max per-level qty on each side — used for the inline qty bars.
  const maxBid = Math.max(1, ...(depth?.bids ?? []).map(l => l.quantity));
  const maxAsk = Math.max(1, ...(depth?.asks ?? []).map(l => l.quantity));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-border/60 bg-card p-0">
        <DialogHeader className="border-b border-border/60 px-4 py-3">
          <DialogTitle className="text-sm font-semibold">{title}</DialogTitle>
          {subtitle && <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p>}
        </DialogHeader>
        <div className="p-4">
          {loading ? (
            <div className="grid min-h-48 place-items-center text-xs text-muted-foreground">Loading depth…</div>
          ) : err || !depth || (depth.bids.length + depth.asks.length === 0) ? (
            <div className="grid min-h-48 place-items-center text-xs text-muted-foreground">
              Live depth unavailable for this contract.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-x-3 text-[11px]">
                <div className="flex items-center justify-between pb-2 text-muted-foreground">
                  <span>Bid price</span><span>Qty</span>
                </div>
                <div className="flex items-center justify-between pb-2 text-muted-foreground">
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

              <div className="mt-4 grid grid-cols-2 gap-x-3 text-[11px]">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Buy orders</span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="ml-auto">Sell orders</span>
                </div>
                <div className="pt-0.5 text-[13px] font-semibold text-foreground">{buyPct.toFixed(2)}%</div>
                <div className="pt-0.5 text-right text-[13px] font-semibold text-foreground">{sellPct.toFixed(2)}%</div>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="flex h-full">
                  <div className="h-full bg-gain" style={{ width: `${buyPct}%` }} />
                  <div className="h-full bg-loss" style={{ width: `${sellPct}%` }} />
                </div>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DepthRow({ side, price, qty, fillPct }: { side: 'bid' | 'ask'; price?: number; qty?: number; fillPct: number }) {
  const empty = price == null || qty == null;
  return (
    <div className={cn('relative my-0.5 flex items-center justify-between overflow-hidden rounded-sm px-2 py-1.5 text-[12px]', side === 'bid' ? 'text-gain' : 'text-loss')}>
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
