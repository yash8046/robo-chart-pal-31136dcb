import { isGuestMode, promptAuth } from '@/lib/guestMode';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, TrendingUp, TrendingDown, AlertCircle, CheckCircle2, Loader2, Sparkles, Brain, Shield, Target } from 'lucide-react';

import { toast } from 'sonner';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useTradingStore } from '@/stores/tradingStore';
import { freeCash } from '@/lib/portfolioMath';
import { useCustomMargin } from '@/hooks/useCustomMargin';
import { useSipTransactions } from '@/hooks/useSipData';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { formatMoneyINR, formatPrice, formatCashINR, getUsdToInrRate, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { calculateCharges } from '@/lib/tradingCharges';
import { trackActionForAd } from '@/lib/adService';
import { calculateBracketOrder, getBracketErrorMessage, formatSignedINR } from '@/lib/bracketOrder';
import { supabase } from '@/integrations/supabase/client';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { generateRuleBasedSignal, type OHLCV } from '@/lib/technicalIndicators';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { useFeatureEnabled } from '@/lib/featureFlags';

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
  pair: string;
  priceUsd: number;
  cryptoName: string;
  baseAsset: string;
}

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

    const colors = ['hsl(142, 71%, 45%)', 'hsl(217, 91%, 60%)', 'hsl(38, 92%, 50%)', 'hsl(262, 83%, 58%)', 'hsl(330, 81%, 60%)', 'hsl(187, 85%, 53%)'];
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
      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.25;
        p.rotation += p.rv;
        p.opacity -= 0.012;
        if (p.opacity <= 0) return;
        alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.globalAlpha = Math.max(0, p.opacity);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      });
      frame++;
      if (alive && frame < 120) requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }, [active]);

  if (!active) return null;
  return <canvas ref={canvasRef} className="absolute inset-0 z-20 h-full w-full pointer-events-none" />;
}

import { haptics } from '@/lib/haptics';
import { aiErrorMessage } from '@/lib/aiErrors';

async function triggerHaptic() {
  // Subtle, premium double-tick (no motor buzz) — used after successful trade execution.
  haptics.success();
}

