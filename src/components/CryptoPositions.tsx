import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { ArrowUpRight, ArrowDownRight, FlaskConical, PiggyBank, Settings2, Clock3, Hourglass, XCircle, TrendingUp, TrendingDown } from 'lucide-react';
import { formatCompactINR as formatCompact, formatINR, formatMoneyINR } from '@/lib/exchangeRate';
import CryptoLogo from '@/components/CryptoLogo';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { toast } from 'sonner';
import CryptoTradeBottomSheet from '@/components/CryptoTradeBottomSheet';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { usePositionPriceRefresh } from '@/hooks/usePositionPriceRefresh';


export default function CryptoPositions() {
  const { positions, usdToInr, limitOrders, cancelLimitOrder } = useCryptoStore();
  const { holdings: sipHoldings = [] } = useSipHoldingsLive();
  usePositionPriceRefresh({ stocks: false, crypto: true });
  const [view, setView] = useState<'simulated' | 'sip'>('simulated');
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell'; pair: string; priceUsd: number; cryptoName: string; baseAsset: string }>({ open: false, side: 'buy', pair: '', priceUsd: 0, cryptoName: '', baseAsset: '' });
  const navigate = useNavigate();

  const cryptoSipHoldings = sipHoldings.filter((h) => h.asset_type === 'crypto');
  const showingSip = view === 'sip';
  const activeCount = showingSip ? cryptoSipHoldings.length : positions.length;
  const openLimitOrders = limitOrders.filter((o) => o.status === 'pending');

  const sipTotalInvested = cryptoSipHoldings.reduce((s, h) => s + (h.total_invested || 0), 0);
  const sipTotalValue = cryptoSipHoldings.reduce((s, h) => s + (h.currentValue || 0), 0);
  const sipTotalPnl = cryptoSipHoldings.reduce((s, h) => s + (h.pnl || 0), 0);
  const sipTotalPnlPct = sipTotalInvested > 0 ? (sipTotalPnl / sipTotalInvested) * 100 : 0;



  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          {showingSip ? <PiggyBank className="w-3 h-3 text-primary/70" /> : <FlaskConical className="w-3 h-3 text-warning/60" />}
          <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">
            {showingSip ? 'SIP Holdings' : 'Positions'}
          </span>
        </div>
        <span className="text-[10px] text-muted-foreground/40 font-mono">{activeCount} {showingSip ? 'active' : 'open'}</span>
      </div>

      {/* Toggle */}
      <div className="flex items-center gap-2 rounded-2xl border border-border/20 bg-card/30 p-1">
        <button
          onClick={() => setView('simulated')}
          className={`flex-1 rounded-xl px-3 py-2 text-[11px] font-bold transition-all ${!showingSip ? 'bg-primary/15 text-primary shadow-[0_0_12px_hsl(var(--primary)/0.12)]' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Sim Holdings
        </button>
        <button
          onClick={() => setView('sip')}
          className={`flex-1 rounded-xl px-3 py-2 text-[11px] font-bold transition-all ${showingSip ? 'bg-primary/15 text-primary shadow-[0_0_12px_hsl(var(--primary)/0.12)]' : 'text-muted-foreground hover:text-foreground'}`}
        >
          SIP Holdings
        </button>
        <button
          onClick={() => navigate('/sip')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary/70 text-primary active:scale-95 transition-transform"
          aria-label="Manage SIP"
        >
          <Settings2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {showingSip ? (
        /* ── SIP Holdings ── */
        cryptoSipHoldings.length === 0 ? (
          <div className="rounded-2xl bg-card/30 p-6 text-center">
            <p className="text-[12px] text-muted-foreground/40">No crypto SIP holdings yet</p>
            <button onClick={() => navigate('/sip')} className="mt-3 rounded-xl bg-primary/15 px-4 py-2 text-[11px] font-bold text-primary active:scale-95 transition-transform">
              Manage SIP
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {/* SIP Portfolio Summary */}
            <div className="rounded-2xl bg-gradient-to-br from-primary/10 to-card/40 border border-primary/15 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-muted-foreground/60 uppercase tracking-wider font-semibold">Total SIP Value</p>
                  <p className="font-mono text-[20px] font-bold text-foreground mt-0.5">{formatCompact(sipTotalValue)}</p>
                </div>
                <div className="text-right">
                  <p className={`font-mono text-[14px] font-bold flex items-center justify-end gap-0.5 ${sipTotalPnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {sipTotalPnl >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                    {sipTotalPnl >= 0 ? '+' : ''}{formatCompact(sipTotalPnl)}
                  </p>
                  <p className={`text-[11px] font-mono ${sipTotalPnl >= 0 ? 'text-gain/70' : 'text-loss/70'}`}>
                    {sipTotalPnlPct >= 0 ? '+' : ''}{sipTotalPnlPct.toFixed(2)}%
                  </p>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-border/15 flex items-center justify-between text-[10px] font-mono text-muted-foreground/55">
                <span>Invested {formatCompact(sipTotalInvested)}</span>
                <span>{cryptoSipHoldings.length} holdings</span>
              </div>
            </div>
            {cryptoSipHoldings.map((holding) => {
              const pnlPerUnit = holding.total_qty > 0 ? holding.pnl / holding.total_qty : 0;
              const baseAsset = holding.symbol.replace('USDT', '');
              return (
                <div
                  key={holding.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/crypto/${encodeURIComponent(holding.symbol.endsWith('USDT') ? holding.symbol : holding.symbol + 'USDT')}`)}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(`/crypto/${encodeURIComponent(holding.symbol.endsWith('USDT') ? holding.symbol : holding.symbol + 'USDT')}`)}
                  className="rounded-2xl bg-card/40 p-4 active:bg-card/60 transition-colors duration-150 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CryptoLogo baseAsset={baseAsset} size={32} />
                      <div className="min-w-0">
                        <p className="font-mono text-[14px] font-bold text-foreground/90 truncate">{baseAsset}</p>
                        <p className="text-[10px] text-muted-foreground/35 mt-0.5 font-mono">
                          {holding.total_qty.toLocaleString('en-IN', { maximumFractionDigits: 6 })} units
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-[16px] font-bold text-foreground">{formatCompact(holding.currentValue)}</p>
                      <p className="text-[10px] font-mono text-muted-foreground/55">current value</p>
                      <p className="text-[10px] font-mono text-muted-foreground/40 mt-0.5">Invested {formatCompact(holding.total_invested)}</p>
                    </div>

                  </div>
                  <div className="grid grid-cols-2 gap-3 mt-2.5 pt-2.5 border-t border-border/15">
                    <div>
                      <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">Avg Price</p>
                      <p className="font-mono text-[11px] text-foreground/70 font-medium">{formatINR(holding.avg_price)}</p>
                    </div>
                    <div>
                      <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">P&L</p>
                      <p className={`font-mono text-[11px] font-medium flex items-center gap-0.5 ${holding.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                        {holding.pnl >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                        {holding.pnl >= 0 ? '+' : ''}{formatCompact(holding.pnl)}
                        <span className="text-muted-foreground/40 ml-1">·</span>
                        <span>{pnlPerUnit >= 0 ? '+' : ''}{formatINR(pnlPerUnit)}/u</span>
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault(); e.stopPropagation();
                        const pair = holding.symbol.endsWith('USDT') ? holding.symbol : holding.symbol + 'USDT';
                        setTradeSheet({ open: true, side: 'buy', pair, priceUsd: usdToInr > 0 ? holding.currentPrice / usdToInr : 0, cryptoName: baseAsset, baseAsset });
                      }}
                      className="min-h-11 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform"
                    >
                      Buy more
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault(); e.stopPropagation();
                        const pair = holding.symbol.endsWith('USDT') ? holding.symbol : holding.symbol + 'USDT';
                        setTradeSheet({ open: true, side: 'sell', pair, priceUsd: usdToInr > 0 ? holding.currentPrice / usdToInr : 0, cryptoName: baseAsset, baseAsset });
                      }}
                      className="min-h-11 rounded-xl bg-loss/10 py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform"
                    >
                      Sell
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* ── Simulated Positions ── */
        <div className="space-y-2">
          {positions.length === 0 ? (
            <div className="rounded-2xl bg-card/30 p-6 text-center">
              <p className="text-[12px] text-muted-foreground/40">No simulated positions</p>
            </div>
          ) : (
            positions.map((pos) => {
              const pnl = (pos.currentPrice - pos.entryPrice) * pos.quantity;
              const pnlPct = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
              const pnlPerUnit = pos.currentPrice - pos.entryPrice;
              const pair = CRYPTO_PAIRS.find((p) => p.symbol === pos.pair);
              return (
                <div
                  key={pos.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/crypto/${encodeURIComponent(pos.pair)}`)}
                  onKeyDown={(event) => event.key === 'Enter' && navigate(`/crypto/${encodeURIComponent(pos.pair)}`)}
                  className="rounded-2xl bg-card/40 p-4 active:bg-card/60 transition-colors duration-150 cursor-pointer"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CryptoLogo baseAsset={pos.pair.replace('USDT', '')} size={32} />
                      <div className="min-w-0">
                        <p className="font-mono text-[14px] font-bold text-foreground/90 truncate">{pair?.label || pos.pair}</p>
                        <p className="text-[10px] text-muted-foreground/35 mt-0.5 font-mono">{pos.quantity} units</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <p className={`font-mono text-[16px] font-bold flex items-center justify-end gap-0.5 ${pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                          {pnl >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                          {formatCompact(Math.abs(pnl))}
                        </p>
                        <p className={`text-[10px] font-mono ${pnlPct >= 0 ? 'text-gain/60' : 'text-loss/60'}`}>
                          {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 mt-2.5 pt-2.5 border-t border-border/15">
                    <div>
                      <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">Qty</p>
                      <p className="font-mono text-[11px] text-foreground/70 font-medium">{pos.quantity}</p>
                    </div>
                    <div>
                      <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">Entry</p>
                      <p className="font-mono text-[11px] text-muted-foreground/60 font-medium">{formatINR(pos.entryPrice)}</p>
                    </div>
                    <div>
                      <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">P&L / Unit</p>
                      <p className={`font-mono text-[11px] font-medium ${pnlPerUnit >= 0 ? 'text-gain' : 'text-loss'}`}>{pnlPerUnit >= 0 ? '+' : ''}{formatINR(pnlPerUnit)}</p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setTradeSheet({ open: true, side: 'buy', pair: pos.pair, priceUsd: usdToInr > 0 ? pos.currentPrice / usdToInr : 0, cryptoName: pair?.label || pos.pair, baseAsset: pos.pair.replace('USDT', '') }); }} className="min-h-11 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform">Buy more</button>
                    <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setTradeSheet({ open: true, side: 'sell', pair: pos.pair, priceUsd: usdToInr > 0 ? pos.currentPrice / usdToInr : 0, cryptoName: pair?.label || pos.pair, baseAsset: pos.pair.replace('USDT', '') }); }} className="min-h-11 rounded-xl bg-loss/10 py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform">Sell</button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
      {!showingSip && openLimitOrders.length > 0 && (
        <div className="space-y-2 pt-3">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <Clock3 className="h-3 w-3 text-warning/70" />
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">Open Limit Orders</h2>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground/40">{openLimitOrders.length} active</span>
          </div>
          <div className="space-y-2">
            {openLimitOrders.map((o) => {
              const pair = CRYPTO_PAIRS.find((p) => p.symbol === o.pair);
              const baseAsset = (pair?.baseAsset) || o.pair.replace('USDT', '');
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
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground/35">{isBuy ? 'Cash on Hold' : 'Units on Hold'}</p>
                      <p className="font-mono text-[11px] font-bold text-warning/80">
                        {isBuy ? formatINR(o.lockedAmountInr || (o.limitPriceInr * o.quantity)) : `${o.quantity} ${baseAsset}`}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}


      <CryptoTradeBottomSheet
        open={tradeSheet.open}
        onClose={() => setTradeSheet((prev) => ({ ...prev, open: false }))}
        side={tradeSheet.side}
        pair={tradeSheet.pair}
        priceUsd={tradeSheet.priceUsd}
        cryptoName={tradeSheet.cryptoName}
        baseAsset={tradeSheet.baseAsset}
      />
    </div>
  );
}
