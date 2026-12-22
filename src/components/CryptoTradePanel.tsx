import { isGuestMode, promptAuth } from '@/lib/guestMode';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { useEffect, useMemo, useState } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useCryptoData } from '@/hooks/useCryptoData';
import { formatINR, formatCashINR, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { FlaskConical, TrendingUp, TrendingDown, Zap, Shield, Target, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useSipTransactions } from '@/hooks/useSipData';
import { trackActionForAd } from '@/lib/adService';
import { haptics } from '@/lib/haptics';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { calculateCharges } from '@/lib/tradingCharges';

interface Props {
  forcedSide?: 'buy' | 'sell';
  hideHeader?: boolean;
}

type OrderMode = 'market' | 'limit' | 'bracket';

export default function CryptoTradePanel({ forcedSide, hideHeader }: Props = {}) {
  const { selectedPair, positions, executeTrade, usdToInr, trades: cryptoTrades, placeLimitOrder, placeSellBracketOnHolding } = useCryptoStore(useShallow((s) => ({ selectedPair: s.selectedPair, positions: s.positions, executeTrade: s.executeTrade, usdToInr: s.usdToInr, trades: s.trades, placeLimitOrder: s.placeLimitOrder, placeSellBracketOnHolding: s.placeSellBracketOnHolding })));
  const { balance, lockedBalance, trades: stockTrades } = useTradingStore(useShallow((s) => ({ balance: s.balance, lockedBalance: s.lockedBalance, trades: s.trades })));
  const { livePrice } = useCryptoData(selectedPair, '1m');
  const { awardXP, unlockAchievement } = useGamificationContext();
  const { data: sipTransactions = [] } = useSipTransactions();
  const activeCcy = useActiveCurrency();

  const [quantity, setQuantity] = useState('');
  const [side, setSide] = useState<'buy' | 'sell'>(forcedSide || 'buy');
  const [orderType, setOrderType] = useState<OrderMode>('market');
  const [limitPriceUsd, setLimitPriceUsd] = useState('');
  const [slUsd, setSlUsd] = useState('');
  const [tpUsd, setTpUsd] = useState('');

  useEffect(() => { if (forcedSide) setSide(forcedSide); }, [forcedSide]);
  // Reset modes when side toggles, mirroring stock TradePanel.
  useEffect(() => {
    setOrderType('market');
    setLimitPriceUsd(''); setSlUsd(''); setTpUsd('');
  }, [side]);

  const pairInfo = CRYPTO_PAIRS.find((p) => p.symbol === selectedPair);
  const currentPosition = positions.find((p) => p.pair === selectedPair);
  const heldQty = currentPosition?.quantity || 0;

  const livePriceINR = livePrice * usdToInr;
  const qtyNum = parseFloat(quantity) || 0;
  const limitNum = parseFloat(limitPriceUsd) || 0;
  const slNum = parseFloat(slUsd) || 0;
  const tpNum = parseFloat(tpUsd) || 0;
  const limitUsd = activeCcy === 'USD' ? limitNum : (usdToInr > 0 ? limitNum / usdToInr : 0);
  const slPriceUsd = activeCcy === 'USD' ? slNum : (usdToInr > 0 ? slNum / usdToInr : 0);
  const tpPriceUsd = activeCcy === 'USD' ? tpNum : (usdToInr > 0 ? tpNum / usdToInr : 0);

  // For BUY market: market price; BUY limit: limit price. SELL exits at live.
  const orderPriceUsd = orderType === 'limit' && side === 'buy' ? limitUsd : livePrice;
  const orderPriceINR = activeCcy === 'USD' ? orderPriceUsd * VIRTUAL_USD_INR_RATE : orderPriceUsd * usdToInr;
  const total = orderPriceINR * qtyNum;
  const estimatedCharges = calculateCharges({ market: 'crypto', notional: total, mode: 'regular' });
  const buyCashRequired = total + estimatedCharges.total;

  // Auto-suggest SL/TP when switching into bracket mode.
  useEffect(() => {
    if (orderType === 'bracket' && side === 'sell' && livePrice > 0) {
      const factor = activeCcy === 'USD' ? 1 : usdToInr;
      if (!slUsd) setSlUsd((livePrice * 0.97 * factor).toFixed(4));
      if (!tpUsd) setTpUsd((livePrice * 1.05 * factor).toFixed(4));
    }
  }, [activeCcy, orderType, side, livePrice, usdToInr]);

  const bracketValid = orderType !== 'bracket' || (slPriceUsd > 0 && tpPriceUsd > 0 && slPriceUsd < livePrice && livePrice < tpPriceUsd);
  const availableOrderTypes: OrderMode[] = side === 'buy' ? ['market', 'limit'] : ['market', 'bracket'];

  const canBuyMarket = livePrice > 0 && qtyNum > 0 && buyCashRequired <= balance;
  const canBuyLimit = limitUsd > 0 && qtyNum > 0 && buyCashRequired <= balance;
  const canSellMarket = heldQty > 0 && qtyNum > 0 && qtyNum <= heldQty && livePrice > 0;
  const canSellBracket = canSellMarket && bracketValid;

  const isDisabled = side === 'buy'
    ? (orderType === 'limit' ? !canBuyLimit : !canBuyMarket)
    : (orderType === 'bracket' ? !canSellBracket : !canSellMarket);

  const handleTrade = async () => {
    // Guests get market orders via the local crypto store; limit + bracket
    // still need the server watcher and prompt for sign-in.
    if (isGuestMode() && orderType !== 'market') {
      toast.error('Sign in to place limit or bracket orders');
      promptAuth('Crypto Trading', 'Market crypto orders work for guests — sign in to place limit and bracket orders.');
      return;
    }
    // BUY market
    if (side === 'buy' && orderType === 'market') {
      if (!canBuyMarket) { toast.error(total > balance ? 'Insufficient balance' : 'Invalid order'); return; }
      try {
        const ok = await executeTrade(selectedPair, 'buy', livePrice, qtyNum);
        if (!ok) return;
        setQuantity(''); haptics.heavy();
        toast.success('Buy order executed'); trackActionForAd('order');
      } catch (e: any) { toast.error(e?.message || 'Trade failed'); return; }
    }
    // BUY limit
    else if (side === 'buy' && orderType === 'limit') {
      bumpCounter('limit_orders_placed');
      if (!canBuyLimit) { toast.error('Insufficient balance or invalid limit'); return; }
      try {
        const ok = await placeLimitOrder(selectedPair, limitUsd, qtyNum, undefined, 'buy');
        if (!ok) { toast.error('Could not place limit order'); return; }
        setQuantity(''); setLimitPriceUsd(''); haptics.medium();
        toast.success('Limit buy order placed — funds locked'); trackActionForAd('order');
      } catch (e: any) { toast.error(e?.message || 'Limit order failed'); return; }
    }
    // SELL market
    else if (side === 'sell' && orderType === 'market') {
      if (!canSellMarket) { toast.error(heldQty === 0 ? `No ${pairInfo?.baseAsset} to close` : `Max: ${heldQty} ${pairInfo?.baseAsset}`); return; }
      try {
        const ok = await executeTrade(selectedPair, 'sell', livePrice, qtyNum);
        if (!ok) return;
        setQuantity(''); haptics.heavy();
        toast.success('Sell order executed'); trackActionForAd('order');
      } catch (e: any) { toast.error(e?.message || 'Trade failed'); return; }
    }
    // SELL bracket (SL + TP exit on holding)
    else if (side === 'sell' && orderType === 'bracket') {
      if (!canSellBracket) {
        toast.error(heldQty === 0 ? 'No holding to protect' : !bracketValid ? 'SL must be below price, target above' : `Max: ${heldQty}`);
        return;
      }
      try {
        const ok = await placeSellBracketOnHolding(selectedPair, qtyNum, slPriceUsd, tpPriceUsd);
        if (!ok) { toast.error('Could not place bracket'); return; }
        setQuantity(''); setSlUsd(''); setTpUsd(''); haptics.heavy();
        toast.success('Bracket placed — SL & TP active'); trackActionForAd('order');
      } catch (e: any) { toast.error(e?.message || 'Bracket failed'); return; }
    }

    // Gamification
    awardXP('TRADE_EXECUTED').catch(() => {});
    const totalTradeCount = stockTrades.length + cryptoTrades.length + sipTransactions.length + 1;
    if (totalTradeCount === 1) unlockAchievement('first_trade');
    if (totalTradeCount >= 10) unlockAchievement('trades_10');
    if (totalTradeCount >= 50) unlockAchievement('trades_50');
    if (totalTradeCount >= 100) unlockAchievement('trades_100');
    unlockAchievement('crypto_trader');
  };

  const setMaxSell = () => { if (heldQty > 0) setQuantity(String(heldQty)); };

  const buttonLabel = side === 'buy'
    ? (orderType === 'limit' ? 'LIMIT BUY' : 'BUY')
    : (orderType === 'bracket' ? 'PLACE BRACKET' : 'SELL');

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

        {/* Side selector — hidden when forced */}
        {!forcedSide && (
          <div className="flex gap-1 bg-card/30 rounded-xl p-0.5">
            <button onClick={() => setSide('buy')}
              className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all tracking-wide ${
                side === 'buy' ? 'bg-gain/20 text-gain' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>BUY</button>
            <button onClick={() => setSide('sell')}
              className={`flex-1 py-1.5 text-[10px] font-semibold rounded-lg transition-all tracking-wide ${
                side === 'sell' ? 'bg-loss/20 text-loss' : 'text-muted-foreground/50 hover:text-foreground/70'
              }`}>SELL</button>
          </div>
        )}

        {/* Order type selector (contextual, matches stock TradePanel) */}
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

        <div>
          <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Symbol</label>
          <div className="bg-card/30 rounded-xl px-3 py-2 font-mono text-sm font-bold text-foreground/90 mt-0.5">
            {pairInfo?.label || selectedPair}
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

        {/* Limit price (buy + limit mode) */}
        {side === 'buy' && orderType === 'limit' && (
          <div>
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Limit Price ({activeCcy === 'USD' ? 'USD' : 'INR'})</label>
            <input type="number" min="0" step="any" value={limitPriceUsd}
              onChange={e => setLimitPriceUsd(e.target.value)} placeholder="Buy when price reaches this"
              className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all" />
          </div>
        )}

        {/* SL+TP (sell + bracket) */}
        {side === 'sell' && orderType === 'bracket' && (
          <>
            <div>
              <div className="flex items-center gap-1.5">
                <Shield className="w-3 h-3 text-loss/70" />
                <label className="text-[10px] text-loss/70 uppercase tracking-wider font-medium">Stop Loss ({activeCcy === 'USD' ? 'USD' : 'INR'})</label>
              </div>
              <input type="number" min="0" step="any" value={slUsd}
                onChange={e => setSlUsd(e.target.value)} placeholder="Exit if price falls to..."
                className="w-full bg-loss/5 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border border-loss/10 focus:outline-none focus:ring-1 focus:ring-loss/30 mt-0.5 transition-all" />
              {slNum > 0 && livePrice > 0 && slNum >= livePrice && (
                <div className="flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                  <span className="text-[9px] text-warning">Stop loss must be below current price</span>
                </div>
              )}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <Target className="w-3 h-3 text-gain/70" />
                <label className="text-[10px] text-gain/70 uppercase tracking-wider font-medium">Target Profit ({activeCcy === 'USD' ? 'USD' : 'INR'})</label>
              </div>
              <input type="number" min="0" step="any" value={tpUsd}
                onChange={e => setTpUsd(e.target.value)} placeholder="Exit if price rises to..."
                className="w-full bg-gain/5 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border border-gain/10 focus:outline-none focus:ring-1 focus:ring-gain/30 mt-0.5 transition-all" />
              {tpNum > 0 && livePrice > 0 && tpNum <= livePrice && (
                <div className="flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-2.5 h-2.5 text-warning" />
                  <span className="text-[9px] text-warning">Target profit must be above current price</span>
                </div>
              )}
            </div>
          </>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-muted-foreground/40 uppercase tracking-wider font-medium">Quantity</label>
            {heldQty > 0 && side === 'sell' && (
              <button onClick={setMaxSell} className="text-[9px] text-primary/60 hover:text-primary font-mono transition-colors">
                Held: {heldQty} (Max)
              </button>
            )}
          </div>
          <input type="number" min="0" step="any" value={quantity}
            onChange={(e) => setQuantity(e.target.value)} placeholder="0.00"
            className="w-full bg-card/30 rounded-xl px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground/30 border-0 focus:outline-none focus:ring-1 focus:ring-primary/20 mt-0.5 transition-all" />
        </div>

        <div className="space-y-1 py-2">
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">
              {side === 'buy' && orderType === 'limit' ? 'Locked Amount' : 'Order Value'}
            </span>
            <span className="font-mono font-bold text-foreground/80">{formatINR(total)}</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground/40">Cash Available</span>
            <span className="font-mono text-muted-foreground/50">{formatCashINR(balance)}</span>
          </div>
          {lockedBalance > 0 && (
            <div className="flex justify-between text-[10px]">
              <span className="text-muted-foreground/40">Locked</span>
              <span className="font-mono text-warning/70">{formatCashINR(lockedBalance)}</span>
            </div>
          )}
        </div>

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