export default function CryptoTradeBottomSheet({ open, onClose, side, pair, priceUsd, cryptoName, baseAsset }: Props) {
  const { positions, executeTrade, loadFromDB, trades, usdToInr, placeLimitOrder, placeSellBracketOnHolding } = useCryptoStore(useShallow((s) => ({ positions: s.positions, executeTrade: s.executeTrade, loadFromDB: s.loadFromDB, trades: s.trades, usdToInr: s.usdToInr, placeLimitOrder: s.placeLimitOrder, placeSellBracketOnHolding: s.placeSellBracketOnHolding })));
  const customMargin = useCustomMargin();
  const { balance, trades: stockTrades } = useTradingStore(useShallow((s) => ({ balance: freeCash(s.balance, s.lockedBalance), trades: s.trades })));
  const { data: sipTransactions = [] } = useSipTransactions();
  const { awardXP, unlockAchievement } = useGamificationContext();
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<'market' | 'limit' | 'bracket'>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLossInr, setStopLossInr] = useState('');
  const [targetInr, setTargetInr] = useState('');
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<AiSlTpSuggestion | null>(null);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm: handleCreditConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('AI SL/TP Suggest', 1);
  const aiKillSwitchOn = useFeatureEnabled('ai_global_kill');
  const aiEnabled = !aiKillSwitchOn;

  const position = positions.find(p => p.pair === pair);
  const heldQty = position?.quantity || 0;
  const qty = Number(quantity) || 0;
  const priceInr = priceUsd * usdToInr;
  const isBuy = side === 'buy';
  const activeCcy = useActiveCurrency();
  const inputSymbol = activeCcy === 'USD' ? '$' : '₹';
  const rawLimit = Number(limitPrice) || 0;
  const rawSL = Number(stopLossInr) || 0;
  const rawTP = Number(targetInr) || 0;
  // User inputs crypto levels in the active display currency. Crypto market
  // triggers are USD-native, while balance math is INR-internal.
  const limitPriceUsd = activeCcy === 'USD' ? rawLimit : (usdToInr > 0 ? rawLimit / usdToInr : 0);
  const limitPriceValue = activeCcy === 'USD' ? rawLimit * VIRTUAL_USD_INR_RATE : rawLimit;
  const slPriceUsd = activeCcy === 'USD' ? rawSL : (usdToInr > 0 ? rawSL / usdToInr : 0);
  const tpPriceUsd = activeCcy === 'USD' ? rawTP : (usdToInr > 0 ? rawTP / usdToInr : 0);
  const slValue = slPriceUsd * usdToInr;
  const tpValue = tpPriceUsd * usdToInr;
  const orderPriceUsd = orderType === 'limit' ? limitPriceUsd : priceUsd;
  const orderPriceInr = orderPriceUsd * usdToInr;
  const accountPriceInr = activeCcy === 'USD' ? orderPriceUsd * VIRTUAL_USD_INR_RATE : orderPriceInr;
  const total = accountPriceInr * qty;
  const estimatedCharges = calculateCharges({ market: 'crypto', notional: total, mode: 'regular' });
  // Leverage from Custom margin; the server applies the same rule.
  const leverage = isBuy ? customMargin.applied.crypto_leverage : 1;
  const cashImpact = isBuy ? total / leverage + estimatedCharges.total : total - estimatedCharges.total;
  const cashDisplayFactor = activeCcy === 'USD' ? VIRTUAL_USD_INR_RATE : 1;
  const roundForCashDisplay = (valueInr: number) => Math.round((valueInr / cashDisplayFactor) * 100) / 100 * cashDisplayFactor;
  const displayedOrderValue = roundForCashDisplay(total);
  const displayedCashImpact = roundForCashDisplay(cashImpact);
  const displayedCharges = qty > 0 && leverage === 1 ? Math.abs(displayedCashImpact - displayedOrderValue) : estimatedCharges.total;
  const marketPriceText = formatPrice(priceUsd, 'USD');

  // Mirror stock UI: Buy = [market, limit]; Sell = [market, bracket] (SL+TP exit on holding).
  const availableOrderTypes: Array<'market' | 'limit' | 'bracket'> = isBuy ? ['market', 'limit'] : ['market', 'bracket'];
  // Sell-side bracket evaluates SL/TP against current market price (no entry input).
  const bracketCalc = useMemo(() => calculateBracketOrder(priceInr, slValue, tpValue), [priceInr, slValue, tpValue]);
  const bracketValid = orderType !== 'bracket' || (bracketCalc.validSL && bracketCalc.validTP);
  const slPnl = orderType === 'bracket' && slValue > 0 && priceInr > 0 ? bracketCalc.slPnL * qty : 0;
  const tpPnl = orderType === 'bracket' && tpValue > 0 && priceInr > 0 ? bracketCalc.tpPnL * qty : 0;

  const canExecute = qty > 0 && priceUsd > 0 && (
    orderType === 'bracket'
      ? !isBuy && heldQty > 0 && qty <= heldQty && bracketValid
      : isBuy
        ? orderPriceInr > 0 && cashImpact <= balance
        : (heldQty > 0 && qty <= heldQty && orderPriceInr > 0)
  );

  const errorMsg = qty > 0 ? (
    isGuestMode() ? 'Please sign in to place orders' :
    orderType === 'limit' && limitPriceValue <= 0 ? 'Enter a valid limit price' :
    orderType === 'bracket' && heldQty === 0 ? `No ${baseAsset} to close` :
    orderType === 'bracket' && qty > heldQty ? `Max ${heldQty} ${baseAsset} available` :
    orderType === 'bracket' && !bracketValid && slValue > 0 && tpValue > 0 ? getBracketErrorMessage(bracketCalc.validSL, bracketCalc.validTP) :
    isBuy && cashImpact > balance ? 'Insufficient balance' :
    !isBuy && orderType !== 'bracket' && heldQty === 0 ? `No ${baseAsset} to close` :
    !isBuy && orderType !== 'bracket' && qty > heldQty ? `Max ${heldQty} ${baseAsset} available` :
    null
  ) : null;

  const fetchAiSuggestion = useCallback(async () => {
    if (!aiEnabled) { toast.error('AI features are temporarily disabled.'); return false; }
    if (aiSuggesting || !priceInr) return;
    setAiSuggesting(true);
    try {
      // Map crypto pair (e.g. BTCUSDT) → Yahoo crypto symbol (BTC-USD) for the indicator pipeline.
      const yahooCrypto = `${baseAsset.toUpperCase()}-USD`;
      const data = await fetchYahooFinanceData(yahooCrypto, '1d', false, 'US');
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
          pair: yahooCrypto,
          timeframe: '1d',
          ruleSignal: { signal: ruleSignal.signal, confidence: ruleSignal.confidence, reasons: ruleSignal.reasons },
        },
      });
      if (fnError) throw fnError;
      const aiSupport = aiData?.aiSignal?.stopLoss;
      const aiResistance = aiData?.aiSignal?.targetPrice;
      const riskMetrics = ruleSignal.riskMetrics;
      let slUsd = aiSupport || riskMetrics?.suggestedStopLoss || 0;
      let tpUsd = aiResistance || riskMetrics?.suggestedTakeProfit || 0;
      if (slUsd <= 0 && tpUsd <= 0) throw new Error('No levels found');
      if (slUsd <= 0) slUsd = priceUsd * 0.97;
      if (tpUsd <= 0) tpUsd = priceUsd * 1.05;
      const liveRate = await getUsdToInrRate();
      setAiSuggestion({
        sl: slUsd * liveRate,
        tp: tpUsd * liveRate,
        reasoning: aiData?.ensembleSignal?.reasoning || aiData?.aiSignal?.reasoning || 'Based on technical indicator analysis',
        signal: aiData?.ensembleSignal?.detailedSignal || aiData?.aiSignal?.signal || 'mixed_indicators',
        confidence: aiData?.ensembleSignal?.confidence || aiData?.aiSignal?.confidence || 0.5,
      });
    } catch (e) {
      console.error('AI SL/TP suggestion error:', e);
      toast.error(await aiErrorMessage(e, 'Could not get AI suggestion. Try again.'));
    } finally {
      setAiSuggesting(false);
    }
  }, [aiEnabled, aiSuggesting, priceInr, priceUsd, baseAsset]);

  const handleAiSuggest = useCallback(() => { gateWithAd(fetchAiSuggestion); }, [gateWithAd, fetchAiSuggestion]);
  const applyAiSuggestion = useCallback(() => {
    if (!aiSuggestion) return;
    const displaySl = activeCcy === 'USD' && usdToInr > 0 ? aiSuggestion.sl / usdToInr : aiSuggestion.sl;
    const displayTp = activeCcy === 'USD' && usdToInr > 0 ? aiSuggestion.tp / usdToInr : aiSuggestion.tp;
    setStopLossInr(displaySl.toFixed(2));
    setTargetInr(displayTp.toFixed(2));
    setAiSuggestion(null);
    toast.success('AI levels applied');
  }, [activeCcy, aiSuggestion, usdToInr]);
  const dismissAiSuggestion = useCallback(() => setAiSuggestion(null), []);


  useEffect(() => {
    if (open) {
      haptics.prepare();
      setQuantity('1');
      setOrderType('market');
      setLimitPrice('');
      setStopLossInr('');
      setTargetInr('');
      setProcessing(false);
      setSuccess(false);
      loadFromDB();
    }
  }, [open, loadFromDB]);

  // Hide bottom nav while the sheet is open so the Confirm button isn't covered.
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
    // Guests can place market orders locally via the Dexie crypto store;
    // limit + bracket orders need the server-side watcher so they require
    // a real account. Match the stocks TradeBottomSheet gate.
    if (isGuestMode() && orderType !== 'market') {
      toast.error('Sign in to place limit or bracket orders');
      promptAuth('Crypto Trading', 'Market crypto orders work for guests — sign in to place limit and bracket orders.');
      return;
    }
    if (!canExecute || processing) return;
    setProcessing(true);
    try {
      if (orderType === 'bracket') {
        // Sell-side bracket: SL+TP exit on existing holding (no entry/debit).
        const slUsd = usdToInr > 0 ? slValue / usdToInr : 0;
        const tpUsd = usdToInr > 0 ? tpValue / usdToInr : 0;
        if (!(slUsd > 0 && tpUsd > 0)) {
          toast.error('Enter valid SL / TP prices');
          setProcessing(false);
          return;
        }
        const placed = await placeSellBracketOnHolding(pair, qty, slUsd, tpUsd);
        if (!placed) {
          toast.error('Could not queue bracket order');
          setProcessing(false);
          return;
        }
        setSuccess(true);
        triggerHaptic();
        toast.success(`Bracket sell queued · SL ${formatPrice(slPriceUsd, 'USD')} · TP ${formatPrice(tpPriceUsd, 'USD')}`);
        trackActionForAd('order');
        setTimeout(() => { onClose(); }, 1500);
        return;
      }

      if (orderType === 'limit') {
        bumpCounter('limit_orders_placed');
        if (!(limitPriceUsd > 0)) {
          toast.error('Enter a valid limit price');
          setProcessing(false);
          return;
        }
        const order = await placeLimitOrder(pair, limitPriceUsd, qty, undefined, side);
        if (!order) {
          toast.error('Could not queue limit order');
          setProcessing(false);
          return;
        }
        setSuccess(true);
        triggerHaptic();
        const willFillNow = isBuy ? priceUsd <= limitPriceUsd : priceUsd >= limitPriceUsd;
        toast.success(
          willFillNow
            ? 'Limit order queued — will fill at next tick'
            : `Limit ${side} order queued at ${formatPrice(limitPriceUsd, 'USD')}`,
        );
        trackActionForAd('order');
        setTimeout(() => { onClose(); }, 1500);
        return;
      }


      const executed = await executeTrade(pair, side, priceUsd, qty);
      if (!executed) {
        toast.error('Order was not executed. Please check balance or quantity.');
        setProcessing(false);
        return;
      }
      setSuccess(true);
      triggerHaptic();
      toast.success(`${isBuy ? 'Buy' : 'Sell'} order executed`);

      awardXP('TRADE_EXECUTED').catch(() => {});
      const tradeCount = stockTrades.length + trades.length + sipTransactions.length + 1;
      if (tradeCount === 1) unlockAchievement('first_trade');
      if (tradeCount >= 10) unlockAchievement('trades_10');
      if (tradeCount >= 50) unlockAchievement('trades_50');
      if (tradeCount >= 100) unlockAchievement('trades_100');
      unlockAchievement('crypto_trader');

      trackActionForAd("order");
      try { (await import('@/lib/rateUsPrompt')).maybePromptRateUs(); } catch {}
      setTimeout(() => { onClose(); }, 1800);
    } catch (err: any) {
      toast.error(err?.message || 'Order failed. Try again.');
      setProcessing(false);
    }
  };

  const quickQty = isBuy
    ? [0.001, 0.01, 0.05, 0.1]
    : [heldQty * 0.25, heldQty * 0.5, heldQty * 0.75, heldQty].filter(v => v > 0).map(v => Number(v.toFixed(8)));

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center">
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-t-3xl bg-card border-t border-border/30 safe-area-bottom animate-in slide-in-from-bottom-4 duration-300 overflow-hidden">
        <ConfettiCanvas active={success} />

        {success && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-t-3xl bg-card/95 backdrop-blur-sm animate-in fade-in duration-300">
            <div className={`w-20 h-20 rounded-full flex items-center justify-center mb-4 animate-in zoom-in-50 duration-500 ${isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              <CheckCircle2 className={`w-10 h-10 ${isBuy ? 'text-gain' : 'text-loss'}`} />
            </div>
            <p className="text-xl font-bold text-foreground animate-in fade-in slide-in-from-bottom-2 duration-500">Order Executed!</p>
            <p className="text-sm text-muted-foreground mt-1.5 animate-in fade-in slide-in-from-bottom-2 duration-700">
              {qty} {baseAsset} {isBuy ? 'opened long' : 'closed'} at {marketPriceText}
            </p>
            <div className="flex items-center gap-1 mt-3 text-xs text-muted-foreground/40 animate-in fade-in duration-1000">
              <Sparkles className="w-3 h-3" />
              Portfolio updated
            </div>
          </div>
        )}

        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              {isBuy ? <TrendingUp className="w-4 h-4 text-gain" /> : <TrendingDown className="w-4 h-4 text-loss" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">{isBuy ? 'Buy' : 'Sell'} {baseAsset}</h2>
              <p className="text-[10px] text-muted-foreground/50">{cryptoName}</p>
            </div>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-2 rounded-full hover:bg-muted/30 transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-muted/20 px-4 py-3">
            <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Market Price</span>
            <span className="font-mono text-lg font-bold text-foreground">{priceUsd > 0 ? marketPriceText : '…'}</span>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/10 p-1">
            {availableOrderTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setOrderType(type)}
                className={`rounded-lg py-2 text-[11px] font-bold capitalize transition-all ${
                  orderType === type
                    ? (type === 'bracket' ? 'bg-accent/20 text-accent-foreground' : 'bg-primary/15 text-primary')
                    : 'text-muted-foreground/60 hover:bg-muted/20'
                }`}
              >
                {type === 'bracket' ? 'Stop Loss + Target Profit' : type}
              </button>
            ))}
          </div>

          {orderType === 'limit' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">
                  Limit Price ({inputSymbol} {activeCcy})
                </label>
                <span className="text-[10px] text-muted-foreground/40 font-mono">Mkt {priceUsd > 0 ? marketPriceText : '…'}</span>
              </div>
              <input aria-label="Limit price"
                type="number"
                min="0"
                step="0.01"
                value={limitPrice}
                onChange={e => setLimitPrice(e.target.value)}
                placeholder={(() => {
                  const refInr = isBuy ? priceInr * 0.95 : priceInr * 1.05;
                  const ref = activeCcy === 'USD' && usdToInr > 0 ? refInr / usdToInr : refInr;
                  const locale = activeCcy === 'USD' ? 'en-US' : 'en-IN';
                  const num = activeCcy === 'USD' ? ref.toFixed(2) : Math.round(ref).toLocaleString(locale);
                  return isBuy ? `e.g. ${num} (buy at or below)` : `e.g. ${num} (sell at or above)`;
                })()}
                className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              />
            </div>
          )}

          {orderType === 'bracket' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">
                  Stop Loss & Target Profit
                </span>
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
                  type="number" min="0" step="0.01" value={stopLossInr}
                  onChange={e => setStopLossInr(e.target.value)}
                  placeholder="Exit if price falls to..."
                  className="w-full bg-loss/5 rounded-xl px-4 py-3 font-mono text-base font-bold text-foreground border border-loss/15 focus:outline-none focus:ring-2 focus:ring-loss/20 transition-all"
                />
                {slValue > 0 && priceInr > 0 && (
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
                  type="number" min="0" step="0.01" value={targetInr}
                  onChange={e => setTargetInr(e.target.value)}
                  placeholder="Exit if price rises to..."
                  className="w-full bg-gain/5 rounded-xl px-4 py-3 font-mono text-base font-bold text-foreground border border-gain/15 focus:outline-none focus:ring-2 focus:ring-gain/20 transition-all"
                />
                {tpValue > 0 && priceInr > 0 && (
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




          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Quantity</label>
              {!isBuy && heldQty > 0 && <span className="text-[10px] text-muted-foreground/40 font-mono">Held: {heldQty}</span>}
            </div>
            <input aria-label="Quantity"
              type="number"
              min="0"
              step="any"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              autoFocus
            />
            {quickQty.length > 0 && (
              <div className="flex gap-2">
                {quickQty.map((q, i) => (
                  <button
                    key={`${q}-${i}`}
                    onClick={() => setQuantity(String(q))}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
                      Number(quantity) === q
                        ? 'border-primary/30 bg-primary/10 text-primary'
                        : 'border-border/20 text-muted-foreground/50 hover:bg-muted/20'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          {(() => {
            return (
              <div className="space-y-2 rounded-xl bg-muted/10 p-4">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground/50">Order Value</span>
                  <span className="font-mono font-bold text-foreground">{formatCashINR(displayedOrderValue)}</span>
                </div>
                {leverage > 1 && qty > 0 && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground">Your cash at {leverage}×</span>
                    <span className="font-mono text-accent-foreground">{formatCashINR(roundForCashDisplay(total / leverage))}</span>
                  </div>
                )}
                {qty > 0 && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground/50">Est. Charges (fee + slippage)</span>
                    <span className="font-mono text-muted-foreground/70">{formatCashINR(displayedCharges)}</span>
                  </div>
                )}
                {qty > 0 && (
                  <div className="flex justify-between text-xs pt-1 border-t border-border/10">
                    <span className="text-muted-foreground/60 font-semibold">{isBuy && orderType === 'limit' ? 'Total Locked' : isBuy ? 'Total Debit' : 'Net Credit'}</span>
                    <span className={`font-mono font-bold ${isBuy ? 'text-loss/80' : 'text-gain'}`}>{formatCashINR(displayedCashImpact)}</span>
                  </div>
                )}
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground/50">Available Balance</span>
                  <span className="font-mono text-muted-foreground/70">{formatCashINR(balance)}</span>
                </div>
                {isBuy && qty > 0 && (
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground/50">Balance After</span>
                    <span className={`font-mono font-semibold ${cashImpact > balance ? 'text-loss' : 'text-foreground/70'}`}>{formatCashINR(balance - cashImpact)}</span>
                  </div>
                )}
              </div>
            );
          })()}

          {errorMsg && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-loss/5 border border-loss/10">
              <AlertCircle className="w-3.5 h-3.5 text-loss flex-shrink-0" />
              <span className="text-[11px] text-loss font-medium">{errorMsg}</span>
            </div>
          )}

          <button
            onClick={handleConfirm}
            disabled={!canExecute || processing}
            className={`w-full py-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.97] disabled:opacity-30 disabled:cursor-not-allowed ${
              isBuy ? 'bg-gain text-primary-foreground shadow-lg shadow-gain/20' : 'bg-loss text-destructive-foreground shadow-lg shadow-loss/20'
            }`}
          >
            {processing ? <Loader2 className="w-4 h-4 animate-spin" /> : <>{isBuy ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}{orderType === 'bracket' ? 'Place Bracket Sell' : orderType === 'limit' ? `Place Limit ${isBuy ? 'Buy' : 'Sell'}` : `Confirm ${isBuy ? 'Buy' : 'Sell'}`}</>}
          </button>

          <p className="text-[10px] text-center text-muted-foreground/30">Virtual trading only · No real money involved</p>
        </div>
      </div>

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
                  {priceInr > 0 ? Math.abs((1 - aiSuggestion.sl / priceInr) * 100).toFixed(1) : '0.0'}% from market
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
                  {priceInr > 0 ? Math.abs((aiSuggestion.tp / priceInr - 1) * 100).toFixed(1) : '0.0'}% from market
                </span>
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground/70 leading-relaxed line-clamp-3">
              {aiSuggestion.reasoning}
            </p>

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