import { useEffect, useState } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useCryptoData } from '@/hooks/useCryptoData';
import { formatINR } from '@/lib/exchangeRate';
import { FlaskConical, TrendingUp, TrendingDown, Zap } from 'lucide-react';
import { toast } from 'sonner';

interface Props {
  forcedSide?: 'buy' | 'sell';
  hideHeader?: boolean;
}

export default function CryptoTradePanel({ forcedSide, hideHeader }: Props = {}) {
  const { selectedPair, balance, positions, executeTrade, usdToInr } = useCryptoStore();
  const { livePrice } = useCryptoData(selectedPair, '1m');
  const [quantity, setQuantity] = useState('');
  const [side, setSide] = useState<'buy' | 'sell'>(forcedSide || 'buy');
  useEffect(() => { if (forcedSide) setSide(forcedSide); }, [forcedSide]);

  const pairInfo = CRYPTO_PAIRS.find((p) => p.symbol === selectedPair);
  const currentPosition = positions.find((p) => p.pair === selectedPair);
  const heldQty = currentPosition?.quantity || 0;
  const livePriceINR = livePrice * usdToInr;
  const total = livePriceINR * (parseFloat(quantity) || 0);
  const canTrade = livePrice > 0 && parseFloat(quantity) > 0 &&
    (side === 'sell' ? (heldQty > 0 && parseFloat(quantity) <= heldQty) : total <= balance);

  const handleTrade = () => {
    if (!canTrade) {
      if (side === 'sell') {
        toast.error(heldQty === 0 ? `No ${pairInfo?.baseAsset} to close` : `Max: ${heldQty} ${pairInfo?.baseAsset}`);
      }
      return;
    }
    executeTrade(selectedPair, side, livePrice, parseFloat(quantity));
    setQuantity('');
  };

  const setMaxSell = () => {
    if (heldQty > 0) setQuantity(String(heldQty));
  };

  return (
    <div className="rounded-2xl bg-card/40 overflow-hidden">
      {!hideHeader && (
        <div className="px-4 py-2.5 flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-warning/70" />
          <span className="text-[12px] font-semibold text-foreground/80">Trade</span>
        </div>
      )}
      <div className="p-3 pt-0 space-y-2.5">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-warning/5">
          <FlaskConical className="w-2.5 h-2.5 text-warning/50" />
          <span className="text-[9px] text-warning/50 font-medium">Virtual Money</span>
        </div>

        {!forcedSide && (
          <div className="flex gap-1 bg-card/30 rounded-xl p-0.5">
            <button onClick={() => setSide('buy')}
              className={`flex-1 text-[10px] font-semibold py-1.5 rounded-lg transition-all tracking-wide flex items-center justify-center gap-1 ${
                side === 'buy' ? 'bg-gain/10 text-gain' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>
              <TrendingUp className="w-3 h-3" /> BUY
            </button>
            <button onClick={() => setSide('sell')}
              className={`flex-1 text-[10px] font-semibold py-1.5 rounded-lg transition-all tracking-wide flex items-center justify-center gap-1 ${
                side === 'sell' ? 'bg-loss/10 text-loss' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>
              <TrendingDown className="w-3 h-3" /> SELL
            </button>
          </div>
        )}

        <div>
          <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Market Price</label>
          <div className="font-mono text-sm font-bold text-foreground/90 mt-0.5">
            {formatINR(livePriceINR)}
          </div>
          <div className="font-mono text-[10px] text-muted-foreground/30">
            ${livePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ₹{usdToInr.toFixed(2)}/USD
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Qty ({pairInfo?.baseAsset})</label>
            {heldQty > 0 && (
              <button onClick={setMaxSell} className="text-[9px] text-primary/60 hover:text-primary font-mono transition-colors">
                Held: {heldQty} (Max)
              </button>
            )}
          </div>
          <input type="number" step="any" min="0" value={quantity}
            onChange={(e) => setQuantity(e.target.value)} placeholder="0.00"
            className="w-full mt-0.5 px-3 py-2 bg-card/30 rounded-xl text-sm font-mono text-foreground placeholder:text-muted-foreground/20 focus:outline-none focus:ring-1 focus:ring-primary/20 transition-all border-0" />
        </div>

        <div className="space-y-1 py-2">
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Total</span>
            <span className="font-mono font-bold text-foreground/80">{formatINR(total)}</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Balance</span>
            <span className="font-mono text-muted-foreground/50">{formatINR(balance)}</span>
          </div>
        </div>

        <button onClick={handleTrade} disabled={!canTrade}
          className={`w-full py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            side === 'buy'
              ? 'bg-gain hover:brightness-110 text-primary-foreground disabled:opacity-20 disabled:cursor-not-allowed'
              : 'bg-loss hover:brightness-110 text-destructive-foreground disabled:opacity-20 disabled:cursor-not-allowed'
          }`}>
          {side === 'buy' ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
          {side === 'buy' ? 'BUY' : 'SELL'} {pairInfo?.baseAsset}
        </button>
      </div>
    </div>
  );
}