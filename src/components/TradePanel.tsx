import { useState, useEffect, useMemo } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { supabase } from '@/integrations/supabase/client';
import { getUsdToInrRate, subscribeToRate } from '@/lib/exchangeRate';
import { BookmarkPlus, BookmarkCheck, FlaskConical, TrendingUp, TrendingDown, Zap, Shield, Target, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { showRewardedInterstitialAfterExecution } from '@/lib/adService';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { haptics } from '@/lib/haptics';
import {
  calculateBracketPnl,
  calculateRiskReward,
  getBracketErrorMessage,
  getPositionSide,
  getSLLabel,
  getTPLabel,
  formatSignedINR,
  validateBracketOrder,
} from '@/lib/bracketOrder';

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (yahooSymbol?: string) => {
  if (!yahooSymbol) return true;
  return yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol);
};

const formatPrice = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type OrderMode = 'market' | 'limit' | 'bracket';

export default function TradePanel() {
  const { selectedSymbol, watchlist, executeTrade, placeLimitBuyOrder, placeBracketOrder, balance, lockedBalance, positions, loadUserWatchlist, currentChartPrice, marketRegion } = useTradingStore();
  const [quantity, setQuantity] = useState('1');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<OrderMode>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [addingToWatchlist, setAddingToWatchlist] = useState(false);
  const [usdToInr, setUsdToInr] = useState(85.5);

  useEffect(() => {
    getUsdToInrRate().then(setUsdToInr);
    const unsub = subscribeToRate(setUsdToInr);
    return unsub;
  }, []);

  // Reset order type when switching sides
  useEffect(() => {
    setOrderType('market');
    setLimitPrice('');
    setStopLossPrice('');
    setTargetPrice('');
  }, [side]);

  const currentAsset = watchlist.find(w => w.symbol === selectedSymbol);
  const isInWatchlist = !!currentAsset;
  const rawPrice = currentAsset?.price || currentChartPrice || 0;
  const isUS = marketRegion === 'US' || (currentAsset && !isIndianSymbol(currentAsset.yahooSymbol));
  const price = isUS ? rawPrice * usdToInr : rawPrice;
  const limitPriceValue = Number(limitPrice);
  const slValue = Number(stopLossPrice);
  const tpValue = Number(targetPrice);
  const orderPrice = orderType === 'limit' ? limitPriceValue : price;
  const total = orderPrice * Number(quantity);
  const canBuy = total <= balance && Number(quantity) > 0 && orderPrice > 0;

  const currentPosition = positions.find(p => p.symbol === selectedSymbol);
  const resolvedYahooSymbol = currentAsset?.yahooSymbol || currentPosition?.yahooSymbol;
  const heldQty = currentPosition?.quantity || 0;
  const canSell = heldQty > 0 && Number(quantity) > 0 && Number(quantity) <= heldQty && price > 0;
  const bracketSide = getPositionSide(side);

  const bracketValidation = useMemo(
    () => validateBracketOrder(bracketSide, price, slValue, tpValue),
    [bracketSide, price, slValue, tpValue]
  );
  const bracketValid = orderType !== 'bracket' || (bracketValidation.validSL && bracketValidation.validTP);

  const bracketTotal = price * Number(quantity || 0);
  const canBracket = orderType === 'bracket' && bracketValid && Number(quantity) > 0 && bracketTotal <= balance;

  // Auto-suggest SL/TP when switching to bracket
  useEffect(() => {
    if (orderType === 'bracket' && price > 0) {
      if (!stopLossPrice) setStopLossPrice((price * (side === 'buy' ? 0.97 : 1.03)).toFixed(2));
      if (!targetPrice) setTargetPrice((price * (side === 'buy' ? 1.05 : 0.95)).toFixed(2));
    }
  }, [orderType, price, side]);

  const slPnl = orderType === 'bracket' && slValue > 0 && price > 0 ? calculateBracketPnl(bracketSide, price, slValue, Number(quantity || 0)) : 0;
  const tpPnl = orderType === 'bracket' && tpValue > 0 && price > 0 ? calculateBracketPnl(bracketSide, price, tpValue, Number(quantity || 0)) : 0;
  const riskReward = calculateRiskReward(price, slValue, tpValue);

  const availableOrderTypes: OrderMode[] = side === 'buy' ? ['market', 'limit', 'bracket'] : ['market', 'bracket'];

  const handleTrade = async () => {
    if (Number(quantity) <= 0 || price <= 0) return;

    if (orderType === 'bracket') {
      if (!canBracket) {
        toast.error(bracketTotal > balance ? 'Insufficient balance' : 'Enter valid bracket levels');
        return;
      }
      if (!bracketValid) {
        toast.error(getBracketErrorMessage(bracketSide, bracketValidation.validSL, bracketValidation.validTP) || 'Enter valid bracket levels');
        return;
      }
      try {
        haptics.heavy();
        const placed = await placeBracketOrder(
          selectedSymbol, resolvedYahooSymbol, currentAsset?.name || selectedSymbol,
          price, Number(quantity), slValue, tpValue, side
        );
        if (!placed) return;
        setQuantity('1');
        setStopLossPrice('');
        setTargetPrice('');
        toast.success('Bracket order placed — SL & TP active');
        showRewardedInterstitialAfterExecution(2500).catch(() => {});
      } catch (err: any) {
        toast.error(err?.message || 'Bracket order failed');
      }
      return;
    }

    // Limit order (buy only)
    if (orderType === 'limit' && side === 'buy') {
      if (!canBuy) {
        toast.error(total > balance ? 'Insufficient available balance' : 'Enter a valid limit price');
        return;
      }
      if (limitPriceValue <= 0) {
        toast.error('Enter a valid limit price');
        return;
      }
      try {
        const placed = await placeLimitBuyOrder(selectedSymbol, resolvedYahooSymbol, currentAsset?.name || selectedSymbol, limitPriceValue, Number(quantity));
        if (!placed) return;
        setQuantity('1');
        setLimitPrice('');
        toast.success('Limit buy order placed — funds locked');
      } catch (err: any) {
        toast.error(err?.message || 'Limit order failed');
      }
      return;
    }

    // Market order
    if (side === 'buy' && !canBuy) {
      toast.error(total > balance ? 'Insufficient balance' : 'Invalid order');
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

  const isDisabled = orderType === 'bracket'
    ? !canBracket
    : side === 'buy'
      ? (orderType === 'limit' ? !canBuy || limitPriceValue <= 0 : !canBuy)
      : !canSell;

  const buttonLabel = side === 'buy'
    ? (orderType === 'bracket' ? 'PLACE BRACKET' : orderType === 'limit' ? 'LIMIT BUY' : 'LONG')
    : (orderType === 'bracket' ? 'SET SL + TP' : 'SHORT');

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

        {/* Buy / Sell side selector */}
        <div className="flex gap-1 bg-card/30 rounded-xl p-0.5">
          <button onClick={() => setSide('buy')}
            className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all tracking-wide ${
              side === 'buy' ? 'bg-gain/20 text-gain' : 'text-muted-foreground/50 hover:text-foreground/70'
            }`}>
            BUY
          </button>
          <button onClick={() => setSide('sell')}
            className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all tracking-wide ${
              side === 'sell' ? 'bg-loss/20 text-loss' : 'text-muted-foreground/50 hover:text-foreground/70'
            }`}>
            SELL
          </button>
        </div>

        {/* Order type selector (contextual) */}
        <div className="flex gap-1 bg-card/30 rounded-xl p-0.5">
          {availableOrderTypes.map(type => (
            <button key={type} onClick={() => setOrderType(type)}
              className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all capitalize tracking-wide ${
                orderType === type
                  ? type === 'bracket' ? 'bg-accent/20 text-accent-foreground' : 'bg-primary/10 text-primary'
                  : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>
              {type === 'bracket' ? 'SL+TP' : type}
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
            {price > 0 ? formatPrice(price) : '…'}
          </div>
          {isUS && rawPrice > 0 && (
            <div className="font-mono text-[10px] text-muted-foreground/30 mt-0.5">
              ${rawPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ₹{usdToInr.toFixed(2)}/USD
            </div>
          )}
        </div>

        {/* Limit price (buy + limit mode only) */}
        {orderType === 'limit' && side === 'buy' && (
          <div>
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Limit Price</label>
            <input
              type="number" min="0" step="0.01" value={limitPrice}
              onChange={e => setLimitPrice(e.target.value)}
              placeholder="Buy when price reaches this"
              className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all"
            />
          </div>
        )}

        {/* SL/TP inputs (bracket mode) */}
        {orderType === 'bracket' && (
          <>
            <div>
              <div className="flex items-center gap-1.5">
                <Shield className="w-3 h-3 text-loss/70" />
                <label className="text-[10px] text-loss/70 uppercase tracking-wider font-medium">Stop Loss</label>
              </div>
              <input
                type="number" min="0" step="0.01" value={stopLossPrice}
                onChange={e => setStopLossPrice(e.target.value)}
                placeholder={side === 'buy' ? 'Exit if price falls to...' : 'Exit if price rises to...'}
                className="w-full bg-loss/5 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border border-loss/10 focus:outline-none focus:ring-1 focus:ring-loss/30 mt-0.5 transition-all"
              />
              {slValue > 0 && price > 0 && (
                <div className="flex items-center justify-between mt-0.5">
                  <span className="text-[9px] text-muted-foreground/40">
                    {getSLLabel(bracketSide, price, slValue)}
                  </span>
                  <span className={`text-[9px] font-mono font-bold ${slPnl < 0 ? 'text-loss' : 'text-gain'}`}>
                    {formatSignedINR(slPnl)}
                  </span>
                </div>
              )}
              {slValue > 0 && price > 0 && !bracketValidation.validSL && (
                <div className="flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                  <span className="text-[9px] text-warning">{side === 'buy' ? 'SL must be below entry' : 'SL must be above entry'}</span>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center gap-1.5">
                <Target className="w-3 h-3 text-gain/70" />
                <label className="text-[10px] text-gain/70 uppercase tracking-wider font-medium">Target Profit</label>
              </div>
              <input
                type="number" min="0" step="0.01" value={targetPrice}
                onChange={e => setTargetPrice(e.target.value)}
                placeholder={side === 'buy' ? 'Exit if price rises to...' : 'Exit if price drops to...'}
                className="w-full bg-gain/5 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border border-gain/10 focus:outline-none focus:ring-1 focus:ring-gain/30 mt-0.5 transition-all"
              />
              {tpValue > 0 && price > 0 && (
                <div className="flex items-center justify-between mt-0.5">
                  <span className="text-[9px] text-muted-foreground/40">
                    {getTPLabel(bracketSide, price, tpValue)}
                  </span>
                  <span className={`text-[9px] font-mono font-bold ${tpPnl > 0 ? 'text-gain' : 'text-loss'}`}>
                    {formatSignedINR(tpPnl)}
                  </span>
                </div>
              )}
              {tpValue > 0 && price > 0 && !bracketValidation.validTP && (
                <div className="flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                  <span className="text-[9px] text-warning">{side === 'buy' ? 'TP must be above entry' : 'TP must be below entry'}</span>
                </div>
              )}
            </div>

            {/* Risk:Reward ratio */}
            {riskReward > 0 && (
              <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-card/30">
                <span className="text-[9px] text-muted-foreground/50 uppercase tracking-wider">Risk : Reward</span>
                <span className={`text-[10px] font-mono font-bold ${riskReward >= 2 ? 'text-gain' : riskReward >= 1 ? 'text-warning' : 'text-loss'}`}>
                  1 : {riskReward.toFixed(1)}
                </span>
              </div>
            )}
          </>
        )}

        {/* Quantity */}
        <div>
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Quantity</label>
            {heldQty > 0 && side === 'sell' && (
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
            <span className="text-muted-foreground/40">
              {orderType === 'bracket' ? 'Entry Value' : orderType === 'limit' ? 'Locked Amount' : 'Order Value'}
            </span>
            <span className="font-mono font-bold text-foreground/80">
              {formatPrice(orderType === 'bracket' ? bracketTotal : total)}
            </span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Cash Available</span>
            <span className="font-mono text-muted-foreground/50">{formatPrice(balance)}</span>
          </div>
          {lockedBalance > 0 && (
            <div className="flex justify-between text-[10px]">
              <span className="text-muted-foreground/40">Locked</span>
              <span className="font-mono text-warning/70">{formatPrice(lockedBalance)}</span>
            </div>
          )}
        </div>

        {/* Single action button */}
        <button onClick={handleTrade} disabled={isDisabled}
          className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-20 disabled:cursor-not-allowed ${
            side === 'buy'
              ? 'bg-gain text-primary-foreground hover:brightness-110'
              : orderType === 'bracket'
                ? 'bg-gradient-to-r from-loss to-warning text-primary-foreground hover:brightness-110'
                : 'bg-loss text-destructive-foreground hover:brightness-110'
          }`}>
          {side === 'buy' ? <TrendingUp className="w-3.5 h-3.5" /> : orderType === 'bracket' ? <Shield className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}
