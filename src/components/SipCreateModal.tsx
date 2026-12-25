import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Minus, Plus, Calendar, Lock, Search, ArrowUpRight, Info } from 'lucide-react';
import { useCreateSip, useSipPlans } from '@/hooks/useSipData';
import { useSubscription, PLAN_LIMITS } from '@/hooks/useSubscription';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { trackActionForAd } from '@/lib/adService';
import { STOCK_CANDIDATES } from '@/lib/recentlyViewedStocks';
import { BINANCE_REST } from '@/lib/binanceApi';
import StockLogo from '@/components/StockLogo';
import { calculateCharges } from '@/lib/tradingCharges';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getUsdToInrRate, VIRTUAL_USD_INR_RATE, formatCashINR } from '@/lib/exchangeRate';
import { supabase } from '@/integrations/supabase/client';
import { useUserRegion } from '@/hooks/useUserRegion';
import {
  computeNextSipExecution,
  detectSipStockMarket,
  formatSipExecutionLabel,
  getTimeZoneShortName,
  type SipMarketRegion,
} from '@/lib/sipSchedule';

interface Props {
  open: boolean;
  onClose: () => void;
  defaultAssetType?: 'stock' | 'crypto';
  defaultSymbol?: string;
  allowSymbolInput?: boolean;
  defaultMarketRegion?: SipMarketRegion;
}

// Quick amount presets per currency. Virtual cash is pegged 1 USD = ₹100,
// so we want the USD presets to *feel* like the INR ones rather than a
// literal currency conversion.
const QUICK_AMOUNTS_INR = [1000, 5000, 10000, 25000];
const QUICK_AMOUNTS_USD = [10, 50, 100, 250];
const STEP = 500;

function getOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

function Row({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'muted' | 'strong' }) {
  const valClass =
    tone === 'strong' ? 'text-foreground font-bold' :
    tone === 'muted'  ? 'text-muted-foreground' :
                        'text-foreground/85';
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground/80">{label}</span>
      <span className={`font-mono tabular-nums ${valClass}`}>{value}</span>
    </div>
  );
}


