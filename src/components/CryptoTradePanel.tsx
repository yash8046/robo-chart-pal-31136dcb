import { useEffect, useState } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useCryptoData } from '@/hooks/useCryptoData';
import { formatINR } from '@/lib/exchangeRate';
import { FlaskConical, TrendingUp, TrendingDown, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useSipTransactions } from '@/hooks/useSipData';
import { showRewardedInterstitialAfterExecution } from '@/lib/adService';
import { haptics } from '@/lib/haptics';

interface Props {
  forcedSide?: 'buy' | 'sell';
  hideHeader?: boolean;
}

export default function CryptoTradePanel({ forcedSide, hideHeader }: Props = {}) {
  const { selectedPair, positions, executeTrade, usdToInr, trades: cryptoTrades } = useCryptoStore();
  const { balance, trades: stockTrades } = useTradingStore();
  const { livePrice } = useCryptoData(selectedPair, '1m');
  const { awardXP, unlockAchievement } = useGamificationContext();
  const { data: sipTransactions = [] } = useSipTransactions();
  const [quantity, setQuantity] = useState('');
  const [side, setSide] = useState<'buy' | 'sell'>(forcedSide || 'buy');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitPrice, setLimitPrice] = useState('');
  useEffect(() => { if (forcedSide) setSide(forcedSide); }, [forcedSide]);

  const pairInfo = CRYPTO_PAIRS.find((p) => p.symbol === selectedPair);
  const currentPosition = positions.find((p) => p.pair === selectedPair);
  const heldQty = currentPosition?.quantity || 0;
  const livePriceINR = livePrice * usdToInr;
  const limitPriceValue = Number(limitPrice);
  const orderPriceINR = orderType === 'limit' ? limitPriceValue : livePriceINR;
  const total = orderPriceINR * (parseFloat(quantity) || 0);
  const pairLabel = pairInfo?.label || selectedPair;
  const canTradeSide = (tradeSide: 'buy' | 'sell') => livePrice > 0 && parseFloat(quantity) > 0 &&
    (tradeSide === 'sell'
      ? orderType === 'market' && heldQty > 0 && parseFloat(quantity) <= heldQty
      : orderPriceINR > 0 && total <= balance);
  const canTrade = canTradeSide(side);

  const handleTrade = async (tradeSide = side) => {
    if (!canTradeSide(tradeSide)) {
      if (orderType === 'limit' && tradeSide === 'sell') {
        toast.error('Limit orders currently support LONG only');
        return;
      }
      if (orderType === 'limit' && tradeSide === 'buy') {
        toast.error(total > balance ? 'Insufficient available balance' : 'Enter a valid limit price');
        return;
      }
      if (tradeSide === 'sell') {
        toast.error(heldQty === 0 ? `No ${pairInfo?.baseAsset} to close` : `Max: ${heldQty} ${pairInfo?.baseAsset}`);
      }
      return;
    }
    try {
      if (orderType === 'limit' && tradeSide === 'buy') {
        if (livePriceINR > limitPriceValue) {
          toast.error('Limit price not reached yet');
          return;
        }
      }
      
      const executed = await executeTrade(selectedPair, tradeSide, livePrice, parseFloat(quantity));
      if (!executed) return;
      setQuantity('');
      setLimitPrice('');
      haptics.heavy();
      toast.success(`${tradeSide === 'buy' ? 'Buy' : 'Sell'} order executed`);
      showRewardedInterstitialAfterExecution(2500).catch(() => {});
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
  };

  const setMaxSell = () => {
    if (heldQty > 0) setQuantity(String(heldQty));
  };

  return (
    <div className="flex flex-col rounded-2xl bg-card/40 overflow-hidden">
      {!hideHeader && (
        <div className="px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-warning/70" />
            <span className="text-[12px] font-semibold text-foreground/80">Simulate</span>
          </div>
        </div>
      )}

      <div className="p-3 pt-0 space-y-2.5">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-warning/5">
          <FlaskConical className="w-2.5 h-2.5 text-warning/50" />
          <span className="text-[9px] text-warning/50 font-medium">Virtual Money</span>
        </div>

        <div className="flex gap-1 bg-card/30 rounded-xl p-0.5">
          {(['market', 'limit'] as const).map(type => (
            <button key={type} onClick={() => setOrderType(type)}
              className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all capitalize tracking-wide ${
                orderType === type ? 'bg-primary/10 text-primary' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>
              {type}
            </button>
          ))}
        </div>

        <div>
          <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Symbol</label>
          <div className="bg-card/30 rounded-xl px-3 py-2 font-mono text-sm font-bold text-foreground/90 mt-0.5">
            {pairLabel}
          </div>
        </div>

        <div>
          <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Price</label>
          <div className="bg-card/30 rounded-xl px-3 py-2 font-mono text-sm font-bold text-foreground/90 mt-0.5">
            {livePriceINR > 0 ? formatINR(livePriceINR) : '…'}
          </div>
          {livePrice > 0 && (
            <div className="font-mono text-[10px] text-muted-foreground/30 mt-0.5">
              ${livePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ₹{usdToInr.toFixed(2)}/USD
            </div>
          )}
        </div>

        {orderType === 'limit' && (
          <div>
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Limit Price</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={limitPrice}
              onChange={(e) => setLimitPrice(e.target.value)}
              placeholder="Buy only at or below"
              className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all"
            />
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Quantity</label>
            {heldQty > 0 && (
              <button onClick={setMaxSell} className="text-[9px] text-primary/60 hover:text-primary font-mono transition-colors">
                Held: {heldQty} (Max)
              </button>
            )}
          </div>
          <input
            type="number"
            min="0"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="0.00"
            className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all"
          />
        </div>

        <div className="space-y-1 py-2">
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">{orderType === 'limit' ? 'Locked Amount' : 'Order Value'}</span>
            <span className="font-mono font-bold text-foreground/80">{formatINR(total)}</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Cash Available</span>
            <span className="font-mono text-muted-foreground/50">{formatINR(balance)}</span>
          </div>
        </div>

        {forcedSide ? (
          <button
            onClick={() => handleTrade()}
            disabled={!canTrade}
            className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-20 disabled:cursor-not-allowed ${
              side === 'buy' ? 'bg-gain text-primary-foreground hover:brightness-110' : 'bg-loss text-destructive-foreground hover:brightness-110'
            }`}
          >
            {side === 'buy' ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            {side === 'buy' && orderType === 'limit' ? 'PLACE LIMIT' : side === 'buy' ? 'LONG' : 'SHORT'}
          </button>
        ) : (
          <div className="flex gap-2">
            <button onClick={() => { setSide('buy'); handleTrade('buy'); }} disabled={!canTradeSide('buy')}
              className="flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 bg-gain text-primary-foreground hover:brightness-110 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
              <TrendingUp className="w-3.5 h-3.5" />
              {orderType === 'limit' ? 'PLACE LIMIT' : 'LONG'}
            </button>
            <button onClick={() => { setSide('sell'); handleTrade('sell'); }} disabled={orderType === 'limit' || !canTradeSide('sell')}
              className="flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 bg-loss text-destructive-foreground hover:brightness-110 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
              <TrendingDown className="w-3.5 h-3.5" />
              SHORT
            </button>
          </div>
        )}
      </div>
    </div>
  );
}