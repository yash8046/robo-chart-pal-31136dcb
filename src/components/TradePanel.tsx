import { useState, useEffect } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate, subscribeToRate } from '@/lib/exchangeRate';
import { BookmarkPlus, BookmarkCheck, FlaskConical, TrendingUp, TrendingDown, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { showRewardedInterstitialAfterExecution } from '@/lib/adService';
import { displayStockSymbol } from '@/lib/displaySymbols';

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (yahooSymbol?: string) => {
  if (!yahooSymbol) return true;
  return yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol);
};

export default function TradePanel() {
  const { selectedSymbol, watchlist, executeTrade, placeLimitBuyOrder, balance, lockedBalance, positions, loadUserWatchlist, currentChartPrice, marketRegion } = useTradingStore();
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [addingToWatchlist, setAddingToWatchlist] = useState(false);
  const [usdToInr, setUsdToInr] = useState(85.5);

  useEffect(() => {
    getUsdToInrRate().then(setUsdToInr);
    const unsub = subscribeToRate(setUsdToInr);
    return unsub;
  }, []);

  const currentAsset = watchlist.find(w => w.symbol === selectedSymbol);
  const isInWatchlist = !!currentAsset;
  const rawPrice = currentAsset?.price || currentChartPrice || 0;
  const isUS = marketRegion === 'US' || (currentAsset && !isIndianSymbol(currentAsset.yahooSymbol));
  const price = isUS ? rawPrice * usdToInr : rawPrice;
  const limitPriceValue = Number(limitPrice);
  const orderPrice = orderType === 'limit' ? limitPriceValue : price;
  const total = orderPrice * Number(quantity);
  const canBuy = total <= balance && Number(quantity) > 0 && orderPrice > 0;

  const currentPosition = positions.find(p => p.symbol === selectedSymbol);
  const resolvedYahooSymbol = currentAsset?.yahooSymbol || currentPosition?.yahooSymbol;
  const heldQty = currentPosition?.quantity || 0;
  const canSell = heldQty > 0 && Number(quantity) > 0 && Number(quantity) <= heldQty && price > 0;

  const handleTrade = async (side: 'buy' | 'sell') => {
    if (Number(quantity) <= 0 || price <= 0) return;
    if (orderType === 'limit' && side === 'sell') {
      toast.error('Limit orders currently support LONG only');
      return;
    }
    if (orderType === 'limit') {
      if (!canBuy) {
        toast.error(total > balance ? 'Insufficient available balance' : 'Enter a valid limit price');
        return;
      }
      try {
        const placed = await placeLimitBuyOrder(selectedSymbol, resolvedYahooSymbol, currentAsset?.name || selectedSymbol, limitPriceValue, Number(quantity));
        if (!placed) return;
        setQuantity('1');
        setLimitPrice('');
        toast.success('Limit order placed. Funds locked until execution or cancellation.');
      } catch (err: any) {
        toast.error(err?.message || 'Limit order failed');
      }
      return;
    }
    if (side === 'sell' && !canSell) {
      toast.error(heldQty === 0 ? `No ${displayStockSymbol(selectedSymbol)} shares to close` : `Max close quantity: ${heldQty}`);
      return;
    }
    try {
      
      const executed = await executeTrade(selectedSymbol, side, price, Number(quantity), resolvedYahooSymbol);
      if (!executed) return;
      setQuantity('1');
      // Read store outcome to differentiate immediate fill vs queued (holiday/after-hours/weekend).
      const outcome = useTradingStore.getState().lastTradeOutcome;
      if (outcome?.queued) {
        const verb = side === 'buy' ? 'Long' : 'Short';
        const msg = outcome.reason === 'holiday'
          ? `${verb} order queued — market closed for holiday. Will execute on next trading day.`
          : outcome.reason === 'weekend'
            ? `${verb} order queued — markets closed for the weekend. Will execute when they reopen.`
            : `${verb} order queued — will execute when market opens.`;
        toast.success(msg);
      } else {
        toast.success(`${side === 'buy' ? 'Long' : 'Short'} simulated`);
      }
      showRewardedInterstitialAfterExecution(2500).catch(() => {});
    } catch (err: any) {
      toast.error(err?.message || 'Trade failed. Please try again.');
    }
  };

  const handleAddToWatchlist = async () => {
    setAddingToWatchlist(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setAddingToWatchlist(false); return; }
    await supabase.from('user_watchlist').insert({ user_id: user.id, symbol: selectedSymbol });
    await loadUserWatchlist();
    setAddingToWatchlist(false);
  };

  const setMaxSell = () => {
    if (heldQty > 0) setQuantity(String(heldQty));
  };

  return (
    <div className="flex flex-col rounded-2xl bg-card/40 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-warning/70" />
          <span className="text-[12px] font-semibold text-foreground/80">Simulate</span>
        </div>
        {isInWatchlist ? (
          <span className="flex items-center gap-1 text-[10px] text-gain/60 font-medium">
            <BookmarkCheck className="w-3 h-3" />
          </span>
        ) : (
          <button onClick={handleAddToWatchlist} disabled={addingToWatchlist}
            className="flex items-center gap-1 text-[10px] text-primary/60 hover:text-primary font-medium transition-colors disabled:opacity-50">
            <BookmarkPlus className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="p-3 pt-0 space-y-2.5">
        {/* Sim badge */}
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-warning/5">
          <FlaskConical className="w-2.5 h-2.5 text-warning/50" />
          <span className="text-[9px] text-warning/50 font-medium">Virtual Money</span>
        </div>

        {/* Order type */}
        <div className="flex gap-1 bg-card/30 rounded-xl p-0.5">
          {(['market', 'limit'] as const).map(type => (
            <button key={type} onClick={() => setOrderType(type)}
              className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all capitalize tracking-wide ${
                orderType === type
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>
              {type}
            </button>
          ))}
        </div>

        {/* Symbol */}
        <div>
          <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Symbol</label>
          <div className="bg-card/30 rounded-xl px-3 py-2 font-mono text-sm font-bold text-foreground/90 mt-0.5">
            {displayStockSymbol(selectedSymbol)}
          </div>
        </div>

        {/* Price */}
        <div>
          <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Price</label>
          <div className="bg-card/30 rounded-xl px-3 py-2 font-mono text-sm font-bold text-foreground/90 mt-0.5">
            {price > 0 ? `₹${price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '…'}
          </div>
          {isUS && rawPrice > 0 && (
            <div className="font-mono text-[10px] text-muted-foreground/30 mt-0.5">
              ${rawPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ₹{usdToInr.toFixed(2)}/USD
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
              onChange={e => setLimitPrice(e.target.value)}
              placeholder="Buy only at or below"
              className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all"
            />
          </div>
        )}

        {/* Quantity */}
        <div>
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Quantity</label>
            {heldQty > 0 && (
              <button onClick={setMaxSell} className="text-[9px] text-primary/60 hover:text-primary font-mono transition-colors">
                Held: {heldQty} (Max)
              </button>
            )}
          </div>
          <input type="number" min="1" step="1" value={quantity}
            onChange={e => setQuantity(e.target.value)}
            className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all" />
        </div>

        {/* Totals */}
        <div className="space-y-1 py-2">
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">{orderType === 'limit' ? 'Locked Amount' : 'Order Value'}</span>
            <span className="font-mono font-bold text-foreground/80">₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Cash Available</span>
            <span className="font-mono text-muted-foreground/50">₹{balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          {lockedBalance > 0 && (
            <div className="flex justify-between text-[10px]">
              <span className="text-muted-foreground/40">Locked</span>
              <span className="font-mono text-warning/70">₹{lockedBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
          )}
        </div>

        {/* Buy / Sell */}
        <div className="flex gap-2">
          <button onClick={() => handleTrade('buy')} disabled={!canBuy}
            className="flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 bg-gain text-primary-foreground hover:brightness-110 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
            <TrendingUp className="w-3.5 h-3.5" />
            {orderType === 'limit' ? 'PLACE LIMIT' : 'LONG'}
          </button>
          <button onClick={() => handleTrade('sell')} disabled={orderType === 'limit' || !canSell}
            className="flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 bg-loss text-destructive-foreground hover:brightness-110 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
            <TrendingDown className="w-3.5 h-3.5" />
            SHORT
          </button>
        </div>
      </div>
    </div>
  );
}