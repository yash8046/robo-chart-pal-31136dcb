import { formatINR, formatMoneyINR, formatCompactINR as formatCompact, formatPrice } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock3, XCircle, Zap, Shield, Hourglass, AlertTriangle, CalendarClock, Target, Pencil, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import StockLogo from '@/components/StockLogo';
import { useTradingStore } from '@/stores/tradingStore';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { isStockMarketOpen } from '@/lib/tradePriceSafety';
import { useAuth } from '@/contexts/AuthContext';



// Reasons surfaced AFTER the order leaves the open queue (rendered as a small
// note under the row before it disappears on the next loadFromDB tick).
const REASON_LABEL: Record<string, string> = {
  expired_eod: 'Expired at market close',
  ioc_market_closed: 'IOC cancelled — market closed',
  ioc_not_triggered: 'IOC cancelled — limit not reached',
  timeout_no_fill: 'Cancelled — not executed due to gap',
  timeout_market_fill: 'Filled at market price after timeout',
  market_fallback: 'Filled via market fallback',
  limit_triggered: 'Limit price reached',
  insufficient_holdings_at_execution: 'Cancelled — insufficient holdings',
};

function formatRemaining(ms: number): string {
  if (ms <= 0) return 'now';
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/**
 * Distinct lifecycle states a still-open limit order can be in. Unified across
 * BUY and SELL so the user sees consistent language regardless of side.
 *
 * Precedence (highest first):
 *   expired       → expiresAt has passed, watcher hasn't reaped it yet
 *   auto_cancel   → timeoutAt has passed, no market fallback configured
 *   queued        → no timeoutAt and no expiresAt (placed during holiday/weekend)
 *   fallback_soon → timeout countdown active and market fallback enabled
 *   pending       → normal "waiting for limit price" state with optional countdowns
 */
type OrderUiState =
  | { kind: 'expired' }
  | { kind: 'auto_cancel' }
  | { kind: 'queued' }
  | { kind: 'fallback_soon'; msLeft: number; expiryMs: number | null }
  | { kind: 'pending'; timeoutMs: number | null; expiryMs: number | null };

function classifyOrder(
  order: { timeoutAt?: number | null; expiresAt?: number | null; allowMarketFallback?: boolean },
  now: number,
  marketOpen: boolean,
): OrderUiState {
  const timeoutMs = order.timeoutAt ? order.timeoutAt - now : null;
  const expiryMs = order.expiresAt ? order.expiresAt - now : null;

  if (expiryMs !== null && expiryMs <= 0) return { kind: 'expired' };
  if (timeoutMs !== null && timeoutMs <= 0 && !order.allowMarketFallback) {
    return { kind: 'auto_cancel' };
  }
  // No deadlines → queued during a holiday/weekend. If market is open right
  // now, treat as a normal waiting order so the user sees "waiting to hit target".
  if (order.timeoutAt == null && order.expiresAt == null) {
    if (marketOpen) return { kind: 'pending', timeoutMs: null, expiryMs: null };
    return { kind: 'queued' };
  }
  if (timeoutMs !== null && timeoutMs > 0 && order.allowMarketFallback) {
    return { kind: 'fallback_soon', msLeft: timeoutMs, expiryMs };
  }
  return { kind: 'pending', timeoutMs, expiryMs };
}



interface BadgeSpec {
  label: string;
  tone: 'queued' | 'pending' | 'warning' | 'danger';
  Icon: typeof Hourglass;
}

function badgeFor(state: OrderUiState): BadgeSpec {
  switch (state.kind) {
    case 'expired':
      return { label: 'Expired', tone: 'danger', Icon: AlertTriangle };
    case 'auto_cancel':
      return { label: 'Auto-cancel pending', tone: 'warning', Icon: AlertTriangle };
    case 'queued':
      return { label: 'Queued for next trading day', tone: 'queued', Icon: CalendarClock };
    case 'fallback_soon':
      return { label: 'Fallback armed', tone: 'warning', Icon: Zap };
    case 'pending':
      return { label: 'Waiting to hit target', tone: 'pending', Icon: Hourglass };

  }
}

const INDIAN_YAHOO_SUFFIXES = ['.NS', '.BO'];
const INDIAN_INDEX_SYMBOLS = ['^NSEI', '^BSESN', '^NSEBANK'];
const isUsStockOrder = (order: { yahooSymbol?: string }) => {
  const yahoo = order.yahooSymbol || '';
  if (!yahoo) return false;
  return !INDIAN_YAHOO_SUFFIXES.some((suffix) => yahoo.endsWith(suffix)) && !INDIAN_INDEX_SYMBOLS.includes(yahoo);
};
const formatOrderMoney = (amountInr: number, order: { yahooSymbol?: string }) =>
  isUsStockOrder(order) ? formatPrice(amountInr, 'INR') : formatINR(amountInr);

const TONE_CLASSES: Record<BadgeSpec['tone'], string> = {
  queued: 'bg-primary/10 text-primary/90',
  pending: 'bg-muted/30 text-muted-foreground/80',
  warning: 'bg-warning/15 text-warning/90',
  danger: 'bg-loss/15 text-loss/90',
};

export default function OpenOrders() {
  const navigate = useNavigate();
  const { limitOrders, cancelLimitOrder, modifySlTp } = useTradingStore();
  const { isGuest } = useAuth();
  const goToStock = (symbol: string) => {
    if (!symbol) return;
    navigate(`/stock/${encodeURIComponent(symbol)}`);
  };
  const openOrders = limitOrders.filter((order) =>
    (order.status === 'pending' || order.status === 'open') &&
    order.orderCategory !== 'stop_loss' && order.orderCategory !== 'target'
  );

  // Bracket groups: find active SL/TP pairs
  const bracketGroups = (() => {
    const groups = new Map<string, { sl?: typeof limitOrders[0]; tp?: typeof limitOrders[0]; parent?: typeof limitOrders[0] }>();
    limitOrders.forEach((o) => {
      if (!o.bracketGroupId) return;
      if (!groups.has(o.bracketGroupId)) groups.set(o.bracketGroupId, {});
      const g = groups.get(o.bracketGroupId)!;
      if (o.orderCategory === 'stop_loss' && (o.status === 'open' || o.status === 'pending')) g.sl = o;
      else if (o.orderCategory === 'target' && (o.status === 'open' || o.status === 'pending')) g.tp = o;
      else if (o.orderCategory === 'bracket') g.parent = o;
    });
    return Array.from(groups.entries()).filter(([, g]) => g.sl || g.tp);
  })();

  // Re-render every second so the countdowns tick down live.
  // Hook must run unconditionally before any early-return for valid Rules-of-Hooks behavior.
  const [now, setNow] = useState(() => Date.now());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('');
  useEffect(() => {
    if (openOrders.length === 0 && bracketGroups.length === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [openOrders.length, bracketGroups.length]);

  if (isGuest || (openOrders.length === 0 && bracketGroups.length === 0)) return null;

  const handleCancel = async (orderId: string) => {
    const order = openOrders.find((o) => o.id === orderId);
    try {
      await cancelLimitOrder(orderId);
      const msg = order?.side === 'sell'
        ? 'Limit order cancelled. Shares released back to your holdings.'
        : 'Limit order cancelled. Funds released back to your balance.';
      toast.success(msg);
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
        <span className="font-mono text-[10px] text-muted-foreground/40">{openOrders.length + bracketGroups.length} active</span>
      </div>

      <div className="space-y-2">
        {openOrders.map((order) => {
          const marketOpen = isStockMarketOpen(order.yahooSymbol || order.symbol);
          const state = classifyOrder(order, now, marketOpen);

          const badge = badgeFor(state);
          const BadgeIcon = badge.Icon;

          // Helper text below the metric grid — always uses the SAME phrasing
          // for buys and sells so the user sees consistent language.
          const renderStatusDetail = () => {
            switch (state.kind) {
              case 'expired':
                return (
                  <span className="flex items-center gap-1">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    Expired — will be cleared from queue shortly
                  </span>
                );
              case 'auto_cancel':
                return (
                  <span className="flex items-center gap-1">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    Limit not reached — auto-cancelling momentarily
                  </span>
                );
              case 'queued':
                return (
                  <span className="flex items-center gap-1">
                    <CalendarClock className="h-2.5 w-2.5" />
                    Will execute on next trading day
                  </span>
                );
              case 'fallback_soon':
                return (
                  <>
                    <span className="flex items-center gap-1">
                      <Zap className="h-2.5 w-2.5" />
                      Market fallback in {formatRemaining(state.msLeft)}
                    </span>
                    {state.expiryMs !== null && state.expiryMs > 0 && (
                      <span className="font-mono">Expires {formatRemaining(state.expiryMs)}</span>
                    )}
                  </>
                );
              case 'pending':
                if ((state.timeoutMs ?? 0) <= 0 && (state.expiryMs ?? 0) <= 0) return null;
                return (
                  <>
                    {state.timeoutMs !== null && state.timeoutMs > 0 && (
                      <span className="flex items-center gap-1">
                        <Shield className="h-2.5 w-2.5" />
                        Auto-cancel in {formatRemaining(state.timeoutMs)} if not filled
                      </span>
                    )}
                    {state.expiryMs !== null && state.expiryMs > 0 && (
                      <span className="font-mono">Expires {formatRemaining(state.expiryMs)}</span>
                    )}
                  </>
                );
            }
          };

          return (
            <div key={order.id} className="glass-surface rounded-2xl p-3">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="flex min-w-0 items-center gap-2.5 cursor-pointer active:opacity-70"
                  role="button"
                  tabIndex={0}
                  onClick={() => goToStock(order.symbol)}
                  onKeyDown={(e) => { if (e.key === 'Enter') goToStock(order.symbol); }}
                >

                  <StockLogo symbol={order.symbol} name={order.stockName} size="sm" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[13px] font-bold text-foreground">{displayStockSymbol(order.symbol)}</p>
                      <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${order.side === 'sell' ? 'bg-loss/10 text-loss' : 'bg-profit/10 text-profit'}`}>
                        {order.side === 'sell' ? 'Sell' : 'Buy'}
                      </span>
                      <span className="rounded-md bg-muted/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground/80">
                        {order.timeInForce}
                      </span>
                      {order.allowMarketFallback && (
                        <span className="flex items-center gap-0.5 rounded-md bg-warning/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-warning/90">
                          <Zap className="h-2.5 w-2.5" /> Fallback
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[10px] font-medium text-muted-foreground/50">{order.stockName}</p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span
                    className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${TONE_CLASSES[badge.tone]}`}
                    aria-label={`Order status: ${badge.label}`}
                  >
                    <BadgeIcon className="h-2.5 w-2.5" />
                    {badge.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCancel(order.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-loss/10 text-loss/80 active:scale-95"
                    aria-label="Cancel limit order"
                  >
                    <XCircle className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/15 pt-3">
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{order.side === 'sell' ? 'Target' : 'Limit'}</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{formatOrderMoney(order.limitPrice, order)}</p>
                </div>
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Qty</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{order.quantity}</p>
                </div>
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{order.side === 'sell' ? 'Shares on Hold' : 'Cash on Hold'}</p>
                  <p className="font-mono text-[11px] font-bold text-warning/80">
                    {order.side === 'sell' ? `${order.quantity} shares` : formatOrderMoney(order.lockedAmount, order)}
                  </p>

                </div>
              </div>

              {(() => {
                const detail = renderStatusDetail();
                if (!detail) return null;
                return (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/10 pt-2 text-[9.5px] text-muted-foreground/55">
                    {detail}
                  </div>
                );
              })()}

              {order.lastStatusReason && REASON_LABEL[order.lastStatusReason] && (
                <p className="mt-1.5 text-[9.5px] text-muted-foreground/60">
                  {REASON_LABEL[order.lastStatusReason]}
                </p>
              )}
            </div>
          );
        })}

        {/* Bracket orders (SL + TP) */}
        {bracketGroups.map(([groupId, group]) => {
          const parent = group.parent;
          const sym = parent?.symbol || group.sl?.symbol || group.tp?.symbol || '';
          const name = parent?.stockName || group.sl?.stockName || '';
          const entryPrice = parent?.executedPrice;

          const handleModify = async (orderId: string) => {
            const val = Number(editPrice);
            if (!val || val <= 0) { toast.error('Enter a valid price'); return; }
            try {
              await modifySlTp(orderId, val);
              toast.success('SL/TP updated');
              setEditingId(null);
              setEditPrice('');
            } catch (err: any) {
              toast.error(err?.message || 'Failed to modify');
            }
          };

          const handleCancelBracket = async () => {
            const ids = [group.sl?.id, group.tp?.id].filter(Boolean) as string[];
            for (const id of ids) {
              try { await cancelLimitOrder(id); } catch {}
            }
            toast.success('Bracket order cancelled');
          };

          return (
            <div key={groupId} className="glass-surface rounded-2xl p-3 border border-accent/10">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="flex min-w-0 items-center gap-2.5 cursor-pointer active:opacity-70"
                  role="button"
                  tabIndex={0}
                  onClick={() => goToStock(sym)}
                  onKeyDown={(e) => { if (e.key === 'Enter') goToStock(sym); }}
                >

                  <StockLogo symbol={sym} name={name} size="sm" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[13px] font-bold text-foreground">{displayStockSymbol(sym)}</p>
                      <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent-foreground">
                        BRACKET
                      </span>
                    </div>
                    <p className="truncate text-[10px] font-medium text-muted-foreground/50">{name}</p>
                  </div>
                </div>
                <button onClick={handleCancelBracket}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-loss/10 text-loss/80 active:scale-95"
                  aria-label="Cancel bracket order">
                  <XCircle className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/15 pt-3">
                {entryPrice != null && (
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Entry</p>
                    <p className="font-mono text-[11px] font-bold text-primary/80">{formatINR(entryPrice)}</p>
                  </div>
                )}
                <div>
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Qty</p>
                  <p className="font-mono text-[11px] font-bold text-foreground/80">{group.sl?.quantity || group.tp?.quantity}</p>
                </div>
                {parent?.lockedAmount != null && (
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">Locked</p>
                    <p className="font-mono text-[11px] font-bold text-warning/80">{formatINR(parent.lockedAmount)}</p>
                  </div>
                )}
              </div>

              {/* SL row */}
              {group.sl && (
                <div className="mt-2 flex items-center justify-between rounded-lg bg-loss/5 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <Shield className="h-3 w-3 text-loss/70" />
                    <span className="text-[10px] font-semibold text-loss/80">Stop Loss</span>
                  </div>
                  {editingId === group.sl.id ? (
                    <div className="flex items-center gap-1">
                      <input type="number" step="0.01" value={editPrice}
                        onChange={e => setEditPrice(e.target.value)}
                        className="w-20 bg-card/50 rounded px-1.5 py-0.5 font-mono text-[11px] text-foreground border-0 focus:ring-1 focus:ring-loss/30"
                        autoFocus />
                      <button onClick={() => handleModify(group.sl!.id)} className="text-gain"><Check className="h-3.5 w-3.5" /></button>
                      <button onClick={() => { setEditingId(null); setEditPrice(''); }} className="text-muted-foreground"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-loss">{formatINR(group.sl.limitPrice)}</span>
                      <button onClick={() => { setEditingId(group.sl!.id); setEditPrice(String(group.sl!.limitPrice)); }}
                        className="text-muted-foreground/50 hover:text-foreground">
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* TP row */}
              {group.tp && (
                <div className="mt-1.5 flex items-center justify-between rounded-lg bg-gain/5 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <Target className="h-3 w-3 text-gain/70" />
                    <span className="text-[10px] font-semibold text-gain/80">Target Profit</span>
                  </div>
                  {editingId === group.tp.id ? (
                    <div className="flex items-center gap-1">
                      <input type="number" step="0.01" value={editPrice}
                        onChange={e => setEditPrice(e.target.value)}
                        className="w-20 bg-card/50 rounded px-1.5 py-0.5 font-mono text-[11px] text-foreground border-0 focus:ring-1 focus:ring-gain/30"
                        autoFocus />
                      <button onClick={() => handleModify(group.tp!.id)} className="text-gain"><Check className="h-3.5 w-3.5" /></button>
                      <button onClick={() => { setEditingId(null); setEditPrice(''); }} className="text-muted-foreground"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-gain">{formatINR(group.tp.limitPrice)}</span>
                      <button onClick={() => { setEditingId(group.tp!.id); setEditPrice(String(group.tp!.limitPrice)); }}
                        className="text-muted-foreground/50 hover:text-foreground">
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Real-time P&L preview */}
              {entryPrice != null && entryPrice > 0 && (
                <div className="mt-2 border-t border-border/10 pt-2">
                  <div className="flex items-center justify-between text-[9px]">
                    <span className="text-muted-foreground/40">If SL hits</span>
                    <span className="font-mono font-bold text-loss">
                      {formatINR((group.sl?.limitPrice || 0) - entryPrice) + ' × ' + (group.sl?.quantity || 0)}
                      {' = '}
                      {formatINR(((group.sl?.limitPrice || 0) - entryPrice) * (group.sl?.quantity || 0))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[9px] mt-0.5">
                    <span className="text-muted-foreground/40">If TP hits</span>
                    <span className="font-mono font-bold text-gain">
                      +{formatINR(((group.tp?.limitPrice || 0) - entryPrice) * (group.tp?.quantity || 0))}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
