import { useNavigate } from 'react-router-dom';
import { Clock3, Hourglass, XCircle, Target, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import CryptoLogo from '@/components/CryptoLogo';
import { CRYPTO_PAIRS, useCryptoStore, type CryptoLimitOrder } from '@/stores/cryptoStore';
import { formatINR, formatPrice } from '@/lib/exchangeRate';
import { useAuth } from '@/contexts/AuthContext';

type Group =
  | { kind: 'single'; order: CryptoLimitOrder }
  | { kind: 'bracket'; groupId: string; parent?: CryptoLimitOrder; sl?: CryptoLimitOrder; tp?: CryptoLimitOrder; pair: string };

function groupOrders(orders: CryptoLimitOrder[]): Group[] {
  const groups: Group[] = [];
  const seenBracket = new Set<string>();
  for (const o of orders) {
    if (o.bracketGroupId) {
      if (seenBracket.has(o.bracketGroupId)) continue;
      seenBracket.add(o.bracketGroupId);
      const siblings = orders.filter((x) => x.bracketGroupId === o.bracketGroupId);
      groups.push({
        kind: 'bracket',
        groupId: o.bracketGroupId,
        parent: siblings.find((x) => x.orderCategory === 'bracket'),
        sl: siblings.find((x) => x.orderCategory === 'stop_loss'),
        tp: siblings.find((x) => x.orderCategory === 'target'),
        pair: o.pair,
      });
    } else {
      groups.push({ kind: 'single', order: o });
    }
  }
  return groups;
}

export default function CryptoOpenOrders() {
  const { limitOrders, cancelLimitOrder } = useCryptoStore();
  const { isGuest } = useAuth();
  const navigate = useNavigate();
  const openLimitOrders = limitOrders.filter((o) => o.status === 'pending');

  if (isGuest || openLimitOrders.length === 0) return null;

  const groups = groupOrders(openLimitOrders);

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Clock3 className="h-3 w-3 text-warning/70" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">Crypto Limit Orders</h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground/40">{groups.length} active</span>
      </div>
      <div className="space-y-2">
        {groups.map((g) => {
          if (g.kind === 'single') {
            const o = g.order;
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
                          {isBuy ? 'Buy' : 'Sell'}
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
                    {/* Crypto limit prices are anchored in USD — render via the live FX rate
                        so the displayed value EXACTLY matches what the user typed (was
                        previously routed through the fixed 1USD=100INR account peg, which
                        made e.g. $570 appear as ~$550). */}
                    <p className="font-mono text-[11px] font-bold text-foreground/80">{formatPrice(o.limitPriceUsd, 'USD')}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Qty</p>
                    <p className="font-mono text-[11px] font-bold text-foreground/80">{o.quantity}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{isBuy ? 'Cash on Hold' : 'Crypto on Hold'}</p>
                    <p className="font-mono text-[11px] font-bold text-warning/80">
                      {isBuy ? formatPrice(o.limitPriceUsd * o.quantity, 'USD') : `${o.quantity} ${baseAsset}`}
                    </p>
                  </div>
                </div>
              </div>
            );
          }

          // Bracket group card
          const repr = g.parent || g.sl || g.tp!;
          const pair = CRYPTO_PAIRS.find((p) => p.symbol === g.pair);
          const baseAsset = pair?.baseAsset || g.pair.replace('USDT', '');
          const entryInr = g.parent?.limitPriceInr ?? 0;
          const slInr = g.sl?.limitPriceInr ?? (g.parent?.stopLossPriceUsd ? g.parent.stopLossPriceUsd * (g.parent.limitPriceInr / g.parent.limitPriceUsd) : 0);
          const tpInr = g.tp?.limitPriceInr ?? (g.parent?.targetPriceUsd ? g.parent.targetPriceUsd * (g.parent.limitPriceInr / g.parent.limitPriceUsd) : 0);
          const parentPending = g.parent?.status === 'pending';
          const cancelTargetId = parentPending ? g.parent!.id : (g.sl?.id || g.tp?.id || repr.id);
          const handleCancelGroup = async () => {
            try {
              await cancelLimitOrder(cancelTargetId, 'user_cancelled_bracket');
              toast.success(parentPending
                ? 'Bracket cancelled. Funds released back to your balance.'
                : 'SL and TP cancelled.');
            } catch (err: any) {
              toast.error(err?.message || 'Could not cancel bracket');
            }
          };
          return (
            <div key={g.groupId} className="glass-surface rounded-2xl p-3">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="flex min-w-0 items-center gap-2.5 cursor-pointer active:opacity-70"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/crypto/${encodeURIComponent(g.pair)}`)}
                >
                  <CryptoLogo baseAsset={baseAsset} size={32} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[13px] font-bold text-foreground">{pair?.label || g.pair}</p>
                      <span className="rounded-md bg-gain/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-gain">Buy</span>
                      <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary">BRACKET</span>
                    </div>
                    <p className="truncate text-[10px] font-medium text-muted-foreground/50">
                      {parentPending ? 'Waiting to fill entry' : 'Position open · SL/TP armed'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancelGroup}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-loss/10 text-loss/80 active:scale-95"
                  aria-label="Cancel bracket"
                >
                  <XCircle className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/15 pt-3">
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Entry</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{g.parent?.limitPriceUsd ? formatPrice(g.parent.limitPriceUsd, 'USD') : '—'}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-loss/70">
                    <ShieldAlert className="h-2.5 w-2.5" /> SL
                  </p>
                  <p className="font-mono text-[11px] font-bold text-loss/85">{g.sl?.limitPriceUsd || g.parent?.stopLossPriceUsd
                    ? formatPrice((g.sl?.limitPriceUsd ?? g.parent?.stopLossPriceUsd) as number, 'USD')
                    : '—'}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-gain/70">
                    <Target className="h-2.5 w-2.5" /> TP
                  </p>
                  <p className="font-mono text-[11px] font-bold text-gain/85">{g.tp?.limitPriceUsd || g.parent?.targetPriceUsd
                    ? formatPrice((g.tp?.limitPriceUsd ?? g.parent?.targetPriceUsd) as number, 'USD')
                    : '—'}</p>
                </div>
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Qty</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{repr.quantity}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">
                    {parentPending ? 'Cash on Hold' : 'Status'}
                  </p>
                  <p className="font-mono text-[11px] font-bold text-warning/80">
                    {parentPending
                      ? (g.parent?.limitPriceUsd ? formatPrice(g.parent.limitPriceUsd * repr.quantity, 'USD') : '—')
                      : 'OCO: first leg to fill cancels the other'}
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
