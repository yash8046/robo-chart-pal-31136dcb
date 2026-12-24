import { isGuestMode, promptAuth } from '@/lib/guestMode';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { useState, useEffect, useMemo } from 'react';
import { useTradingStore } from '@/stores/tradingStore';
import { freeCash } from '@/lib/portfolioMath';
import { heldPosition, shortCover } from '@/lib/positionValue';
import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';
import { getUsdToInrRate, subscribeToRate, VIRTUAL_USD_INR_RATE, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { BookmarkPlus, BookmarkCheck, FlaskConical, TrendingUp, TrendingDown, Zap, Shield, Target, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { trackActionForAd } from '@/lib/adService';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { haptics } from '@/lib/haptics';
import {
  calculateBracketOrder,
  getBracketErrorMessage,
  formatSignedINR,
} from '@/lib/bracketOrder';

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const UNTRADEABLE_INDEX_NAMES = new Set(['NIFTY 50', 'SENSEX', 'BANK NIFTY', 'BANKNIFTY', 'NIFTY50']);
const isUntradeableIndex = (symbol?: string, yahooSymbol?: string) => {
  if (yahooSymbol && INDIAN_INDICES.includes(yahooSymbol)) return true;
  if (!symbol) return false;
  const norm = symbol.toUpperCase().trim();
  return UNTRADEABLE_INDEX_NAMES.has(norm) || norm.startsWith('^');
};
const isIndianSymbol = (yahooSymbol?: string) => {
  if (!yahooSymbol) return true;
  return yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol);
};

const formatPrice = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type OrderMode = 'market' | 'limit' | 'bracket';

export default function TradePanel() {
  const { selectedSymbol, watchlist, executeTrade, placeLimitBuyOrder, placeBracketOrder, balance: cash, lockedBalance, positions, loadUserWatchlist, currentChartPrice, marketRegion } = useTradingStore(useShallow((s) => ({ selectedSymbol: s.selectedSymbol, watchlist: s.watchlist, executeTrade: s.executeTrade, placeLimitBuyOrder: s.placeLimitBuyOrder, placeBracketOrder: s.placeBracketOrder, balance: s.balance, lockedBalance: s.lockedBalance, positions: s.positions, loadUserWatchlist: s.loadUserWatchlist, currentChartPrice: s.currentChartPrice, marketRegion: s.marketRegion })));
  const [quantity, setQuantity] = useState('1');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<OrderMode>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [addingToWatchlist, setAddingToWatchlist] = useState(false);
  const [usdToInr, setUsdToInr] = useState(() => getCachedUsdToInrRate());
  const activeCurrency = useActiveCurrency();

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
  const toInternalPrice = (value: number) => (activeCurrency === 'USD' ? value * VIRTUAL_USD_INR_RATE : value);
  const limitPriceValue = toInternalPrice(Number(limitPrice));
  const slValue = toInternalPrice(Number(stopLossPrice));
  const tpValue = toInternalPrice(Number(targetPrice));
  const orderPrice = orderType === 'limit' ? limitPriceValue : price;
  const total = orderPrice * Number(quantity);
  const balance = freeCash(cash, lockedBalance);
  // Shares that close a short cost nothing, only the rest is paid for.
  const cover = shortCover(positions, selectedSymbol, orderType === 'market' ? Number(quantity) : 0, orderPrice);
  const notEnoughCash = cover.qty < Number(quantity) && total - cover.qty * orderPrice - cover.pnl > balance + cover.margin;
  const canBuy = !notEnoughCash && Number(quantity) > 0 && orderPrice > 0;

  const currentPosition = heldPosition(positions, selectedSymbol);
  const resolvedYahooSymbol = currentAsset?.yahooSymbol || currentPosition?.yahooSymbol;
  const heldQty = currentPosition?.quantity || 0;
  const canSell = heldQty > 0 && Number(quantity) > 0 && Number(quantity) <= heldQty && price > 0;

  const bracketCalc = useMemo(() => calculateBracketOrder(price, slValue, tpValue), [price, slValue, tpValue]);
  const bracketValid = orderType !== 'bracket' || (bracketCalc.validSL && bracketCalc.validTP);

  const bracketTotal = price * Number(quantity || 0);
  const canBracket = orderType === 'bracket' && bracketValid && Number(quantity) > 0 && heldQty > 0 && Number(quantity) <= heldQty;

  // Auto-suggest SL/TP when switching to bracket
  useEffect(() => {
    if (orderType === 'bracket' && price > 0) {
      if (!stopLossPrice) setStopLossPrice((price * 0.97).toFixed(2));
      if (!targetPrice) setTargetPrice((price * 1.05).toFixed(2));
    }
  }, [orderType, price]);

  const slPnl = orderType === 'bracket' && slValue > 0 && price > 0 ? bracketCalc.slPnL * Number(quantity || 0) : 0;
  const tpPnl = orderType === 'bracket' && tpValue > 0 && price > 0 ? bracketCalc.tpPnL * Number(quantity || 0) : 0;

  const availableOrderTypes: OrderMode[] = side === 'buy' ? ['market', 'limit'] : ['market', 'bracket'];

  const handleTrade = async () => {
    // Guests get market orders via the local Dexie store; limit + bracket
    // need the server watcher so they require a real account.
    if (isGuestMode() && orderType !== 'market') {
      toast.error('Sign in to place limit or bracket orders');
      promptAuth('Paper Trading', 'Market orders work for guests — sign in to place limit and bracket orders.');
      return;
    }
    if (Number(quantity) <= 0 || price <= 0) return;

    if (orderType === 'bracket') {
      if (!bracketValid) {
        toast.error(getBracketErrorMessage(bracketCalc.validSL, bracketCalc.validTP) || 'Enter valid bracket levels');
        return;
      }
      if (!canBracket) {
        toast.error(heldQty === 0 ? 'No shares to sell' : Number(quantity) > heldQty ? `Max ${heldQty} shares` : 'Enter valid bracket levels');
        return;
      }
      try {
        haptics.heavy();
        const placed = await placeBracketOrder(
          selectedSymbol, resolvedYahooSymbol, currentAsset?.name || selectedSymbol,
          price, Number(quantity), slValue, tpValue
        );
        if (!placed) return;
        setQuantity('1');
        setStopLossPrice('');
        setTargetPrice('');
        toast.success('Bracket order placed — SL & TP active');
        trackActionForAd("order");
      } catch (err: any) {
        toast.error(err?.message || 'Bracket order failed');
      }
      return;
    }

    // Limit order (buy only)
    if (orderType === 'limit' && side === 'buy') {
      bumpCounter('limit_orders_placed');
      if (!canBuy) {
        toast.error(notEnoughCash ? 'Insufficient available balance' : 'Enter a valid limit price');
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
        haptics.success();
        toast.success('Limit buy order placed — funds locked');
      } catch (err: any) {
        toast.error(err?.message || 'Limit order failed');
      }
      return;
    }

    // Market order
    if (side === 'buy' && !canBuy) {
      toast.error(notEnoughCash ? 'Insufficient balance' : 'Invalid order');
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
        haptics.medium();
        toast.success(msg);
      } else {
        haptics.success();
        toast.success(`${side === 'buy' ? 'Long' : 'Short'} simulated`);
      }
      trackActionForAd("order");
    } catch (err: any) {
      toast.error(err?.message || 'Trade failed. Please try again.');
    }
  };

  const handleAddToWatchlist = async () => {
    setAddingToWatchlist(true);
    const user = await currentUser();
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
    ? (orderType === 'bracket' ? 'PLACE BRACKET' : orderType === 'limit' ? 'LIMIT BUY' : 'BUY')
    : 'SELL';

  const indexBlocked = isUntradeableIndex(selectedSymbol, resolvedYahooSymbol);

  if (indexBlocked) {
    return (
      <div className="flex flex-col rounded-2xl bg-card/40 overflow-hidden">
        <div className="px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-warning/70" />
            <span className="text-[12px] font-semibold text-foreground/80">Simulate</span>
          </div>
        </div>
        <div className="px-4 pb-4 pt-1 space-y-2">
          <div className="rounded-xl border border-border/40 bg-card/30 p-3 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-warning/80 shrink-0 mt-0.5" />
            <div className="text-[11px] leading-snug text-muted-foreground">
              <span className="block text-foreground/90 font-semibold text-[12px] mb-0.5">
                {displayStockSymbol(selectedSymbol)} is an index
              </span>
              Indices like NIFTY 50, SENSEX and BANK NIFTY are tracked for chart analysis only — they can&apos;t be bought or sold. Pick a stock from your watchlist to simulate a trade.
            </div>
          </div>
        </div>
      </div>
    );
  }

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
          <button aria-label="Add to watchlist" onClick={handleAddToWatchlist} disabled={addingToWatchlist}
            className="flex items-center gap-1 text-[10px] text-primary/60 hover:text-primary font-medium transition-colors disabled:opacity-50">
            <BookmarkPlus className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="p-3 pt-0 space-y-2.5">
        {/* Sim badge */}
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-warning/5">
          <FlaskConical className="w-2.5 h-2.5 text-warning/50" />
          <span className="text-[10px] text-warning/50 font-medium">Virtual Money</span>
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
            <input aria-label="Limit price"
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
              <input aria-label="Stop-loss price"
                type="number" min="0" step="0.01" value={stopLossPrice}
                onChange={e => setStopLossPrice(e.target.value)}
                placeholder="Exit if price falls to..."
                className="w-full bg-loss/5 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border border-loss/10 focus:outline-none focus:ring-1 focus:ring-loss/30 mt-0.5 transition-all"
              />
              {slValue > 0 && price > 0 && (
                <div className="flex items-center justify-between mt-0.5">
                  <span className="text-[10px] text-muted-foreground/40">
                    {bracketCalc.slLabel}
                  </span>
                  <span className={`text-[10px] font-mono font-bold ${slPnl < 0 ? 'text-loss' : 'text-gain'}`}>
                    {formatSignedINR(slPnl)}
                  </span>
                </div>
              )}
              {slValue > 0 && price > 0 && !bracketCalc.validSL && (
                <div className="flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                  <span className="text-[10px] text-warning">Stop loss must be below entry price</span>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center gap-1.5">
                <Target className="w-3 h-3 text-gain/70" />
                <label className="text-[10px] text-gain/70 uppercase tracking-wider font-medium">Target Profit</label>
              </div>
              <input aria-label="Target price"
                type="number" min="0" step="0.01" value={targetPrice}
                onChange={e => setTargetPrice(e.target.value)}
                placeholder="Exit if price rises to..."
                className="w-full bg-gain/5 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border border-gain/10 focus:outline-none focus:ring-1 focus:ring-gain/30 mt-0.5 transition-all"
              />
              {tpValue > 0 && price > 0 && (
                <div className="flex items-center justify-between mt-0.5">
                  <span className="text-[10px] text-muted-foreground/40">
                    {bracketCalc.tpLabel}
                  </span>
                  <span className={`text-[10px] font-mono font-bold ${tpPnl > 0 ? 'text-gain' : 'text-loss'}`}>
                    {formatSignedINR(tpPnl)}
                  </span>
                </div>
              )}
              {tpValue > 0 && price > 0 && !bracketCalc.validTP && (
                <div className="flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                  <span className="text-[10px] text-warning">Target profit must be above entry price</span>
                </div>
              )}
            </div>

            {/* Risk:Reward ratio */}
            {bracketCalc.risk > 0 && (
              <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-card/30">
                <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider">Risk : Reward</span>
                <span className={`text-[10px] font-mono font-bold ${bracketCalc.reward / bracketCalc.risk >= 2 ? 'text-gain' : bracketCalc.reward / bracketCalc.risk >= 1 ? 'text-warning' : 'text-loss'}`}>
                  {bracketCalc.riskReward}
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
              <button onClick={setMaxSell} className="text-[10px] text-primary/60 hover:text-primary font-mono transition-colors">
                Held: {heldQty} (Max)
              </button>
            )}
          </div>
          <input aria-label="Quantity" type="number" min="1" step="1" value={quantity}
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
