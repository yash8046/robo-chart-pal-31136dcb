import { Clock3, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import StockLogo from '@/components/StockLogo';
import { useTradingStore } from '@/stores/tradingStore';
import { displayStockSymbol } from '@/lib/displaySymbols';

const formatINR = (value: number) => `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function OpenOrders() {
  const { limitOrders, cancelLimitOrder } = useTradingStore();
  const openOrders = limitOrders.filter((order) => order.status === 'pending');

  if (openOrders.length === 0) return null;

  const handleCancel = async (orderId: string) => {
    try {
      await cancelLimitOrder(orderId);
      toast.success('Limit order cancelled. Locked funds released.');
    } catch (err: any) {
      toast.error(err?.message || 'Could not cancel order');
    }
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Clock3 className="h-3 w-3 text-warning/70" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">Open Orders</h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground/40">{openOrders.length} pending</span>
      </div>

      <div className="space-y-2">
        {openOrders.map((order) => (
          <div key={order.id} className="glass-surface rounded-2xl p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <StockLogo symbol={order.symbol} name={order.stockName} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[13px] font-bold text-foreground">{displayStockSymbol(order.symbol)}</p>
                    <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${order.side === 'sell' ? 'bg-loss/10 text-loss' : 'bg-profit/10 text-profit'}`}>
                      {order.side === 'sell' ? 'SHORT' : 'LONG'}
                    </span>
                  </div>
                  <p className="truncate text-[10px] font-medium text-muted-foreground/50">{order.stockName}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleCancel(order.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-loss/10 text-loss/80 active:scale-95"
                aria-label="Cancel limit order"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/15 pt-3">
              <div>
                <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{order.side === 'sell' ? 'Target' : 'Limit'}</p>
                <p className="font-mono text-[11px] font-bold text-foreground/80">{formatINR(order.limitPrice)}</p>
              </div>
              <div>
                <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Qty</p>
                <p className="font-mono text-[11px] font-bold text-foreground/80">{order.quantity}</p>
              </div>
              <div>
                <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{order.side === 'sell' ? 'Reserved' : 'Locked'}</p>
                <p className="font-mono text-[11px] font-bold text-warning/80">
                  {order.side === 'sell' ? `${order.quantity} sh` : formatINR(order.lockedAmount)}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}