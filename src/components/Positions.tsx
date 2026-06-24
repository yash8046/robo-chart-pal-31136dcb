import { formatINR, formatMoneyINR, formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useTradingStore } from '@/stores/tradingStore';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { usePositionPriceRefresh } from '@/hooks/usePositionPriceRefresh';
import { ArrowUpRight, ArrowDownRight, FlaskConical, PiggyBank, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockLogo from '@/components/StockLogo';
import TradeBottomSheet from '@/components/TradeBottomSheet';
import OpenOrders from '@/components/OpenOrders';
import { displayStockSymbol } from '@/lib/displaySymbols';


export default function Positions() {
  const { positions, limitOrders } = useTradingStore();
  const { holdings: sipHoldings = [] } = useSipHoldingsLive();
  usePositionPriceRefresh({ stocks: true, crypto: false });
  const [view, setView] = useState<'simulated' | 'sip'>('simulated');
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell'; symbol: string; price: number }>({ open: false, side: 'buy', symbol: '', price: 0 });
  const navigate = useNavigate();
  const stockSipHoldings = sipHoldings.filter((h) => h.asset_type === 'stock');
  const showingSip = view === 'sip';

  // Subtract shares locked by open SELL limit orders so the same shares never
  // appear in both Open Orders and active Holdings.
  const availablePositions = useMemo(() => {
    const reserved: Record<string, number> = {};
    for (const o of limitOrders) {
      if (o.side !== 'sell') continue;
      if (o.status !== 'pending' && o.status !== 'open') continue;
      reserved[o.symbol] = (reserved[o.symbol] || 0) + (o.quantity || 0);
    }
    return positions
      .map((p) => ({ ...p, displayQuantity: Math.max(0, p.quantity - (reserved[p.symbol] || 0)), reservedQuantity: reserved[p.symbol] || 0 }))
      .filter((p) => p.displayQuantity > 0);
  }, [positions, limitOrders]);
  const hasOpenOrders = limitOrders.some((o) => o.status === 'pending' || o.status === 'open');
  const activeCount = showingSip ? stockSipHoldings.length : availablePositions.length;

  return (
    <div className="space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          {showingSip ? <PiggyBank className="w-3 h-3 text-primary/70" /> : <FlaskConical className="w-3 h-3 text-warning/60" />}
          <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">
            {showingSip ? 'SIP Holdings' : 'Positions'}
          </span>
        </div>
        <span className="text-[10px] text-muted-foreground/40 font-mono">{activeCount} active</span>
      </div>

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
        stockSipHoldings.length === 0 ? (
          <div className="glass-surface rounded-2xl p-6 text-center">
            <p className="text-[12px] text-muted-foreground/40">No SIP holdings yet</p>
            <button onClick={() => navigate('/sip')} className="mt-3 rounded-xl bg-primary/15 px-4 py-2 text-[11px] font-bold text-primary active:scale-95 transition-transform">
              Manage SIP
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {(() => {
              const sipTotalInvested = stockSipHoldings.reduce((s, h) => s + (h.total_invested || 0), 0);
              const sipTotalValue = stockSipHoldings.reduce((s, h) => s + (h.currentValue || 0), 0);
              const sipTotalPnl = stockSipHoldings.reduce((s, h) => s + (h.pnl || 0), 0);
              const sipTotalPnlPct = sipTotalInvested > 0 ? (sipTotalPnl / sipTotalInvested) * 100 : 0;
              return (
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
                    <span>{stockSipHoldings.length} holdings</span>
                  </div>
                </div>
              );
            })()}
            {stockSipHoldings.map((holding) => (
              (() => {
                const pnlPerUnit = holding.total_qty > 0 ? holding.pnl / holding.total_qty : 0;
                return (
              <div
                key={holding.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/stock/${encodeURIComponent(holding.symbol)}`)}
                onKeyDown={(event) => event.key === 'Enter' && navigate(`/stock/${encodeURIComponent(holding.symbol)}`)}
                className="glass-surface rounded-2xl p-4 card-interactive active:bg-card/50 cursor-pointer touch-manipulation select-none"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <StockLogo symbol={holding.symbol} name={holding.symbol} size="sm" />
                    <div className="min-w-0">
                      <p className="font-mono text-[14px] font-bold text-foreground/90 truncate">{displayStockSymbol(holding.symbol)}</p>
                      <p className="text-[10px] text-muted-foreground/35 mt-0.5 font-mono">
                        {holding.total_qty.toLocaleString('en-IN', { maximumFractionDigits: 4 })} units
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
                    <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">P&L / Unit</p>
                    <p className={`font-mono text-[11px] font-medium ${holding.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                      {holding.pnl >= 0 ? '+' : ''}{formatCompact(holding.pnl)} · {pnlPerUnit >= 0 ? '+' : ''}{formatINR(pnlPerUnit)} each
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setTradeSheet({ open: true, side: 'buy', symbol: holding.symbol, price: holding.currentPrice }); }} className="min-h-11 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform">Buy more</button>
                  <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setTradeSheet({ open: true, side: 'sell', symbol: holding.symbol, price: holding.currentPrice }); }} className="min-h-11 rounded-xl bg-loss/10 py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform">Sell</button>
                </div>
              </div>
                );
              })()
            ))}
          </div>
        )
      ) : availablePositions.length === 0 && !hasOpenOrders ? (
        <div className="glass-surface rounded-2xl p-6 text-center">
          <p className="text-[12px] text-muted-foreground/40">No simulated positions</p>
        </div>
      ) : (
        <div className="space-y-2">
          {hasOpenOrders && <OpenOrders />}
          {availablePositions.map(pos => {
            const displayQty = pos.displayQuantity;
            const reserved = pos.reservedQuantity;
            const pnl = (pos.currentPrice - pos.entryPrice) * displayQty;
            const pnlPct = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
              const pnlPerUnit = pos.currentPrice - pos.entryPrice;
            return (
              <div
                key={pos.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/stock/${encodeURIComponent(pos.symbol)}`)}
                onKeyDown={(event) => event.key === 'Enter' && navigate(`/stock/${encodeURIComponent(pos.symbol)}`)}
                className="glass-surface rounded-2xl p-4 card-interactive active:bg-card/50 cursor-pointer touch-manipulation select-none"
              >
                {/* Top: Symbol + P&L */}
                <div className="flex items-start justify-between">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <StockLogo symbol={pos.symbol} name={pos.symbol} size="sm" />
                    <div className="min-w-0">
                      <p className="font-mono text-[14px] font-bold text-foreground/90 truncate">{displayStockSymbol(pos.symbol)}</p>
                      <p className="text-[10px] text-muted-foreground/35 mt-0.5 font-mono">
                        {displayQty} shares
                      </p>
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
                {/* Bottom: Entry / Current */}
                <div className="grid grid-cols-3 gap-3 mt-2.5 pt-2.5 border-t border-border/15">
                  <div>
                    <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">Qty</p>
                    <p className="font-mono text-[11px] text-foreground/70 font-medium">{displayQty}</p>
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
                  <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setTradeSheet({ open: true, side: 'buy', symbol: pos.symbol, price: pos.currentPrice }); }} className="min-h-11 rounded-xl bg-gain/50 backdrop-blur-md border border-gain/70 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform">Buy more</button>
                  <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setTradeSheet({ open: true, side: 'sell', symbol: pos.symbol, price: pos.currentPrice }); }} className="min-h-11 rounded-xl bg-loss/50 backdrop-blur-md border border-loss/70 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform">Sell</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <TradeBottomSheet
        open={tradeSheet.open}
        onClose={() => setTradeSheet((prev) => ({ ...prev, open: false }))}
        side={tradeSheet.side}
        symbol={tradeSheet.symbol}
        price={tradeSheet.price}
        stockName={displayStockSymbol(tradeSheet.symbol)}
      />
    </div>
  );
}