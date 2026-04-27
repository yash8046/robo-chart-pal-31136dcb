import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { ArrowUpRight, ArrowDownRight, FlaskConical } from 'lucide-react';
import { formatINR } from '@/lib/exchangeRate';
import CryptoLogo from '@/components/CryptoLogo';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import CryptoTradeBottomSheet from '@/components/CryptoTradeBottomSheet';

function formatCompact(val: number) {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
  return formatINR(val);
}

export default function CryptoPositions() {
  const { positions } = useCryptoStore();
  const [tradeSheet, setTradeSheet] = useState<{ open: boolean; side: 'buy' | 'sell'; pair: string; priceUsd: number; cryptoName: string; baseAsset: string }>({ open: false, side: 'buy', pair: '', priceUsd: 0, cryptoName: '', baseAsset: '' });
  const navigate = useNavigate();

  return (
    <div className="space-y-3">
      {/* Positions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <FlaskConical className="w-3 h-3 text-warning/60" />
            <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Positions</span>
          </div>
          <span className="text-[10px] text-muted-foreground/40 font-mono">{positions.length} open</span>
        </div>

        {positions.length === 0 ? (
          <div className="rounded-2xl bg-card/30 p-6 text-center">
            <p className="text-[12px] text-muted-foreground/40">No simulated positions</p>
          </div>
        ) : (
          <div className="space-y-2">
            {positions.map((pos) => {
              const pnl = (pos.currentPrice - pos.entryPrice) * pos.quantity;
              const pnlPct = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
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
                      <button onClick={(event) => { event.stopPropagation(); closePosition(pos.id); }}
                        className="px-2.5 py-1.5 rounded-lg bg-loss/10 hover:bg-loss/20 active:scale-90 transition-all duration-150 text-[10px] font-bold text-loss/80">
                        Sell
                      </button>
                    </div>
                  </div>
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

    </div>
  );
}