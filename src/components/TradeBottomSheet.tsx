import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { X, TrendingUp, TrendingDown, AlertCircle, CheckCircle2, Loader2, Sparkles, Info, Shield, Target, AlertTriangle, Brain } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useSipTransactions } from '@/hooks/useSipData';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { showRewardedInterstitialAfterExecution } from '@/lib/adService';
import { haptics } from '@/lib/haptics';
import { supabase } from '@/integrations/supabase/client';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { generateRuleBasedSignal, type OHLCV } from '@/lib/technicalIndicators';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import LowCreditsPopup from '@/components/LowCreditsPopup';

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
  try { haptics.heavy(); } catch {}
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

export default function TradeBottomSheet({ open, onClose, side, symbol, yahooSymbol, price, stockName }: Props) {
  const { balance, lockedBalance, positions, executeTrade, placeLimitBuyOrder, placeBracketOrder, loadFromDB, trades, watchlist, marketRegion } = useTradingStore();
  const { trades: cryptoTrades } = useCryptoStore();
  const { awardXP, unlockAchievement } = useGamificationContext();
  const { data: sipTransactions = [] } = useSipTransactions();
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<OrderMode>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [timeInForce, setTimeInForce] = useState<'DAY' | 'IOC'>('DAY');
  const [allowMarketFallback, setAllowMarketFallback] = useState(false);
  const [infoOpen, setInfoOpen] = useState<null | 'validity' | 'fallback' | 'bracket'>(null);
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<AiSlTpSuggestion | null>(null);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm: handleCreditConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('AI SL/TP Suggest', 1);

  const position = positions.find(p => p.symbol === symbol);
  const heldQty = position?.quantity || 0;

  const fetchAiSuggestion = useCallback(async () => {
    if (aiSuggesting || !price) return;
    setAiSuggesting(true);
    haptics.light();
    try {
      const pairLabel = marketRegion === 'US' ? symbol : `${symbol}.NS`;
      const data = await fetchYahooFinanceData(symbol, '1d', false, marketRegion);
      if (!data.candles || data.candles.length < 30) throw new Error('Insufficient data');
      const candles: OHLCV[] = data.candles.map(c => ({
        time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
      }));
      const ruleSignal = generateRuleBasedSignal(candles);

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

      // For buy: SL = support (below), TP = resistance (above)
      // For sell (short): SL = resistance (above), TP = support (below)
      let sl = side === 'buy'
        ? (aiSupport || riskMetrics?.suggestedStopLoss || 0)
        : (aiResistance || riskMetrics?.suggestedTakeProfit || 0);
      let tp = side === 'buy'
        ? (aiResistance || riskMetrics?.suggestedTakeProfit || 0)
        : (aiSupport || riskMetrics?.suggestedStopLoss || 0);

      if (marketRegion === 'US' && (sl > 0 || tp > 0) && price > 0) {
        const rawUsdPrice = ruleSignal.indicators.price;
        if (rawUsdPrice > 0) {
          const conversionRate = price / rawUsdPrice;
          if (sl > 0) sl = sl * conversionRate;
          if (tp > 0) tp = tp * conversionRate;
        }
      }

      if (sl <= 0 && tp <= 0) throw new Error('No levels found');

      // Fallback if only one level found
      if (sl <= 0) sl = side === 'buy' ? price * 0.97 : price * 1.03;
      if (tp <= 0) tp = side === 'buy' ? price * 1.05 : price * 0.95;

      setAiSuggestion({
        sl,
        tp,
        reasoning: aiData?.ensembleSignal?.reasoning || aiData?.aiSignal?.reasoning || 'Based on technical indicator analysis',
        signal: aiData?.ensembleSignal?.detailedSignal || aiData?.aiSignal?.signal || 'mixed_indicators',
        confidence: aiData?.ensembleSignal?.confidence || aiData?.aiSignal?.confidence || 0.5,
      });
      haptics.success();
    } catch (e: any) {
      console.error('AI SL/TP suggestion error:', e);
      toast.error('Could not get AI suggestion. Try again.');
    } finally {
      setAiSuggesting(false);
    }
  }, [symbol, price, marketRegion, aiSuggesting, side]);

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
  const limitPriceValue = Number(limitPrice) || 0;
  const slValue = Number(stopLossPrice) || 0;
  const tpValue = Number(targetPrice) || 0;
  const orderPrice = orderType === 'limit' ? limitPriceValue || price : price;
  const total = orderPrice * qty;

  // Bracket validation
  const bracketValid = useMemo(() => {
    if (orderType !== 'bracket') return true;
    if (!price || price <= 0 || !slValue || !tpValue) return false;
    // Buy: SL below entry, TP above. Sell (short): SL above entry, TP below.
    return isBuy
      ? slValue < price && tpValue > price
      : slValue > price && tpValue < price;
  }, [orderType, price, slValue, tpValue, isBuy]);

  const bracketTotal = price * qty;

  const canExecute = (() => {
    if (orderType === 'bracket') {
      return qty > 0 && price > 0 && bracketValid && bracketTotal <= balance;
    }
    return qty > 0 && price > 0 && (
      isBuy ? orderPrice > 0 && total <= balance : (heldQty > 0 && qty <= heldQty)
    );
  })();

  const errorMsg = qty > 0 ? (
    orderType === 'bracket' && !bracketValid && slValue > 0 && tpValue > 0
      ? (isBuy ? 'SL must be below entry, TP must be above' : 'SL must be above entry, TP must be below')
      : orderType === 'bracket' && bracketTotal > balance ? 'Insufficient balance'
      : orderType === 'limit' && limitPriceValue <= 0 ? 'Enter a valid limit price'
      : isBuy && total > balance ? 'Insufficient balance'
      : !isBuy && orderType !== 'bracket' && heldQty === 0 ? 'No shares to sell'
      : !isBuy && orderType !== 'bracket' && qty > heldQty ? `Max ${heldQty} shares available`
      : null
  ) : null;

  // P&L preview for bracket — side-explicit, never inferred from values
  // LONG: profit = price_move_up, loss = price_move_down
  // SHORT: profit = price_move_down, loss = price_move_up
  const slPnl = orderType === 'bracket' && slValue > 0 && price > 0
    ? (isBuy ? (slValue - price) : (price - slValue)) * qty : 0;
  const tpPnl = orderType === 'bracket' && tpValue > 0 && price > 0
    ? (isBuy ? (tpValue - price) : (price - tpValue)) * qty : 0;
  // Risk:reward uses absolute distances, independent of direction
  const bracketRisk = Math.abs(price - slValue);
  const bracketReward = Math.abs(tpValue - price);
  const riskReward = bracketRisk > 0 ? bracketReward / bracketRisk : 0;

  // Percentage distances — always positive, label set by side
  const slPercent = price > 0 && slValue > 0
    ? (isBuy ? (price - slValue) / price * 100 : (slValue - price) / price * 100) : 0;
  const tpPercent = price > 0 && tpValue > 0
    ? (isBuy ? (tpValue - price) / price * 100 : (price - tpValue) / price * 100) : 0;

  // Fields start blank in bracket mode — user fills manually or uses AI Suggest

  useEffect(() => {
    if (open) {
      setQuantity('1');
      setOrderType('market');
      setLimitPrice('');
      setStopLossPrice('');
      setTargetPrice('');
      setTimeInForce('DAY');
      setAllowMarketFallback(false);
      setProcessing(false);
      setSuccess(false);
      loadFromDB();
    }
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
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
          price, qty, slValue, tpValue, side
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
        showRewardedInterstitialAfterExecution(2500).catch(() => {});
        setTimeout(() => { onClose(); }, 1800);
        return;
      }

       // Limit order (buy only)
       if (orderType === 'limit' && isBuy) {
         const placed = await placeLimitBuyOrder(symbol, resolvedYahoo, stockName || symbol, limitPriceValue, qty, { timeInForce, allowMarketFallback });
         if (!placed) {
           toast.error('Limit order was not placed. Please check balance or price.');
           setProcessing(false);
           return;
         }
         toast.success('Limit order placed successfully.');
         setTimeout(() => { onClose(); }, 500);
         return;
       }
      
      // Market order
      const executed = await executeTrade(symbol, side, price, qty, resolvedYahoo);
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

      showRewardedInterstitialAfterExecution(2500).catch(() => {});
      setTimeout(() => { onClose(); }, 1800);
    } catch (err: any) {
      toast.error(err?.message || 'Order failed. Try again.');
      setProcessing(false);
    }
  };

  const quickQty = isBuy || orderType === 'bracket'
    ? [1, 5, 10, 25]
    : [Math.floor(heldQty * 0.25), Math.floor(heldQty * 0.5), Math.floor(heldQty * 0.75), heldQty].filter(v => v > 0);

  const formatINR = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center">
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
          <button onClick={onClose} className="p-2 rounded-full hover:bg-muted/30 transition-colors">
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
              {formatINR(price)}
            </span>
          </div>


          {/* Order type selector - Buy: market+limit, Sell: market+SL+TP */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/10 p-1">
            {(['market', 'limit', 'bracket'] as const).map((type) => (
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
                {type === 'bracket' ? 'SL+TP' : type}
              </button>
            ))}
          </div>

          {/* Limit price (limit mode) */}
          {orderType === 'limit' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Limit Price</label>
                <input
                  type="number" min="0" step="0.01" value={limitPrice}
                  onChange={e => setLimitPrice(e.target.value)}
                  placeholder={isBuy ? "Buy only at or below" : "Sell only at or above"}
                  className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                />
              </div>

              {/* Time-in-Force */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">How long should this order stay active?</label>
                  <button type="button" onClick={() => setInfoOpen('validity')}
                    className="w-5 h-5 rounded-full flex items-center justify-center text-muted-foreground/60 hover:text-primary hover:bg-primary/10 transition-colors">
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/10 p-1">
                  {([
                    { v: 'DAY', label: 'Day order', hint: 'Stays open until market close' },
                    { v: 'IOC', label: 'Instant', hint: 'Fill immediately or cancel' },
                  ] as const).map((t) => (
                    <button key={t.v} type="button" onClick={() => setTimeInForce(t.v)}
                      className={`rounded-lg py-2 px-1 text-center transition-all ${
                        timeInForce === t.v ? 'bg-primary/15 text-primary' : 'text-muted-foreground/60 hover:bg-muted/20'
                      }`}>
                      <div className="text-[11px] font-bold">{t.label}</div>
                      <div className="text-[9px] opacity-70 leading-tight">{t.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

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
                  <button type="button" onClick={() => setInfoOpen('fallback')}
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
                <button type="button" onClick={() => setInfoOpen('bracket')}
                  className="w-5 h-5 rounded-full flex items-center justify-center text-muted-foreground/60 hover:text-primary hover:bg-primary/10 transition-colors">
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* AI Suggest CTA */}
              <button
                type="button"
                onClick={handleAiSuggest}
                disabled={aiSuggesting}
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
                {aiSuggesting ? (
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
                <input
                  type="number" min="0" step="0.01" value={stopLossPrice}
                  onChange={e => setStopLossPrice(e.target.value)}
                  placeholder={isBuy ? "Exit if price falls to..." : "Exit if price rises to..."}
                  className="w-full bg-loss/5 rounded-xl px-4 py-3 font-mono text-base font-bold text-foreground border border-loss/15 focus:outline-none focus:ring-2 focus:ring-loss/20 transition-all"
                />
                {slValue > 0 && price > 0 && (
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[9px] text-muted-foreground/40">
                      {(isBuy
                        ? ((price - slValue) / price * 100).toFixed(1)
                        : ((slValue - price) / price * 100).toFixed(1)
                      )}% {isBuy ? 'below' : 'above'} entry
                    </span>
                    <span className="text-[9px] font-mono font-bold text-loss">
                      {formatINR(slPnl)}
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
                <input
                  type="number" min="0" step="0.01" value={targetPrice}
                  onChange={e => setTargetPrice(e.target.value)}
                  placeholder={isBuy ? "Exit if price rises to..." : "Exit if price drops to..."}
                  className="w-full bg-gain/5 rounded-xl px-4 py-3 font-mono text-base font-bold text-foreground border border-gain/15 focus:outline-none focus:ring-2 focus:ring-gain/20 transition-all"
                />
                {tpValue > 0 && price > 0 && (
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[9px] text-muted-foreground/40">
                      {(isBuy
                        ? ((tpValue - price) / price * 100).toFixed(1)
                        : ((price - tpValue) / price * 100).toFixed(1)
                      )}% {isBuy ? 'above' : 'below'} entry
                    </span>
                    <span className="text-[9px] font-mono font-bold text-gain">
                      +{formatINR(tpPnl)}
                    </span>
                  </div>
                )}
              </div>

              {/* Risk:Reward */}
              {riskReward > 0 && (
                <div className="flex items-center justify-between rounded-xl bg-muted/10 px-4 py-2.5">
                  <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Risk : Reward</span>
                  <span className={`text-sm font-mono font-bold ${riskReward >= 2 ? 'text-gain' : riskReward >= 1 ? 'text-warning' : 'text-loss'}`}>
                    1 : {riskReward.toFixed(1)}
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
            <input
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
          <div className="space-y-2 rounded-xl bg-muted/10 p-4">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground/50">
                {orderType === 'bracket' ? 'Entry Value' : 'Order Value'}
              </span>
              <span className="font-mono font-bold text-foreground">
                {formatINR(orderType === 'bracket' ? bracketTotal : total)}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground/50">Available Balance</span>
              <span className="font-mono text-muted-foreground/70">{formatINR(balance)}</span>
            </div>
            {(isBuy || orderType === 'bracket') && qty > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground/50">Balance After</span>
                <span className={`font-mono font-semibold ${(orderType === 'bracket' ? bracketTotal : total) > balance ? 'text-loss' : 'text-foreground/70'}`}>
                  {formatINR(balance - (orderType === 'bracket' ? bracketTotal : total))}
                </span>
              </div>
            )}
          </div>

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

          <p className="text-[9px] text-center text-muted-foreground/30">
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
                  <div>
                    <p className="font-bold text-foreground">Instant (IOC)</p>
                    <p>Immediate or Cancel. Tries to fill right now — if it can't, the order is cancelled.</p>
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
                  <span className="text-[9px] text-loss/70 font-semibold uppercase">Stop Loss</span>
                </div>
                <div className="font-mono text-[15px] font-bold text-loss">
                  ₹{aiSuggestion.sl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <span className="text-[9px] text-muted-foreground/50">
                  {Math.abs((1 - aiSuggestion.sl / price) * 100).toFixed(1)}% from entry
                </span>
              </div>
              <div className="p-3 rounded-xl border border-gain/15 bg-gain/5 space-y-1">
                <div className="flex items-center gap-1">
                  <Target className="w-3 h-3 text-gain" />
                  <span className="text-[9px] text-gain/70 font-semibold uppercase">Target Profit</span>
                </div>
                <div className="font-mono text-[15px] font-bold text-gain">
                  ₹{aiSuggestion.tp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <span className="text-[9px] text-muted-foreground/50">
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

            <p className="text-[8px] text-center text-muted-foreground/40">
              AI Insight · Not financial advice · Observational only
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
