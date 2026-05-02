import { useState, useEffect, useRef } from 'react';
import { X, TrendingUp, TrendingDown, AlertCircle, CheckCircle2, Loader2, Sparkles, Info } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useSipTransactions } from '@/hooks/useSipData';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { showRewardedInterstitialAfterExecution } from '@/lib/adService';


interface Props {
  open: boolean;
  onClose: () => void;
  side: 'buy' | 'sell';
  symbol: string;
  yahooSymbol?: string;
  price: number;
  stockName: string;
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
  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-20" />;
}

async function triggerHaptic() {
  if (Capacitor.isNativePlatform()) {
    try {
      const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
      await Haptics.impact({ style: ImpactStyle.Heavy });
    } catch {}
  }
}

export default function TradeBottomSheet({ open, onClose, side, symbol, yahooSymbol, price, stockName }: Props) {
  const { balance, lockedBalance, positions, executeTrade, placeLimitBuyOrder, loadFromDB, trades, watchlist } = useTradingStore();
  const { trades: cryptoTrades } = useCryptoStore();
  const { awardXP, unlockAchievement } = useGamificationContext();
  const { data: sipTransactions = [] } = useSipTransactions();
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [timeInForce, setTimeInForce] = useState<'DAY' | 'IOC'>('DAY');
  const [allowMarketFallback, setAllowMarketFallback] = useState(false);
  const [infoOpen, setInfoOpen] = useState<null | 'validity' | 'fallback'>(null);
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);

  const position = positions.find(p => p.symbol === symbol);
  const heldQty = position?.quantity || 0;
  const qty = Number(quantity) || 0;
  const isBuy = side === 'buy';
  const limitPriceValue = Number(limitPrice) || 0;
  const orderPrice = isBuy && orderType === 'limit' ? limitPriceValue : price;
  const total = orderPrice * qty;

  const canExecute = qty > 0 && price > 0 && (
    isBuy ? orderPrice > 0 && total <= balance : (heldQty > 0 && qty <= heldQty)
  );

  const errorMsg = qty > 0 ? (
    isBuy && orderType === 'limit' && limitPriceValue <= 0 ? 'Enter a valid limit price' :
    isBuy && total > balance ? 'Insufficient balance' :
    !isBuy && heldQty === 0 ? 'No shares to sell' :
    !isBuy && qty > heldQty ? `Max ${heldQty} shares available` :
    null
  ) : null;

  useEffect(() => {
    if (open) {
      setQuantity('1');
      setOrderType('market');
      setLimitPrice('');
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
      if (isBuy && orderType === 'limit') {
        const placed = await placeLimitBuyOrder(symbol, resolvedYahoo, stockName || symbol, limitPriceValue, qty, { timeInForce, allowMarketFallback });
        if (!placed) {
          toast.error('Limit order was not placed. Please check balance or price.');
          setProcessing(false);
          return;
        }
        toast.success('Limit order placed. Funds locked until execution or cancellation.');
        setTimeout(() => { onClose(); }, 500);
        return;
      }
      
      // Resolve the actual yahooSymbol for THIS stock (don't rely on the
      // globally selected marketRegion — a user can hold US stocks while
      // browsing the India region, and vice versa). The yahooSymbol suffix
      // (.NS / .BO) drives correct timezone-aware market-hours checks.
      const executed = await executeTrade(symbol, side, price, qty, resolvedYahoo);
      if (!executed) {
        toast.error('Order was not executed. Please check balance or quantity.');
        setProcessing(false);
        return;
      }
      setSuccess(true);
      triggerHaptic();
      // Read the authoritative outcome set by the store. This correctly
      // distinguishes immediate fills from queued orders (after-hours, weekend,
      // public holiday) — the store knows about holidays via Yahoo metadata.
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

      // Gamification: award XP for trade
      awardXP('TRADE_EXECUTED');
      const tradeCount = trades.length + cryptoTrades.length + sipTransactions.length + 1;
      if (tradeCount === 1) unlockAchievement('first_trade');
      if (tradeCount >= 10) unlockAchievement('trades_10');
      if (tradeCount >= 50) unlockAchievement('trades_50');
      if (tradeCount >= 100) unlockAchievement('trades_100');

      // Show ad after trade confirmation (non-blocking, delayed)
      showRewardedInterstitialAfterExecution(2500).catch(() => {});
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
    <div className="fixed inset-0 z-[200] flex items-end justify-center">
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-t-3xl bg-card border-t border-border/30 safe-area-bottom animate-in slide-in-from-bottom-4 duration-300 overflow-hidden">
        {/* Confetti */}
        <ConfettiCanvas active={success} />

        {/* Success overlay */}
        {success && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-t-3xl bg-card/95 backdrop-blur-sm animate-in fade-in duration-300">
            <div className={`w-20 h-20 rounded-full flex items-center justify-center mb-4 animate-in zoom-in-50 duration-500 ${isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              <CheckCircle2 className={`w-10 h-10 ${isBuy ? 'text-gain' : 'text-loss'}`} />
            </div>
            <p className="text-xl font-bold text-foreground animate-in fade-in slide-in-from-bottom-2 duration-500">Order Executed!</p>
            <p className="text-sm text-muted-foreground mt-1.5 animate-in fade-in slide-in-from-bottom-2 duration-700">
              {qty} {symbol} {isBuy ? 'bought' : 'sold'} at ₹{price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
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
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              {isBuy ? <TrendingUp className="w-4 h-4 text-gain" /> : <TrendingDown className="w-4 h-4 text-loss" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">{isBuy ? 'Buy' : 'Sell'} {symbol}</h2>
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
            <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Market Price</span>
            <span className="font-mono text-lg font-bold text-foreground">
              ₹{price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {isBuy && (
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/10 p-1">
              {(['market', 'limit'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setOrderType(type)}
                  className={`rounded-lg py-2 text-[11px] font-bold capitalize transition-all ${
                    orderType === type ? 'bg-primary/15 text-primary' : 'text-muted-foreground/60 hover:bg-muted/20'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          )}

          {isBuy && orderType === 'limit' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Limit Price</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={limitPrice}
                  onChange={e => setLimitPrice(e.target.value)}
                  placeholder="Buy only at or below"
                  className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                />
              </div>

              {/* Time-in-Force */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">How long should this order stay active?</label>
                  <button
                    type="button"
                    onClick={() => setInfoOpen('validity')}
                    className="w-5 h-5 rounded-full flex items-center justify-center text-muted-foreground/60 hover:text-primary hover:bg-primary/10 transition-colors"
                    aria-label="What does this mean?"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/10 p-1">
                  {([
                    { v: 'DAY', label: 'Day order', hint: 'Stays open until market close' },
                    { v: 'IOC', label: 'Instant', hint: 'Fill immediately or cancel' },
                  ] as const).map((t) => (
                    <button
                      key={t.v}
                      type="button"
                      onClick={() => setTimeInForce(t.v)}
                      className={`rounded-lg py-2 px-1 text-center transition-all ${
                        timeInForce === t.v ? 'bg-primary/15 text-primary' : 'text-muted-foreground/60 hover:bg-muted/20'
                      }`}
                    >
                      <div className="text-[11px] font-bold">{t.label}</div>
                      <div className="text-[9px] opacity-70 leading-tight">{t.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Market fallback toggle */}
              <div
                className={`w-full rounded-xl border px-3 py-2.5 transition-all ${
                  allowMarketFallback ? 'border-warning/30 bg-warning/5' : 'border-border/20 bg-muted/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setAllowMarketFallback((v) => !v)}
                    className="flex-1 flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <p className="text-[11px] font-bold text-foreground">Fill at market if limit not hit</p>
                    </div>
                    <div className={`relative h-5 w-9 rounded-full transition-colors flex-shrink-0 ${allowMarketFallback ? 'bg-warning/70' : 'bg-muted/40'}`}>
                      <div className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${allowMarketFallback ? 'translate-x-4' : 'translate-x-0.5'}`} />
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInfoOpen('fallback')}
                    className="w-5 h-5 rounded-full flex items-center justify-center text-muted-foreground/60 hover:text-primary hover:bg-primary/10 transition-colors flex-shrink-0"
                    aria-label="What does this mean?"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Quantity */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Quantity</label>
              {!isBuy && heldQty > 0 && (
                <span className="text-[10px] text-muted-foreground/40 font-mono">Held: {heldQty}</span>
              )}
            </div>
            <input
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              autoFocus
            />
            {quickQty.length > 0 && (
              <div className="flex gap-2">
                {quickQty.map((q, i) => (
                  <button
                    key={i}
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

          {/* Summary */}
          <div className="space-y-2 rounded-xl bg-muted/10 p-4">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground/50">Order Value</span>
              <span className="font-mono font-bold text-foreground">
                ₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground/50">Available Balance</span>
              <span className="font-mono text-muted-foreground/70">
                ₹{balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            {isBuy && qty > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground/50">Balance After</span>
                <span className={`font-mono font-semibold ${total > balance ? 'text-loss' : 'text-foreground/70'}`}>
                  ₹{(balance - total).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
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
              isBuy
                ? 'bg-gradient-to-r from-gain to-emerald-500 text-white shadow-lg shadow-gain/20'
                : 'bg-gradient-to-r from-loss to-rose-500 text-white shadow-lg shadow-loss/20'
            }`}
          >
            {processing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                {isBuy ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                {isBuy && orderType === 'limit' ? 'Place Limit Order' : `Confirm ${isBuy ? 'Buy' : 'Sell'}`}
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
                    <p>Waits patiently for your limit price. If the market never reaches it before close, the order is automatically cancelled — nothing happens unless your price is hit.</p>
                  </div>
                  <div>
                    <p className="font-bold text-foreground">Instant (IOC)</p>
                    <p>Stands for "Immediate or Cancel". The system tries to fill your order right now at your limit price. If it can't fill instantly, it's cancelled — no waiting.</p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-bold text-foreground mb-3">Fill at market if limit not hit</h3>
                <div className="space-y-2 text-[12px] leading-relaxed text-muted-foreground">
                  <p>A safety net for when your limit price isn't reached.</p>
                  <p><span className="font-bold text-foreground">If OFF:</span> Order is cancelled (instantly for IOC, at close for Day) and nothing is bought/sold.</p>
                  <p><span className="font-bold text-foreground">If ON:</span> Instead of cancelling, the order fills at the current market price — IOC fills immediately, Day waits 10 minutes first.</p>
                  <p className="text-warning text-[11px]">⚠️ Market price may differ from your limit.</p>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={() => setInfoOpen(null)}
              className="mt-4 w-full py-2.5 rounded-xl bg-primary/15 text-primary text-sm font-bold hover:bg-primary/25 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
