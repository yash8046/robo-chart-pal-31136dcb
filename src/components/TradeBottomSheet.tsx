import { isGuestMode, promptAuth } from '@/lib/guestMode';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { X, TrendingUp, TrendingDown, AlertCircle, CheckCircle2, Loader2, Sparkles, Info, Shield, Target, Brain } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { freeCash } from '@/lib/portfolioMath';
import { stockRule } from '@/lib/tools/customMargin';
import { useCustomMargin } from '@/hooks/useCustomMargin';
import { heldPosition, shortCover } from '@/lib/positionValue';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useSipTransactions } from '@/hooks/useSipData';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { trackActionForAd } from '@/lib/adService';
import { haptics } from '@/lib/haptics';
import { supabase } from '@/integrations/supabase/client';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { generateRuleBasedSignal, type OHLCV } from '@/lib/technicalIndicators';
import { formatINR, formatMoneyINR, formatCashINR, getUsdToInrRate, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { calculateCharges } from '@/lib/tradingCharges';
import {
  calculateBracketOrder,
  getBracketErrorMessage,
  formatSignedINR,
} from '@/lib/bracketOrder';
import { aiErrorMessage } from '@/lib/aiErrors';

interface AiSlTpSuggestion {
  sl: number;
  tp: number;
  reasoning: string;
  signal: string;
  confidence: number;
}


interface Props {
  open: boolean;
  onClose: () => void;
  side: 'buy' | 'sell';
  symbol: string;
  yahooSymbol?: string;
  price: number;
  stockName: string;
}

function triggerHaptic() {
  // Subtle premium double-tick — no motor buzz on Android.
  try { haptics.success(); } catch {}
}

// Confetti particle component
function ConfettiCanvas({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = canvas.offsetWidth * 2;
    canvas.height = canvas.offsetHeight * 2;
    ctx.scale(2, 2);

    const colors = ['#22c55e', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];
    const particles: { x: number; y: number; vx: number; vy: number; size: number; color: string; rotation: number; rv: number; opacity: number }[] = [];

    for (let i = 0; i < 60; i++) {
      particles.push({
        x: canvas.offsetWidth / 2 + (Math.random() - 0.5) * 40,
        y: canvas.offsetHeight / 2,
        vx: (Math.random() - 0.5) * 8,
        vy: -Math.random() * 10 - 4,
        size: Math.random() * 5 + 3,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * 360,
        rv: (Math.random() - 0.5) * 10,
        opacity: 1,
      });
    }

    let frame = 0;
    const animate = () => {
      ctx.clearRect(0, 0, canvas.offsetWidth, canvas.offsetHeight);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.3;
        p.rotation += p.rv;
        p.opacity = Math.max(0, p.opacity - 0.012);
        if (p.opacity <= 0) continue;
        alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.globalAlpha = p.opacity;
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      }
      frame++;
      if (alive && frame < 200) requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }, [active]);

  if (!active) return null;
  return <canvas ref={canvasRef} className="absolute inset-0 z-[5] pointer-events-none w-full h-full" />;
}

type OrderMode = 'market' | 'limit' | 'bracket';
type ProductType = 'intraday' | 'delivery';

// Intraday blocks 20 % of notional (5× leverage) via the paper-trade
// RPC's app.tools_order_margin override. Keep this in sync with the
// stock_leverage value set in pt_market_buy_v2 / pt_market_sell_v2.
const INTRADAY_MARGIN_PCT = 0.2;
// Margin for shares sold short, the same as _short_rate in pt_market_sell.
const SHORT_MARGIN_PCT = 0.25;