export default function SipCreateModal({ open, onClose, defaultAssetType = 'stock', defaultSymbol = '', allowSymbolInput = false, defaultMarketRegion }: Props) {
  const createSip = useCreateSip();
  const { data: sipPlans } = useSipPlans();
  const { plan } = useSubscription();
  const limits = PLAN_LIMITS[plan];
  const activeSipCount = sipPlans?.filter(s => s.status === 'active').length ?? 0;
  const projectedActiveSipCount = activeSipCount + (createSip.isPending ? 1 : 0);
  const sipLimitReached = limits.maxSips !== Infinity && projectedActiveSipCount >= limits.maxSips;
  const amountRef = useRef<HTMLInputElement>(null);

  // ── Region awareness ──────────────────────────────────────────────────
  // GLOBAL users (USD account) input amounts in $ and create US-market
  // stock SIPs that run on US market hours (09:30 ET). INDIA users stay on
  // ₹ + NSE (09:15 IST). Crypto is global for both.
  const { user_region, display_currency, notification_timezone } = useUserRegion();
  const isUsd = display_currency === 'USD';
  const isUsAccountForStocks = user_region === 'GLOBAL';
  const QUICK_AMOUNTS = isUsd ? QUICK_AMOUNTS_USD : QUICK_AMOUNTS_INR;
  const STEP = isUsd ? 5 : 500;
  const currencySymbol = isUsd ? '$' : '₹';
  const localeForAmount = isUsd ? 'en-US' : 'en-IN';
  const defaultBudget = isUsd ? '50' : '5000';

  const today = new Date();
  const todayDay = today.getDate();

  const [budget, setBudget] = useState(defaultBudget);
  const [sipDay, setSipDay] = useState<number>(todayDay);
  const [showDayPicker, setShowDayPicker] = useState(false);
  const [symbolInput, setSymbolInput] = useState(defaultSymbol);
  const [assetType, setAssetType] = useState<'stock' | 'crypto'>(defaultAssetType);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setBudget(defaultBudget);
      setSipDay(new Date().getDate());
      setShowDayPicker(false);
      setSymbolInput(defaultSymbol);
      setAssetType(defaultAssetType);
      setTimeout(() => amountRef.current?.focus(), 350);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultSymbol, defaultAssetType, isUsd]);

  // Search results from curated list
  const searchResults = useMemo(() => {
    if (!allowSymbolInput) return [];
    const q = symbolInput.trim().toUpperCase();
    if (!q) return [];
    const filtered = STOCK_CANDIDATES.filter(s =>
      s.symbol.includes(q) || s.name.toUpperCase().includes(q)
    ).slice(0, 6);
    return filtered;
  }, [symbolInput, allowSymbolInput]);

  const adjustBudget = (delta: number) => {
    const current = Number(budget) || 0;
    const next = Math.max(0, current + delta);
    setBudget(String(next));
  };

  // Input amount in the user's display currency (₹ or $). Internally we
  // always persist the SIP in INR (the app's accounting currency), so we
  // convert USD → INR using the virtual cash peg (1 USD = ₹100) before
  // sending to the server. This keeps charge math and quantity calcs
  // identical across regions.
  const numericAmountDisplay = Number(budget) || 0;
  const numericAmountInr = isUsd ? numericAmountDisplay * VIRTUAL_USD_INR_RATE : numericAmountDisplay;
  const activeSymbol = allowSymbolInput ? symbolInput : defaultSymbol;
  const isValid = activeSymbol.trim().length > 0 && numericAmountDisplay > 0;

  const userTz = notification_timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const symbolForMarket = (activeSymbol || '').toUpperCase().trim();
  const stockMarket = detectSipStockMarket(
    symbolForMarket,
    allowSymbolInput ? undefined : defaultMarketRegion,
    isUsAccountForStocks ? 'US' : 'IN',
  );
  const isUsStockSip = assetType === 'stock' && stockMarket === 'US';

  // ── Live price for the units estimate (refreshes when symbol/asset changes) ──
  const [livePriceInr, setLivePriceInr] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLivePriceInr(null);
    const sym = activeSymbol.trim().toUpperCase();
    if (!sym || !open) return;
    (async () => {
      try {
        if (assetType === 'crypto') {
          const pair = sym.endsWith('USDT') ? sym : `${sym}USDT`;
          const r = await fetch(`${BINANCE_REST}/ticker/price?symbol=${pair}`);
          if (!r.ok) return;
          const d = await r.json();
          const usd = Number(d.price) || 0;
          const fx = await getUsdToInrRate();
          if (!cancelled && usd > 0) setLivePriceInr(usd * fx);
        } else {
          const cleaned = sym.replace(/\.(NS|BO)$/i, '');
          // US accounts → bare ticker (Yahoo defaults to NYSE/Nasdaq);
          // India accounts → `.NS` for NSE.
          const ySym = cleaned.includes('.') || cleaned.startsWith('^')
            ? cleaned
            : stockMarket === 'US'
              ? cleaned
              : `${cleaned}.NS`;
          const data = await fetchYahooFinanceData(ySym, '1D', false, stockMarket, true, true);
          const p = data.regularMarketPrice
            || (data.candles?.length ? data.candles[data.candles.length - 1].close : 0);
          if (!cancelled && Number(p) > 0) {
            // For US stocks Yahoo returns USD — convert to INR for the
            // internal estimate so `netAmountInr / priceInr` stays consistent.
            const priceInr = stockMarket === 'US' ? Number(p) * (await getUsdToInrRate()) : Number(p);
            setLivePriceInr(priceInr);
          }
        }
      } catch {/* silent — breakdown still shows charges without units */}
    })();
    return () => { cancelled = true; };
  }, [activeSymbol, assetType, open, stockMarket]);

  // ── Cost breakdown (SIP-discounted rates) — always computed in INR. ──
  const chargeMarket = assetType === 'crypto'
    ? 'crypto' as const
    : stockMarket === 'US' ? 'us_stock' as const : 'in_stock' as const;
  const charges = useMemo(
    () => calculateCharges({ market: chargeMarket, mode: 'sip', notional: numericAmountInr }),
    [chargeMarket, numericAmountInr],
  );
  const netAmountInr = Math.max(0, numericAmountInr - charges.total);
  const estimatedUnits = livePriceInr && livePriceInr > 0 ? netAmountInr / livePriceInr : null;

  // Display helper — render an INR-source amount in whichever currency the
  // user is viewing the modal in.
  const dispFromInr = (inr: number, decimals = 2) => {
    if (!isUsd) return `₹${inr.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
    const usd = inr / VIRTUAL_USD_INR_RATE;
    return `$${usd.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
  };

  // ── Execution timezone & clock ─────────────────────────────────────────
  // The next run is calculated in the asset market's local calendar and shifted
  // over weekends/known exchange holidays before it is shown or saved.
  const execLocale = isUsStockSip ? 'en-US' : 'en-IN';
  const nextExecution = useMemo(() => computeNextSipExecution({
    sipDay,
    assetType,
    marketRegion: stockMarket,
    userTimeZone: userTz,
  }), [sipDay, assetType, stockMarket, userTz]);
  const nextExecDate = nextExecution.runAt;
  const executionRegion = assetType === 'crypto' ? 'CRYPTO' : stockMarket;
  const nextExecLabel = useMemo(
    () => formatSipExecutionLabel(nextExecDate, executionRegion, userTz, { includeUserTime: true }),
    [nextExecDate, executionRegion, userTz],
  );
  const marketZone = assetType === 'crypto' ? userTz : isUsStockSip ? 'America/New_York' : 'Asia/Kolkata';
  const marketClockForExec = new Intl.DateTimeFormat(execLocale, {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: marketZone,
  }).format(nextExecDate);
  const marketTzShort = getTimeZoneShortName(nextExecDate, marketZone, execLocale);
  const userClockForExec = new Intl.DateTimeFormat(execLocale, {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: userTz,
  }).format(nextExecDate);
  const userTzShort = getTimeZoneShortName(nextExecDate, userTz, execLocale);
  const userClockSuffix = userTz !== marketZone
    ? ` (${userClockForExec}${userTzShort ? ` ${userTzShort}` : ''})`
    : '';
  const executionTimeText = assetType === 'crypto'
    ? `${marketClockForExec}${marketTzShort ? ' ' + marketTzShort : ''} (crypto runs 24×7)`
    : `${marketClockForExec}${marketTzShort ? ' ' + marketTzShort : ''}${userClockSuffix}`;
  const marketLabelForCopy = assetType === 'crypto'
    ? 'markets are always open'
    : isUsStockSip
      ? 'the next US trading day if Wall Street is closed'
      : 'the next trading day if NSE is closed';

  // Hide the floating AlgoBot bubble (and any other floating widgets that
  // listen to `sheet-open`) while the SIP modal is up so nothing overlaps.
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [open]);

  if (!open) return null;



  // start_date and next_run_at use the same shifted execution target shown above.
  const buildStartDate = (): string => {
    return nextExecution.targetYmd;
  };

  const handleSubmit = async () => {
    if (!isValid || sipLimitReached) return;

    const rawSymbol = activeSymbol.toUpperCase().trim();
    const symbol = assetType === 'stock'
      ? rawSymbol.replace(/\.(NS|BO)$/i, '')
      : rawSymbol;
    // For stocks, embed the target market in `strategy` so sip-cron picks
    // the right exchange / hours / ticker suffix.
    const strategy = assetType === 'stock'
      ? `market:${stockMarket}`
      : undefined;
    // Recompute at submit time so a stale memo (e.g. modal opened before
    // market open) never pushes a market-hours SIP to a later slot.
    const freshExec = computeNextSipExecution({
      sipDay,
      assetType,
      marketRegion: stockMarket,
      userTimeZone: userTz,
    });
    createSip.mutate({
      asset_type: assetType,
      symbol,
      sip_type: 'fixed',
      monthly_budget: numericAmountInr,
      risk_level: 'medium',
      start_date: freshExec.targetYmd,
      next_run_at: freshExec.runAt.toISOString(),
      next_target_date: freshExec.targetYmd,
      original_sip_day: sipDay,
      strategy,
    }, {
      onSuccess: () => {
        trackActionForAd('sip');
        onClose();
      },
      onError: (error: Error) => {
        if (error.message.toLowerCase().includes('free plan limit')) {
          toast.error(`Your plan allows ${limits.maxSips} active SIPs. Stop one or choose a higher plan.`);
        }
      },
    });
  };

  return (
    <div
      data-native-ad-blocker
      className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center"
      style={{ fontFamily: 'Poppins, ui-sans-serif, system-ui, sans-serif' }}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-2xl animate-in fade-in duration-300"
        onClick={onClose}
      />

      {/* Card */}
      <div
        className="relative w-full sm:max-w-[420px] max-h-[92dvh] flex flex-col safe-area-bottom
                   rounded-t-[28px] sm:rounded-[24px]
                   bg-[#0F1319] sm:bg-[#0F1319]
                   border-t border-white/[0.06] sm:border sm:border-white/[0.06]
                   shadow-[0_-20px_60px_-20px_rgba(0,0,0,0.8),0_30px_80px_-20px_rgba(0,0,0,0.9)]
                   animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-300 ease-out"
      >
        {/* Grabber */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-9 h-1 rounded-full bg-white/15" />
        </div>

        {/* Scrollable content */}
        <div className="relative flex-1 overflow-y-auto overscroll-contain px-6 pt-4 pb-6 space-y-6">
          {/* Header */}
          <header className="flex items-start justify-between">
            <div className="min-w-0 pr-3">
              <h2 className="text-[26px] leading-tight font-semibold tracking-tight text-white">
                Start SIP
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-white/45">
                Automatically invest every month on your selected SIP date.
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.06] active:scale-90 transition"
            >
              <X className="w-[18px] h-[18px]" strokeWidth={2} />
            </button>
          </header>

          {/* Asset */}
          {allowSymbolInput ? (
            <section className="space-y-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
                Asset
              </p>
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30 pointer-events-none" />
                <input aria-label="Stock or crypto pair"
                  type="text"
                  value={symbolInput}
                  onChange={e => setSymbolInput(e.target.value.toUpperCase().replace(/[^A-Z0-9.&_^ -]/g, ''))}
                  placeholder={assetType === 'stock' ? 'Search stocks' : 'e.g. BTCUSDT'}
                  className="w-full pl-11 pr-4 h-[52px] rounded-2xl bg-white/[0.04] border border-white/[0.06] text-[15px] font-medium text-white placeholder:text-white/25 outline-none focus:border-primary/50 focus:bg-white/[0.06] transition"
                />
              </div>

              {assetType === 'stock' && searchResults.length > 0 && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] overflow-hidden max-h-56 overflow-y-auto">
                  {searchResults.map((s, i) => (
                    <div
                      key={s.symbol}
                      className={`flex items-center gap-3 px-3 py-2.5 ${i > 0 ? 'border-t border-white/[0.04]' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => setSymbolInput(s.symbol)}
                        className="flex items-center gap-3 flex-1 min-w-0 text-left active:scale-[0.99] transition"
                      >
                        <StockLogo symbol={s.symbol} name={s.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-white truncate">{s.symbol}</p>
                          <p className="text-[11px] text-white/45 truncate">{s.name}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => { onClose(); navigate(`/stock/${s.symbol}?openSip=1`); }}
                        className="flex items-center gap-1 px-2.5 h-7 rounded-lg bg-white/[0.05] text-[11px] font-semibold text-white/70 hover:bg-white/10 active:scale-95 transition"
                      >
                        View <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="inline-flex rounded-full bg-white/[0.04] p-1 border border-white/[0.05]">
                {(['stock', 'crypto'] as const).map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAssetType(t)}
                    className={`px-4 h-7 rounded-full text-[11px] font-semibold transition-all active:scale-95 ${
                      assetType === t
                        ? 'bg-white/[0.09] text-white shadow-[0_1px_0_0_rgba(255,255,255,0.05)_inset]'
                        : 'text-white/45 hover:text-white/70'
                    }`}
                  >
                    {t === 'stock' ? 'Stock' : 'Crypto'}
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <section>
              <button
                type="button"
                className="w-full flex items-center gap-3 p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.06] hover:bg-white/[0.06] transition text-left"
              >
                <div className="w-10 h-10 rounded-xl bg-white/[0.05] flex items-center justify-center overflow-hidden shrink-0">
                  <StockLogo symbol={defaultSymbol} name={defaultSymbol} size="sm" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-white truncate leading-tight">
                    {defaultSymbol || '—'}
                  </p>
                  <p className="text-[11px] text-white/45 mt-0.5">
                    {defaultAssetType === 'stock' ? 'Stock' : 'Crypto'}
                  </p>
                </div>
              </button>
            </section>
          )}

          {/* Monthly amount — hero */}
          <section className="space-y-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35 text-center">
              Monthly Amount
            </p>
            <div className="flex items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => adjustBudget(-STEP)}
                aria-label="Decrease amount"
                className="w-11 h-11 rounded-full bg-white/[0.05] border border-white/[0.06] text-white/70 flex items-center justify-center hover:bg-white/[0.09] hover:text-white active:scale-90 transition"
              >
                <Minus className="w-4 h-4" strokeWidth={2.5} />
              </button>
              <div className="flex items-baseline gap-1.5 min-w-0">
                <span className="text-[28px] font-medium text-white/45 leading-none">{currencySymbol}</span>
                <input aria-label="Amount per instalment"
                  ref={amountRef}
                  type="number"
                  inputMode="numeric"
                  value={budget}
                  onChange={e => setBudget(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  style={{ width: `${Math.max(String(budget || '0').length, 1) + 0.5}ch` }}
                  className="bg-transparent text-[44px] font-semibold text-white placeholder:text-white/20 outline-none text-center tracking-tight tabular-nums leading-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
              <button
                type="button"
                onClick={() => adjustBudget(STEP)}
                aria-label="Increase amount"
                className="w-11 h-11 rounded-full bg-primary/90 text-primary-foreground flex items-center justify-center shadow-[0_6px_20px_-6px_hsl(var(--primary)/0.6)] hover:brightness-110 active:scale-90 transition"
              >
                <Plus className="w-4 h-4" strokeWidth={2.8} />
              </button>
            </div>
            <div className="flex justify-center gap-2">
              {QUICK_AMOUNTS.map(amt => {
                const active = Number(budget) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setBudget(String(amt))}
                    className={`px-3.5 h-8 rounded-full text-[12px] font-semibold transition-all active:scale-95 ${
                      active
                        ? 'bg-primary/15 text-primary border border-primary/40'
                        : 'bg-white/[0.04] text-white/55 border border-white/[0.05] hover:text-white/80 hover:bg-white/[0.07]'
                    }`}
                  >
                    {isUsd ? `$${amt >= 1000 ? `${amt / 1000}k` : amt}` : `₹${amt >= 1000 ? `${amt / 1000}k` : amt}`}
                  </button>
                );
              })}
            </div>
          </section>

          {/* SIP Date */}
          <section>
            <button
              type="button"
              onClick={() => setShowDayPicker(v => !v)}
              className="w-full flex items-center gap-3 px-4 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.06] hover:bg-white/[0.06] transition"
            >
              <div className="w-9 h-9 rounded-xl bg-white/[0.05] flex items-center justify-center">
                <Calendar className="w-[18px] h-[18px] text-primary" strokeWidth={2} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                  SIP Date
                </p>
                <p className="text-[14px] font-semibold text-white leading-tight mt-0.5 truncate">
                  {sipDay}{getOrdinal(sipDay)} of every month
                </p>
              </div>
              <span className="text-[12px] font-medium text-primary">
                {showDayPicker ? 'Done' : 'Change'}
              </span>
            </button>
            {showDayPicker && (
              <div className="mt-2 grid grid-cols-7 gap-1.5 p-3 rounded-2xl bg-white/[0.03] border border-white/[0.05] animate-in fade-in slide-in-from-top-1 duration-200">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(day => {
                  const active = day === sipDay;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSipDay(day)}
                      className={`h-9 rounded-lg text-[12px] font-semibold transition-all active:scale-90 ${
                        active
                          ? 'bg-primary text-primary-foreground shadow-[0_2px_10px_-2px_hsl(var(--primary)/0.55)]'
                          : 'text-white/55 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Breakdown */}
          {numericAmountInr > 0 && (
            <section className="rounded-2xl bg-white/[0.03] border border-white/[0.05] px-4 py-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35 mb-3">
                Summary
              </p>
              <div className="space-y-2.5 text-[13px]">
                <BreakdownRow label="Monthly investment" value={dispFromInr(numericAmountInr, 2)} />
                <BreakdownRow label="Estimated charges" value={`− ${dispFromInr(charges.total, 2)}`} muted />
                <div className="h-px bg-white/[0.05] my-1" />
                <BreakdownRow
                  label="Net invested"
                  value={dispFromInr(netAmountInr, 2)}
                  accent
                />
                <BreakdownRow
                  label="Estimated units"
                  value={
                    estimatedUnits != null
                      ? `${estimatedUnits.toLocaleString('en-IN', {
                          minimumFractionDigits: assetType === 'crypto' ? 6 : 4,
                          maximumFractionDigits: assetType === 'crypto' ? 6 : 4,
                        })} ${assetType === 'crypto' ? activeSymbol.replace(/USDT$/i, '') || 'units' : 'shares'}`
                      : 'Calculating…'
                  }
                  muted
                />
                <BreakdownRow label="Frequency" value="Monthly" muted />
                <BreakdownRow label="Next execution" value={nextExecLabel} muted />
              </div>
            </section>
          )}

          {/* CTA */}
          {sipLimitReached ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-amber-500/[0.08] border border-amber-500/20">
                <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-[13px] font-semibold text-white">SIP limit reached</p>
                  <p className="text-[11.5px] text-white/55 mt-0.5 leading-snug">
                    You've used all {limits.maxSips} active SIPs on your current plan. Upgrade for more.
                  </p>
                </div>
              </div>
              <Link
                to="/credits"
                onClick={onClose}
                className="w-full h-[54px] flex items-center justify-center rounded-2xl font-semibold text-[15px]
                           bg-gradient-to-b from-primary to-primary/85 text-primary-foreground
                           shadow-[0_10px_30px_-10px_hsl(var(--primary)/0.6),0_0_0_1px_hsl(var(--primary)/0.3)_inset]
                           hover:brightness-110 active:scale-[0.98] transition"
              >
                Upgrade Plan
              </Link>
            </div>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={!isValid || createSip.isPending}
              className="w-full h-[54px] rounded-2xl font-semibold text-[15px] tracking-tight
                         bg-gradient-to-b from-primary to-primary/85 text-primary-foreground
                         shadow-[0_10px_30px_-10px_hsl(var(--primary)/0.6),0_0_0_1px_hsl(var(--primary)/0.3)_inset]
                         hover:brightness-110 active:scale-[0.98]
                         disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:brightness-100
                         transition"
            >
              {createSip.isPending ? 'Starting SIP…' : 'Start SIP'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function BreakdownRow({ label, value, muted, accent }: { label: string; value: string; muted?: boolean; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={muted ? 'text-white/40' : 'text-white/60'}>{label}</span>
      <span
        className={`font-mono tabular-nums ${
          accent ? 'text-primary font-semibold' : muted ? 'text-white/55' : 'text-white/90 font-medium'
        }`}
      >
        {value}
      </span>
    </div>
  );
}
