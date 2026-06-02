import { useNavigate } from 'react-router-dom';
import { Clock3, Hourglass, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import CryptoLogo from '@/components/CryptoLogo';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { formatINR } from '@/lib/exchangeRate';

export default function CryptoOpenOrders() {
  const { limitOrders, cancelLimitOrder } = useCryptoStore();
  const navigate = useNavigate();
  const openLimitOrders = limitOrders.filter((o) => o.status === 'pending');

  if (openLimitOrders.length === 0) return null;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Clock3 className="h-3 w-3 text-warning/70" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">Crypto Limit Orders</h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground/40">{openLimitOrders.length} active</span>
      </div>
      <div className="space-y-2">
        {openLimitOrders.map((o) => {
          const pair = CRYPTO_PAIRS.find((p) => p.symbol === o.pair);
          const baseAsset = pair?.baseAsset || o.pair.replace('USDT', '');
          const isBuy = o.side === 'buy';
          const handleCancel = async () => {
            try {
              await cancelLimitOrder(o.id, 'user_cancelled');
              toast.success(isBuy ? 'Limit order cancelled. Funds released back to your balance.' : 'Limit order cancelled.');
            } catch (err: any) {
              toast.error(err?.message || 'Could not cancel order');
            }
          };
          return (
            <div key={o.id} className="glass-surface rounded-2xl p-3">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="flex min-w-0 items-center gap-2.5 cursor-pointer active:opacity-70"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/crypto/${encodeURIComponent(o.pair)}`)}
                  onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/crypto/${encodeURIComponent(o.pair)}`); }}
                >
                  <CryptoLogo baseAsset={baseAsset} size={32} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[13px] font-bold text-foreground">{pair?.label || o.pair}</p>
                      <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${isBuy ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss'}`}>
                        {isBuy ? 'LONG' : 'SHORT'}
                      </span>
                      <span className="rounded-md bg-muted/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground/80">LIMIT</span>
                    </div>
                    <p className="truncate text-[10px] font-medium text-muted-foreground/50">{baseAsset}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="flex items-center gap-1 rounded-md bg-muted/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground/80">
                    <Hourglass className="h-2.5 w-2.5" />
                    Waiting to hit target
                  </span>
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-loss/10 text-loss/80 active:scale-95"
                    aria-label="Cancel limit order"
                  >
                    <XCircle className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/15 pt-3">
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{isBuy ? 'Limit' : 'Target'}</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{formatINR(o.limitPriceInr)}</p>
                </div>
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Qty</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{o.quantity}</p>
                </div>
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{isBuy ? 'Cash on Hold' : 'Crypto on Hold'}</p>
                  <p className="font-mono text-[11px] font-bold text-warning/80">
                    {isBuy ? formatINR(o.lockedAmountInr || (o.limitPriceInr * o.quantity)) : `${o.quantity} ${baseAsset}`}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
