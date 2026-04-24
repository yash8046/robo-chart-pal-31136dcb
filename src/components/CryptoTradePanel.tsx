import { useEffect, useState } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useCryptoData } from '@/hooks/useCryptoData';
import { formatINR } from '@/lib/exchangeRate';
import { FlaskConical, TrendingUp, TrendingDown, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useSipTransactions } from '@/hooks/useSipData';
import { showAdAfterAction } from '@/lib/adService';

interface Props {
  forcedSide?: 'buy' | 'sell';
  hideHeader?: boolean;
}

export default function CryptoTradePanel({ forcedSide, hideHeader }: Props = {}) {
  const { selectedPair, balance, positions, executeTrade, usdToInr, trades: cryptoTrades } = useCryptoStore();
  const { trades: stockTrades } = useTradingStore();
  const { livePrice } = useCryptoData(selectedPair, '1m');
  const { awardXP, unlockAchievement } = useGamificationContext();
  const { data: sipTransactions = [] } = useSipTransactions();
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

  const handleTrade = async () => {
    if (!canTrade) {
      if (side === 'sell') {
        toast.error(heldQty === 0 ? `No ${pairInfo?.baseAsset} to close` : `Max: ${heldQty} ${pairInfo?.baseAsset}`);
      }
      return;
    }
    try {
      const executed = await executeTrade(selectedPair, side, livePrice, parseFloat(quantity));
      if (!executed) return;
      setQuantity('');
      toast.success(`${side === 'buy' ? 'Long' : 'Short'} simulated`);
    } catch (err: any) {
      toast.error(err?.message || 'Trade failed. Please try again.');
      return;
    }

    // Gamification: award XP for crypto trade
    awardXP('TRADE_EXECUTED').catch(() => {});
    const totalTradeCount = stockTrades.length + cryptoTrades.length + sipTransactions.length + 1;
    if (totalTradeCount === 1) unlockAchievement('first_trade');
    if (totalTradeCount >= 10) unlockAchievement('trades_10');
    if (totalTradeCount >= 50) unlockAchievement('trades_50');
    if (totalTradeCount >= 100) unlockAchievement('trades_100');
    unlockAchievement('crypto_trader');
    // Show interstitial ad after trade
    showAdAfterAction(1500).catch(() => {});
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

      <div className="px-4 pb-4 space-y-3">
        {/* Buy / Sell Toggle */}
        <div className="flex gap-1 bg-background/40 rounded-xl p-1">
          {!forcedSide && (
            <>
              <button
                onClick={() => setSide('buy')}
                className={`flex-1 py-2 rounded-lg text-[11px] font-bold transition-all ${
                  side === 'buy' ? 'bg-gain/15 text-gain' : 'text-muted-foreground/60'
                }`}
              >
                <TrendingUp className="w-3 h-3 inline mr-1" />
                Long
              </button>
              <button
                onClick={() => setSide('sell')}
                className={`flex-1 py-2 rounded-lg text-[11px] font-bold transition-all ${
                  side === 'sell' ? 'bg-loss/15 text-loss' : 'text-muted-foreground/60'
                }`}
              >
                <TrendingDown className="w-3 h-3 inline mr-1" />
                Short
              </button>
            </>
          )}
        </div>

        {/* Price */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground/50">Price</span>
          <span className="font-mono text-xs text-foreground/80">{formatINR(livePriceINR)}</span>
        </div>

        {/* Quantity */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] text-muted-foreground/50">Quantity</span>
            {side === 'sell' && heldQty > 0 && (
              <button onClick={setMaxSell} className="text-[9px] text-primary/70 font-semibold">
                Max: {heldQty}
              </button>
            )}
          </div>
          <input
            type="number"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="0.00"
            className="w-full bg-background/50 rounded-xl px-3 py-2.5 text-sm font-mono text-foreground placeholder:text-muted-foreground/30 border border-border/20 focus:border-primary/30 focus:outline-none"
          />
        </div>

        {/* Total */}
        <div className="flex items-center justify-between pt-1 border-t border-border/10">
          <span className="text-[10px] text-muted-foreground/50">Total</span>
          <span className="font-mono text-sm font-semibold text-foreground">{formatINR(total)}</span>
        </div>

        {/* Execute */}
        <button
          onClick={handleTrade}
          disabled={!canTrade}
          className={`w-full py-3 rounded-xl text-xs font-bold transition-all active:scale-[0.97] ${
            side === 'buy'
              ? 'bg-gain/90 text-gain-foreground disabled:bg-gain/20 disabled:text-gain/40'
              : 'bg-loss/90 text-loss-foreground disabled:bg-loss/20 disabled:text-loss/40'
          }`}
        >
          <FlaskConical className="w-3 h-3 inline mr-1.5" />
          {side === 'buy' ? 'Simulate Long' : 'Simulate Short'}
        </button>
      </div>
    </div>
  );
}