export default function TradeBottomSheet({ open, onClose, side, symbol, yahooSymbol, price, stockName }: Props) {
  const { balance, positions, executeTrade, placeLimitBuyOrder, placeBracketOrder, loadFromDB, trades, watchlist, marketRegion, limitOrders } = useTradingStore(useShallow((s) => ({ balance: freeCash(s.balance, s.lockedBalance), positions: s.positions, executeTrade: s.executeTrade, placeLimitBuyOrder: s.placeLimitBuyOrder, placeBracketOrder: s.placeBracketOrder, loadFromDB: s.loadFromDB, trades: s.trades, watchlist: s.watchlist, marketRegion: s.marketRegion, limitOrders: s.limitOrders })));
  const { trades: cryptoTrades } = useCryptoStore(useShallow((s) => ({ trades: s.trades })));
  const { awardXP, unlockAchievement } = useGamificationContext();
  const { data: sipTransactions = [] } = useSipTransactions();
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<OrderMode>('market');
  const [product, setProduct] = useState<ProductType>('delivery');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const timeInForce = 'DAY' as const;
  const [allowMarketFallback, setAllowMarketFallback] = useState(false);
  const [infoOpen, setInfoOpen] = useState<null | 'validity' | 'fallback' | 'bracket'>(null);
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<AiSlTpSuggestion | null>(null);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm: handleCreditConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('AI SL/TP Suggest', 1);
  const aiKillSwitchOn = useFeatureEnabled('ai_global_kill');
  const tradingKillSwitchOn = useFeatureEnabled('paper_trading_kill');
  const aiEnabled = !aiKillSwitchOn;
  const tradingEnabled = !tradingKillSwitchOn;
  const activeCurrency = useActiveCurrency();
  const customMargin = useCustomMargin();
  

  const position = heldPosition(positions, symbol);
  // Subtract shares already reserved by pending/open SELL limit orders (incl. SL/TP legs)
  // so the user can't queue another sell for shares that are already queued.
  const reservedSellQty = limitOrders.reduce((acc, o) => {
    if (o.symbol !== symbol) return acc;
    if (o.side !== 'sell') return acc;
    if (o.status !== 'pending' && o.status !== 'open') return acc;
    return acc + (o.quantity || 0);
  }, 0);
  const heldQty = Math.max(0, (position?.quantity || 0) - reservedSellQty);
  const inputYahooSymbol = yahooSymbol || watchlist.find(w => w.symbol === symbol)?.yahooSymbol || position?.yahooSymbol;
  const isUsStockInput = inputYahooSymbol ? !isIndianYahooSymbol(inputYahooSymbol) : marketRegion === 'US';
  const toInternalPrice = useCallback((value: number) => (
    activeCurrency === 'USD' ? value * getCachedUsdToInrRate() : value
  ), [activeCurrency]);

  // Hide bottom nav while the sheet is open so the Confirm button isn't covered.
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [open]);

  const fetchAiSuggestion = useCallback(async () => {
    if (!aiEnabled) {
      toast.error('AI features are temporarily disabled.');
      return false;
    }
    if (aiSuggesting || !price) return;
    setAiSuggesting(true);
    haptics.light();
    try {
      const resolvedYahoo = yahooSymbol || (isIndianYahooSymbol(`${symbol}.NS`) ? `${symbol}.NS` : symbol);
      const isIndian = isIndianYahooSymbol(resolvedYahoo);
      const effectiveRegion: 'IN' | 'US' = isIndian ? 'IN' : 'US';
      const pairLabel = isIndian ? resolvedYahoo : symbol;
      const data = await fetchYahooFinanceData(symbol, '1d', false, effectiveRegion);
      if (!data.candles || data.candles.length < 30) throw new Error('Insufficient data');
      const candles: OHLCV[] = data.candles.map(c => ({
        time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
      }));
      const ruleSignal = generateRuleBasedSignal(candles);

      {
        const { gateAi } = await import('@/lib/aiGate');
        if (!gateAi('AI Insight')) return;
      }
      const { data: aiData, error: fnError } = await supabase.functions.invoke('ai-analysis', {
        body: {
          indicators: ruleSignal.indicators,
          pair: pairLabel,
          timeframe: '1d',
          ruleSignal: { signal: ruleSignal.signal, confidence: ruleSignal.confidence, reasons: ruleSignal.reasons },
        },
      });
      if (fnError) throw fnError;

      const aiSupport = aiData?.aiSignal?.stopLoss;
      const aiResistance = aiData?.aiSignal?.targetPrice;
      const riskMetrics = ruleSignal.riskMetrics;

      let sl = aiSupport || riskMetrics?.suggestedStopLoss || 0;
      let tp = aiResistance || riskMetrics?.suggestedTakeProfit || 0;

      // Convert USD levels to INR for non-Indian stocks
      if (!isIndian && (sl > 0 || tp > 0)) {
        const liveRate = await getUsdToInrRate();
        if (sl > 0) sl = sl * liveRate;
        if (tp > 0) tp = tp * liveRate;
      }

      if (sl <= 0 && tp <= 0) throw new Error('No levels found');

      // Fallback if only one level found
      if (sl <= 0) sl = price * 0.97;
      if (tp <= 0) tp = price * 1.05;

      setAiSuggestion({
        sl,
        tp,
        reasoning: aiData?.ensembleSignal?.reasoning || aiData?.aiSignal?.reasoning || 'Based on technical indicator analysis',
        signal: aiData?.ensembleSignal?.detailedSignal || aiData?.aiSignal?.signal || 'mixed_indicators',
        confidence: aiData?.ensembleSignal?.confidence || aiData?.aiSignal?.confidence || 0.5,
      });
      haptics.success();
    } catch (e) {
      console.error('AI SL/TP suggestion error:', e);
      toast.error(await aiErrorMessage(e, 'Could not get AI suggestion. Try again.'));
    } finally {
      setAiSuggesting(false);
    }
  }, [aiEnabled, symbol, yahooSymbol, price, aiSuggesting]);

  const handleAiSuggest = useCallback(() => {
    gateWithAd(fetchAiSuggestion);
  }, [gateWithAd, fetchAiSuggestion]);

  const applyAiSuggestion = useCallback(() => {
    if (!aiSuggestion) return;
    setStopLossPrice(aiSuggestion.sl.toFixed(2));
    setTargetPrice(aiSuggestion.tp.toFixed(2));
    setAiSuggestion(null);
    haptics.light();
    toast.success('AI levels applied');
  }, [aiSuggestion]);

  const dismissAiSuggestion = useCallback(() => {
    setAiSuggestion(null);
  }, []);
  const qty = Number(quantity) || 0;
  const isBuy = side === 'buy';
  const limitInputValue = Number(limitPrice) || 0;
  const slInputValue = Number(stopLossPrice) || 0;
  const tpInputValue = Number(targetPrice) || 0;
  const limitPriceValue = toInternalPrice(limitInputValue);
  const slValue = toInternalPrice(slInputValue);
  const tpValue = toInternalPrice(tpInputValue);
  const orderPrice = orderType === 'limit' ? limitPriceValue || price : price;
  const total = orderPrice * qty;

  const bracketCalc = useMemo(() => calculateBracketOrder(price, slValue, tpValue), [price, slValue, tpValue]);
  const bracketValid = orderType !== 'bracket' || (bracketCalc.validSL && bracketCalc.validTP);

  const bracketTotal = price * qty;

  // Intraday blocks 20 % of notional (5× leverage) via the server override;
  // delivery stays at 100 %. Short-sells (sell qty > held) are allowed only
  // for intraday — delivery cash segment can't short on real exchanges.
  // A buy closes an open short first; those shares cost nothing, they bring their profit or loss.
  const cover = shortCover(positions, symbol, isBuy && orderType === 'market' ? qty : 0, orderPrice);
  // Selling shares the user holds needs no margin, only the shares beyond them open a short.
  const shortQty = !isBuy && product === 'intraday' && orderType === 'market' ? Math.max(0, qty - heldQty) : 0;
  // Delivery can use the leverage from Custom margin; the server applies the same rule.
  const rule = stockRule(customMargin.applied, isUsStockInput);
  const leveraged = isBuy && product === 'delivery' && orderType !== 'bracket' && rule.leverage > 1;
  const pledge = leveraged && qty > cover.qty ? rule.pledge : 0;
  const marginRequired = isBuy
    ? (total - cover.qty * orderPrice) * (product === 'intraday' ? INTRADAY_MARGIN_PCT : 1 / rule.leverage) + pledge
    : shortQty * orderPrice * SHORT_MARGIN_PCT;
  const enoughForBuy = cover.qty === qty || marginRequired - cover.pnl <= balance + cover.margin;
  const canExecute = (() => {
    if (!tradingEnabled) return false;
    if (orderType === 'bracket') {
      return qty > 0 && price > 0 && bracketValid && heldQty > 0 && qty <= heldQty;
    }
    if (qty <= 0 || price <= 0) return false;
    if (isBuy) return orderPrice > 0 && enoughForBuy;
    // Sell path
    if (product === 'intraday') return marginRequired <= balance; // short-sell allowed
    return heldQty > 0 && qty <= heldQty;
  })();

  // Market orders are allowed for guests (on-device); only the
  // server-only order types (limit, bracket) still prompt sign-in.
  const isServerOnlyOrder = orderType === 'limit' || orderType === 'bracket';
  const errorMsg = qty > 0 ? (
    isGuestMode() && isServerOnlyOrder ? 'Sign in to place this order'
      : !tradingEnabled ? 'Paper trading is temporarily disabled'
      : price <= 0 ? 'Getting the latest price…'
      : orderType === 'bracket' && !bracketValid && slValue > 0 && tpValue > 0
      ? getBracketErrorMessage(bracketCalc.validSL, bracketCalc.validTP)
      : orderType === 'bracket' && heldQty === 0 ? 'No shares to sell'
      : orderType === 'bracket' && qty > heldQty ? `Max ${heldQty} shares available`
      : orderType === 'limit' && limitPriceValue <= 0 ? 'Enter a valid limit price'
      : isBuy && !enoughForBuy ? 'Insufficient margin'
      : !isBuy && product === 'delivery' && heldQty === 0 ? 'No shares to sell (switch to Intraday to short)'
      : !isBuy && product === 'delivery' && qty > heldQty ? `Max ${heldQty} shares for delivery`
      : !isBuy && product === 'intraday' && marginRequired > balance ? 'Insufficient margin for short'
      : null
  ) : null;

  const slPnl = orderType === 'bracket' && slValue > 0 && price > 0 ? bracketCalc.slPnL * qty : 0;
  const tpPnl = orderType === 'bracket' && tpValue > 0 && price > 0 ? bracketCalc.tpPnL * qty : 0;
  const availableOrderTypes: OrderMode[] = isBuy ? ['market', 'limit'] : ['market', 'bracket'];

  // Fields start blank in bracket mode — user fills manually or uses AI Suggest

  useEffect(() => {
    if (open) {
      haptics.prepare();
      setQuantity('1');
      setOrderType('market');
      setProduct('delivery');
      setLimitPrice('');
      setStopLossPrice('');
      setTargetPrice('');
      // timeInForce is always DAY
      setAllowMarketFallback(false);
      setProcessing(false);
      setSuccess(false);
      loadFromDB();
    }
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
    // Guests can place market orders locally; only limit + bracket
    // require sign-in (server-only features).
    if (isGuestMode() && isServerOnlyOrder) {
      toast.error('Sign in to place this order');
      promptAuth('Paper Trading', 'Sign in to place limit or bracket orders — market orders work for guests.');
      return;
    }
    if (!tradingEnabled) {
      toast.error('Paper trading is temporarily disabled.');
      return;
    }
    if (!canExecute || processing) return;
    setProcessing(true);
    try {
      const wlItem = watchlist.find(w => w.symbol === symbol);
      const positionItem = positions.find(p => p.symbol === symbol);
      const resolvedYahoo = yahooSymbol || wlItem?.yahooSymbol || positionItem?.yahooSymbol;

      // Bracket order
      if (orderType === 'bracket') {
        const placed = await placeBracketOrder(
          symbol, resolvedYahoo, stockName || symbol,
          price, qty, slValue, tpValue
        );
        if (!placed) {
          toast.error('Bracket order failed. Check inputs.');
          setProcessing(false);
          return;
        }
        setSuccess(true);
        triggerHaptic();
        toast.success('Bracket order placed — SL & TP are now active!');
        awardXP('TRADE_EXECUTED');
        trackActionForAd("order");
        setTimeout(() => { onClose(); }, 1800);
        return;
      }

       // Limit order (buy only)
       if (orderType === 'limit' && isBuy) {
         bumpCounter('limit_orders_placed');
         const placed = await placeLimitBuyOrder(symbol, resolvedYahoo, stockName || symbol, limitPriceValue, qty, { timeInForce, allowMarketFallback });
         if (!placed) {
           toast.error('Limit order was not placed. Please check balance or price.');
           setProcessing(false);
           return;
         }
         triggerHaptic();
         toast.success('Limit order placed successfully.');
         setTimeout(() => { onClose(); }, 500);
         return;
       }
      
      // Market order
      const executed = await executeTrade(symbol, side, price, qty, resolvedYahoo, product);
      if (!executed) {
        toast.error('Order was not executed. Please check balance or quantity.');
        setProcessing(false);
        return;
      }
      setSuccess(true);
      triggerHaptic();
      const outcome = useTradingStore.getState().lastTradeOutcome;
      if (outcome?.queued) {
        const verb = isBuy ? 'Buy' : 'Sell';
        const msg = outcome.reason === 'holiday'
          ? `${verb} order queued — market closed for holiday. Will execute on next trading day.`
          : outcome.reason === 'weekend'
            ? `${verb} order queued — markets closed for the weekend. Will execute when they reopen.`
            : `${verb} order queued — will execute when market opens.`;
        toast.success(msg);
      } else {
        toast.success(`${isBuy ? 'Buy' : 'Sell'} order executed`);
      }

      awardXP('TRADE_EXECUTED');
      const tradeCount = trades.length + cryptoTrades.length + sipTransactions.length + 1;
      if (tradeCount === 1) unlockAchievement('first_trade');
      if (tradeCount >= 10) unlockAchievement('trades_10');
      if (tradeCount >= 50) unlockAchievement('trades_50');
      if (tradeCount >= 100) unlockAchievement('trades_100');

      trackActionForAd("order");
      try { (await import('@/lib/rateUsPrompt')).maybePromptRateUs(); } catch {}
      setTimeout(() => { onClose(); }, 1800);
    } catch (err: any) {
      toast.error(err?.message || 'Order failed. Try again.');
      setProcessing(false);
    }
  };

  const quickQty = isBuy
    ? [1, 5, 10, 25]
    : [Math.floor(heldQty * 0.25), Math.floor(heldQty * 0.5), Math.floor(heldQty * 0.75), heldQty].filter(v => v > 0);

  return (
    // `data-native-ad-blocker` hides any native AdMob overlay (which lives
    // ABOVE the WebView and cannot be covered by CSS) while this sheet is open.
    <div data-native-ad-blocker className="fixed inset-0 z-[200] flex items-end justify-center">
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-t-3xl bg-card border-t border-border/30 safe-area-bottom animate-in slide-in-from-bottom-4 duration-300 overflow-hidden max-h-[90dvh] overflow-y-auto">
        {/* Confetti */}
        <ConfettiCanvas active={success} />

        {/* Success overlay */}
        {success && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-t-3xl bg-card/95 backdrop-blur-sm animate-in fade-in duration-300">
            <div className={`w-20 h-20 rounded-full flex items-center justify-center mb-4 animate-in zoom-in-50 duration-500 ${orderType === 'bracket' ? 'bg-accent/10' : isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              <CheckCircle2 className={`w-10 h-10 ${orderType === 'bracket' ? 'text-primary' : isBuy ? 'text-gain' : 'text-loss'}`} />
            </div>
            <p className="text-xl font-bold text-foreground animate-in fade-in slide-in-from-bottom-2 duration-500">
              {orderType === 'bracket' ? 'Bracket Order Placed!' : 'Order Executed!'}
            </p>
            <p className="text-sm text-muted-foreground mt-1.5 animate-in fade-in slide-in-from-bottom-2 duration-700">
              {orderType === 'bracket'
                ? `${qty} ${symbol} with SL & TP active`
                : `${qty} ${symbol} ${isBuy ? 'bought' : 'sold'} at ${formatINR(price)}`}
            </p>
            <div className="flex items-center gap-1 mt-3 text-xs text-muted-foreground/40 animate-in fade-in duration-1000">
              <Sparkles className="w-3 h-3" />
              Portfolio updated
            </div>
          </div>
        )}

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
              orderType === 'bracket' ? 'bg-accent/10' : isBuy ? 'bg-gain/10' : 'bg-loss/10'
            }`}>
              {orderType === 'bracket'
                ? <Shield className="w-4 h-4 text-primary" />
                : isBuy ? <TrendingUp className="w-4 h-4 text-gain" /> : <TrendingDown className="w-4 h-4 text-loss" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                {orderType === 'bracket' ? 'Bracket Order' : isBuy ? 'Buy' : 'Sell'} {symbol}
              </h2>
              <p className="text-[10px] text-muted-foreground/50">{stockName}</p>
            </div>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-2 rounded-full hover:bg-muted/30 transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {/* Price */}
          <div className="flex items-center justify-between rounded-xl bg-muted/20 px-4 py-3">
            <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">
              {orderType === 'bracket' ? 'Entry Price' : 'Market Price'}
            </span>
            <span className="font-mono text-lg font-bold text-foreground">
              {price > 0 ? formatINR(price) : '…'}
            </span>
          </div>


          {/* Order type selector - Buy: market+limit, Sell: market+SL+TP */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/10 p-1">
            {availableOrderTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setOrderType(type)}
                className={`rounded-lg py-2 text-[11px] font-bold capitalize transition-all ${
                  orderType === type
                    ? type === 'bracket' ? 'bg-accent/20 text-accent-foreground' : 'bg-primary/15 text-primary'
                    : 'text-muted-foreground/60 hover:bg-muted/20'
                }`}
              >
                {type === 'bracket' ? 'Stop Loss + Target Profit' : type}
              </button>
            ))}
          </div>

          {/* Product selector — Delivery (full price) vs Intraday (20% margin,
              auto square-off by 3:15 PM). Bracket is delivery-only (SL/TP
              legs persist). */}
          {orderType !== 'bracket' && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/10 p-1">
              {(['delivery', 'intraday'] as ProductType[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProduct(p)}
                  className={`rounded-lg py-2 text-[11px] font-bold transition-all ${
                    product === p
                      ? p === 'intraday' ? 'bg-accent/20 text-accent-foreground' : 'bg-primary/15 text-primary'
                      : 'text-muted-foreground/60 hover:bg-muted/20'
                  }`}
                  aria-pressed={product === p}
                >
                  {p === 'intraday' ? 'Intraday · 5×' : 'Delivery'}
                </button>
              ))}
            </div>
          )}

          {/* Limit price (limit mode) */}
          {orderType === 'limit' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Limit Price</label>
                <input aria-label="Limit price"
                  type="number" min="0" step="0.01" value={limitPrice}
                  onChange={e => setLimitPrice(e.target.value)}
                  placeholder={isBuy ? "Buy only at or below" : "Sell only at or above"}
                  className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                />
              </div>

               {/* Time-in-Force: always DAY for paper trading */}

              {/* Market fallback toggle */}
              <div className={`w-full rounded-xl border px-3 py-2.5 transition-all ${
                allowMarketFallback ? 'border-warning/30 bg-warning/5' : 'border-border/20 bg-muted/10'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setAllowMarketFallback((v) => !v)}
                    className="flex-1 flex items-center justify-between text-left">
                    <p className="text-[11px] font-bold text-foreground">Fill at market if limit not hit</p>
                    <div className={`relative h-5 w-9 rounded-full transition-colors flex-shrink-0 ${allowMarketFallback ? 'bg-warning/70' : 'bg-muted/40'}`}>
                      <div className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${allowMarketFallback ? 'translate-x-4' : 'translate-x-0.5'}`} />
                    </div>
                  </button>
                  <button aria-label="About filling at market price" type="button" onClick={() => setInfoOpen('fallback')}
                    className="w-5 h-5 rounded-full flex items-center justify-center text-muted-foreground/60 hover:text-primary hover:bg-primary/10 transition-colors flex-shrink-0">
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

           {/* SL/TP inputs (bracket mode) */}
          {orderType === 'bracket' && (
            <div className="space-y-3">
              {/* Header */}
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">
                  Stop Loss & Target Profit
                </span>
                <button aria-label="About stop-loss and target" type="button" onClick={() => setInfoOpen('bracket')}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-muted-foreground/60 hover:text-primary hover:bg-primary/10 transition-colors">
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* AI Suggest CTA */}
              <button
                type="button"
                onClick={handleAiSuggest}
                disabled={aiSuggesting || !aiEnabled}
                className="group relative w-full flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-[12px] overflow-hidden transition-all active:scale-[0.97] disabled:opacity-50"
                style={{
                  background: 'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(199 89% 55%) 50%, hsl(263 70% 60%) 100%)',
                  border: '1px solid hsl(0 0% 100% / 0.18)',
                  boxShadow: '0 8px 24px -6px hsl(var(--primary) / 0.5), inset 0 1px 0 0 hsl(0 0% 100% / 0.2)',
                }}
              >
                <span
                  className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-out"
                  style={{ background: 'linear-gradient(110deg, transparent 30%, hsl(0 0% 100% / 0.3) 50%, transparent 70%)' }}
                />
                {!aiEnabled ? (
                  <><Brain className="relative w-4 h-4 text-white/80" /> <span className="relative text-white">AI Disabled</span></>
                ) : aiSuggesting ? (
                  <><Loader2 className="relative w-4 h-4 animate-spin text-white" /> <span className="relative text-white">Analyzing...</span></>
                ) : (
                  <><Brain className="relative w-4 h-4 text-white drop-shadow-[0_0_6px_hsl(0_0%_100%/0.5)]" /> <span className="relative text-white tracking-tight">AI Suggest SL & TP</span></>
                )}
              </button>

              {/* Stop Loss */}
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-loss/70" />
                  <label className="text-[10px] text-loss/70 uppercase tracking-wider font-semibold">Stop Loss</label>
                </div>
                <input aria-label="Stop-loss price"
                  type="number" min="0" step="0.01" value={stopLossPrice}
                  onChange={e => setStopLossPrice(e.target.value)}
                  placeholder="Exit if price falls to..."
                  className="w-full bg-loss/5 rounded-xl px-4 py-3 font-mono text-base font-bold text-foreground border border-loss/15 focus:outline-none focus:ring-2 focus:ring-loss/20 transition-all"
                />
                {slValue > 0 && price > 0 && (
                  <div className="flex items-center justify-between px-1">
                    <span className={`text-[10px] ${bracketValid ? 'text-muted-foreground/40' : 'text-loss/60'}`}>
                      {bracketCalc.slLabel}
                    </span>
                    <span className={`text-[10px] font-mono font-bold ${slPnl < 0 ? 'text-loss' : 'text-gain'}`}>
                      {formatSignedINR(slPnl)}
                    </span>
                  </div>
                )}
              </div>

              {/* Target Profit */}
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-gain/70" />
                  <label className="text-[10px] text-gain/70 uppercase tracking-wider font-semibold">Target Profit</label>
                </div>
                <input aria-label="Target price"
                  type="number" min="0" step="0.01" value={targetPrice}
                  onChange={e => setTargetPrice(e.target.value)}
                  placeholder="Exit if price rises to..."
                  className="w-full bg-gain/5 rounded-xl px-4 py-3 font-mono text-base font-bold text-foreground border border-gain/15 focus:outline-none focus:ring-2 focus:ring-gain/20 transition-all"
                />
                {tpValue > 0 && price > 0 && (
                  <div className="flex items-center justify-between px-1">
                    <span className={`text-[10px] ${bracketValid ? 'text-muted-foreground/40' : 'text-loss/60'}`}>
                      {bracketCalc.tpLabel}
                    </span>
                    <span className={`text-[10px] font-mono font-bold ${tpPnl > 0 ? 'text-gain' : 'text-loss'}`}>
                      {formatSignedINR(tpPnl)}
                    </span>
                  </div>
                )}
              </div>

              {/* Risk:Reward */}
              {bracketCalc.risk > 0 && (
                <div className="flex items-center justify-between rounded-xl bg-muted/10 px-4 py-2.5">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Risk : Reward</span>
                  <span className={`text-sm font-mono font-bold ${bracketCalc.reward / bracketCalc.risk >= 2 ? 'text-gain' : bracketCalc.reward / bracketCalc.risk >= 1 ? 'text-warning' : 'text-loss'}`}>
                    {bracketCalc.riskReward}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Quantity */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Quantity</label>
              {!isBuy && orderType !== 'bracket' && heldQty > 0 && (
                <span className="text-[10px] text-muted-foreground/40 font-mono">Held: {heldQty}</span>
              )}
            </div>
            <input aria-label="Quantity"
              type="number" min="1" step="1" value={quantity}
              onChange={e => setQuantity(e.target.value)}
              className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              autoFocus
            />
            {quickQty.length > 0 && (
              <div className="flex gap-2">
                {quickQty.map((q, i) => (
                  <button key={i} onClick={() => setQuantity(String(q))}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
                      Number(quantity) === q
                        ? 'border-primary/30 bg-primary/10 text-primary'
                        : 'border-border/20 text-muted-foreground/50 hover:bg-muted/20'
                    }`}>
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Summary */}
          {(() => {
            const isUS = !isIndianYahooSymbol(yahooSymbol || `${symbol}.NS`);
            const notional = orderType === 'bracket' ? bracketTotal : total;
            const charges = calculateCharges({
              market: isUS ? 'us_stock' : 'in_stock',
              notional,
              mode: 'regular',
              side: isBuy ? 'buy' : 'sell',
              product,
            });
            // For intraday the cash moved is the margin block (20 % of
            // notional), not the full price. Delivery stays at full notional.
            // Charges are still on full turnover either way — that's how real
            // brokers bill it.
            const onMargin = leveraged || (product === 'intraday' && orderType !== 'bracket' && (isBuy || shortQty > 0));
            const cashMoved = onMargin
              ? marginRequired
              : notional - cover.qty * orderPrice;
            const totalDebit = isBuy || orderType === 'bracket'
              ? cashMoved + charges.total - cover.pnl
              : onMargin ? cashMoved + charges.total : cashMoved - charges.total;
            return (
              <div className="space-y-2 rounded-xl bg-muted/10 p-4">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground/50">
                    {orderType === 'bracket' ? 'Entry Value' : 'Order Value'}
                  </span>
                  <span className="font-mono font-bold text-foreground">{formatINR(notional)}</span>
                </div>
                {cover.qty > 0 && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground">Closes your short of {cover.qty}</span>
                    <span className={`font-mono ${cover.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>{cover.pnl >= 0 ? '+' : ''}{formatINR(cover.pnl)}</span>
                  </div>
                )}
                {onMargin && qty > cover.qty && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground/50">{leveraged ? `Your cash at ${rule.leverage}×${pledge ? ' and pledge charge' : ''}` : `Margin required · ${isBuy ? 20 : 25} %`}</span>
                    <span className="font-mono text-accent-foreground">{formatINR(marginRequired)}</span>
                  </div>
                )}
                {qty > 0 && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground/50">Est. Charges</span>
                    <span className="font-mono text-muted-foreground/70">{formatINR(charges.total)}</span>
                  </div>
                )}
                {qty > 0 && (
                  <div className="flex justify-between text-xs pt-1 border-t border-border/10">
                    <span className="text-muted-foreground/60 font-semibold">
                      {cover.qty > 0 ? (totalDebit >= 0 ? 'Total Debit' : 'Net Credit') : leveraged ? 'Total Debit' : onMargin ? 'Margin blocked' : (isBuy || orderType === 'bracket' ? 'Total Debit' : 'Net Credit')}
                    </span>
                    <span className={`font-mono font-bold ${cover.qty > 0 ? (totalDebit >= 0 ? 'text-loss/80' : 'text-gain') : onMargin ? 'text-accent-foreground' : (isBuy || orderType === 'bracket' ? 'text-loss/80' : 'text-gain')}`}>
                      {formatINR(cover.qty > 0 ? Math.abs(totalDebit) : totalDebit)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground/50">Available Balance</span>
                  <span className="font-mono text-muted-foreground/70">{formatCashINR(balance)}</span>
                </div>
                {(isBuy || orderType === 'bracket') && qty > 0 && (
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground/50">Balance After</span>
                    <span className={`font-mono font-semibold ${totalDebit > balance + cover.margin ? 'text-loss' : 'text-foreground/70'}`}>
                      {formatCashINR(balance + cover.margin - totalDebit)}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Error */}
          {errorMsg && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-loss/5 border border-loss/10">
              <AlertCircle className="w-3.5 h-3.5 text-loss flex-shrink-0" />
              <span className="text-[11px] text-loss font-medium">{errorMsg}</span>
            </div>
          )}

          {/* CTA */}
          <button
            onClick={handleConfirm}
            disabled={!canExecute || processing}
            className={`w-full py-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.97] disabled:opacity-30 disabled:cursor-not-allowed ${
              orderType === 'bracket'
                ? 'bg-gradient-to-r from-gain to-primary text-white shadow-lg shadow-primary/20'
                : isBuy
                  ? 'bg-gradient-to-r from-gain to-emerald-500 text-white shadow-lg shadow-gain/20'
                  : 'bg-gradient-to-r from-loss to-rose-500 text-white shadow-lg shadow-loss/20'
            }`}
          >
            {processing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                {orderType === 'bracket'
                  ? <><Shield className="w-4 h-4" /> Place Bracket Order</>
                  : isBuy
                     ? <><TrendingUp className="w-4 h-4" /> {orderType === 'limit' ? 'Place Limit Order' : 'Confirm Buy'}</>
                     : <><TrendingDown className="w-4 h-4" /> {orderType === 'limit' ? 'Place Limit Order' : 'Confirm Sell'}</>}
              </>
            )}
          </button>

          <p className="text-[10px] text-center text-muted-foreground/30">
            Virtual trading only · No real money involved
          </p>
        </div>
      </div>

      {/* Info popup */}
      {infoOpen && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center p-5 bg-background/70 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setInfoOpen(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border/30 bg-card p-5 shadow-xl animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {infoOpen === 'validity' ? (
              <>
                <h3 className="text-sm font-bold text-foreground mb-3">Order validity</h3>
                <div className="space-y-3 text-[12px] leading-relaxed text-muted-foreground">
                  <div>
                    <p className="font-bold text-foreground">Day order</p>
                    <p>Waits patiently for your limit price. If the market never reaches it before close, the order is automatically cancelled.</p>
                  </div>
                </div>
              </>
            ) : infoOpen === 'fallback' ? (
              <>
                <h3 className="text-sm font-bold text-foreground mb-3">Fill at market if limit not hit</h3>
                <div className="space-y-2 text-[12px] leading-relaxed text-muted-foreground">
                  <p>A safety net for when your limit price isn't reached.</p>
                  <p><span className="font-bold text-foreground">If OFF:</span> Order is cancelled and nothing is bought/sold.</p>
                  <p><span className="font-bold text-foreground">If ON:</span> Instead of cancelling, the order fills at the current market price.</p>
                  <p className="text-warning text-[11px]">⚠️ Market price may differ from your limit.</p>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-bold text-foreground mb-3">Bracket Order (SL + TP)</h3>
                <div className="space-y-2 text-[12px] leading-relaxed text-muted-foreground">
                  <p>A bracket order buys at market price and simultaneously places two exit orders:</p>
                  <div>
                    <p className="font-bold text-loss">Stop Loss (SL)</p>
                    <p>Automatically sells if the price drops to your SL level, limiting your loss.</p>
                  </div>
                  <div>
                    <p className="font-bold text-gain">Target Profit (TP)</p>
                    <p>Automatically sells if the price rises to your target, locking in profit.</p>
                  </div>
                  <p className="text-muted-foreground/80">Whichever triggers first executes — the other is automatically cancelled. Works even when the app is closed!</p>
                </div>
              </>
            )}
            <button type="button" onClick={() => setInfoOpen(null)}
              className="mt-4 w-full py-2.5 rounded-xl bg-primary/15 text-primary text-sm font-bold hover:bg-primary/25 transition-colors">
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Credit confirm popup */}
      <CreditConfirmPopup
        open={showConfirmPopup}
        onClose={dismissConfirm}
        onConfirm={handleCreditConfirm}
        credits={credits}
        cost={creditCost}
        featureName="AI SL/TP Suggest"
      />

      {/* Low credits popup */}
      <LowCreditsPopup
        open={showLowCreditsPopup}
        onClose={dismissPopup}
        onWatchAd={handleWatchAd}
        credits={credits}
        needed={creditCost}
      />

      {/* AI Suggestion Preview Popup */}
      {aiSuggestion && (
        <div
          className="fixed inset-0 z-[10001] flex items-end sm:items-center justify-center p-4 bg-background/70 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={dismissAiSuggestion}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-primary/20 bg-card p-5 shadow-2xl animate-in slide-in-from-bottom-4 duration-300 space-y-4"
            onClick={(e) => e.stopPropagation()}
            style={{ boxShadow: '0 8px 40px -12px hsl(var(--primary) / 0.25)' }}
          >
            {/* Header */}
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
                <Brain className="w-5 h-5 text-primary" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">AI Suggested Levels</h3>
                <p className="text-[10px] text-muted-foreground/60">
                  {Math.round(aiSuggestion.confidence * 100)}% confidence · {aiSuggestion.signal.replace(/_/g, ' ')}
                </p>
              </div>
            </div>

            {/* SL / TP Preview */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-loss/15 bg-loss/5 space-y-1">
                <div className="flex items-center gap-1">
                  <Shield className="w-3 h-3 text-loss" />
                  <span className="text-[10px] text-loss/70 font-semibold uppercase">Stop Loss</span>
                </div>
                <div className="font-mono text-[15px] font-bold text-loss">
                  {formatMoneyINR(aiSuggestion.sl, { decimals: 2 })}
                </div>
                <span className="text-[10px] text-muted-foreground/50">
                  {Math.abs((1 - aiSuggestion.sl / price) * 100).toFixed(1)}% from entry
                </span>
              </div>
              <div className="p-3 rounded-xl border border-gain/15 bg-gain/5 space-y-1">
                <div className="flex items-center gap-1">
                  <Target className="w-3 h-3 text-gain" />
                  <span className="text-[10px] text-gain/70 font-semibold uppercase">Target Profit</span>
                </div>
                <div className="font-mono text-[15px] font-bold text-gain">
                  {formatMoneyINR(aiSuggestion.tp, { decimals: 2 })}
                </div>
                <span className="text-[10px] text-muted-foreground/50">
                  {Math.abs((aiSuggestion.tp / price - 1) * 100).toFixed(1)}% from entry
                </span>
              </div>
            </div>

            {/* Reasoning */}
            <p className="text-[11px] text-muted-foreground/70 leading-relaxed line-clamp-3">
              {aiSuggestion.reasoning}
            </p>

            {/* Actions */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={dismissAiSuggestion}
                className="flex-1 py-3 rounded-xl border border-border/30 text-muted-foreground text-sm font-bold hover:bg-muted/10 transition-colors"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={applyAiSuggestion}
                className="flex-1 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:bg-primary/90 active:scale-[0.97] transition-all"
              >
                Apply Levels
              </button>
            </div>

            <p className="text-[10px] text-center text-muted-foreground/40">
              AI Insight · Not financial advice · Observational only
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
