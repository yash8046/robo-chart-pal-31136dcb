import { useTradingStore } from '@/stores/tradingStore';
import { X, FlaskConical, ArrowUpRight, ArrowDownRight } from 'lucide-react';

function formatINR(val: number) {
  return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatCompact(val: number) {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
  return formatINR(val);
}

export default function Positions() {
  const { positions, closePosition } = useTradingStore();

  return (
    <div className="space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <FlaskConical className="w-3 h-3 text-warning/60" />
          <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Positions</span>
        </div>
        <span className="text-[10px] text-muted-foreground/40 font-mono">{positions.length} active</span>
      </div>

      {positions.length === 0 ? (
        <div className="glass-surface rounded-2xl p-6 text-center">
          <p className="text-[12px] text-muted-foreground/40">No simulated positions</p>
        </div>
      ) : (
        <div className="space-y-2">
          {positions.map(pos => {
            const multiplier = pos.instrumentType === 'option' ? (pos.lotSize || pos.option?.lotSize || 1) : 1;
            const pnl = (pos.currentPrice - pos.entryPrice) * multiplier * pos.quantity;
            const pnlPct = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
            const isOption = pos.instrumentType === 'option';
            return (
              <div key={pos.id} className="glass-surface rounded-2xl p-4 card-interactive active:bg-card/50">
                {/* Top: Symbol + P&L */}
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-mono text-[14px] font-bold text-foreground/90">{pos.symbol}</p>
                    <p className="text-[10px] text-muted-foreground/35 mt-0.5 font-mono">
                      {isOption ? `${pos.quantity} lots · Lot ${multiplier}` : `${pos.quantity} shares`}
                    </p>
                    {isOption && pos.option && (
                      <p className="text-[9px] text-primary/55 mt-0.5 font-mono">{pos.option.expiry} · {pos.option.type}</p>
                    )}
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
                    <button onClick={() => closePosition(pos.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-loss/10 hover:bg-loss/20 active:scale-90 transition-all duration-150 text-[10px] font-bold text-loss/80">
                      Sell
                    </button>
                  </div>
                </div>
                {/* Bottom: Entry / Current */}
                <div className="flex items-center gap-4 mt-2.5 pt-2.5 border-t border-border/15">
                  <div>
                    <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">Entry</p>
                    <p className="font-mono text-[11px] text-muted-foreground/60 font-medium">{formatINR(pos.entryPrice)}</p>
                  </div>
                  <div>
                    <p className="text-[9px] text-muted-foreground/35 uppercase tracking-wider">Current</p>
                    <p className="font-mono text-[11px] text-foreground/70 font-medium">{formatINR(pos.currentPrice)}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}