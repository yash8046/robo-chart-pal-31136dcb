import { useState, useEffect } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate, subscribeToRate } from '@/lib/exchangeRate';
import { BookmarkPlus, BookmarkCheck, FlaskConical, TrendingUp, TrendingDown, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { showAdAfterAction } from '@/lib/adService';
import { daysToExpiry, optionDisplayName } from '@/lib/fno';

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (yahooSymbol?: string) => {
  if (!yahooSymbol) return true;
  return yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol);
};

export default function TradePanel() {
  const { selectedSymbol, watchlist, executeTrade, executeOptionTrade, balance, positions, loadUserWatchlist, currentChartPrice, marketRegion, assetMode, selectedOption } = useTradingStore();
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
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
  const isFno = assetMode === 'fno' && !!selectedOption;
  const price = isFno ? selectedOption.premium : isUS ? rawPrice * usdToInr : rawPrice;
  const lotSize = isFno ? selectedOption.lotSize : 1;
  const total = price * Number(quantity) * lotSize;
  const canBuy = total <= balance && Number(quantity) > 0 && price > 0;

  const currentPosition = positions.find(p => isFno ? p.option?.id === selectedOption.id : p.symbol === selectedSymbol);
  const heldQty = currentPosition?.quantity || 0;
  const canSell = !isFno && heldQty > 0 && Number(quantity) > 0 && Number(quantity) <= heldQty && price > 0;

  const handleTrade = (side: 'buy' | 'sell') => {
    if (Number(quantity) <= 0 || price <= 0) return;
    if (isFno) {
      if (side === 'sell') {
        toast.error('F&O MVP supports option buying only');
        return;
      }
      executeOptionTrade(selectedOption, 'buy', price, Number(quantity));
      setQuantity('1');
      showAdAfterAction(1500).catch(() => {});
      return;
    }
    if (side === 'sell' && !canSell) {
      toast.error(heldQty === 0 ? `No ${selectedSymbol} shares to close` : `Max close quantity: ${heldQty}`);
      return;
    }
    executeTrade(selectedSymbol, side, price, Number(quantity));
    setQuantity('1');
    // Show interstitial ad after trade execution
    showAdAfterAction(1500).catch(() => {});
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
            {isFno ? optionDisplayName(selectedOption) : selectedSymbol}
          </div>
          {isFno && (
            <div className="flex items-center gap-1.5 mt-1 font-mono text-[10px] text-muted-foreground/35">
              <span>{selectedOption.expiry}</span>
              <span>·</span>
              <span>{daysToExpiry(selectedOption.expiry)}D</span>
              <span>·</span>
              <span>Lot: {selectedOption.lotSize}</span>
            </div>
          )}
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
            <span className="text-muted-foreground/40">Order Value</span>
            <span className="font-mono font-bold text-foreground/80">₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          {isFno && (
            <div className="flex justify-between text-[10px]">
              <span className="text-muted-foreground/40">Lots × Lot Size</span>
              <span className="font-mono text-muted-foreground/50">{quantity || 0} × {lotSize}</span>
            </div>
          )}
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Cash Available</span>
            <span className="font-mono text-muted-foreground/50">₹{balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
        </div>

        {/* Buy / Sell */}
        <div className="flex gap-2">
          <button onClick={() => handleTrade('buy')} disabled={!canBuy}
            className="flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 bg-gain text-primary-foreground hover:brightness-110 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
            <TrendingUp className="w-3.5 h-3.5" />
            LONG
          </button>
          <button onClick={() => handleTrade('sell')} disabled={isFno || !canSell}
            className="flex-1 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 bg-loss text-destructive-foreground hover:brightness-110 transition-all disabled:opacity-20 disabled:cursor-not-allowed">
            <TrendingDown className="w-3.5 h-3.5" />
            SHORT
          </button>
        </div>
      </div>
    </div>
  );
}