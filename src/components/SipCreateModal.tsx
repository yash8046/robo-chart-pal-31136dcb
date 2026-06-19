import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Minus, Plus, Calendar, Lock, Search, ArrowUpRight, Info } from 'lucide-react';
import { useCreateSip, useSipPlans } from '@/hooks/useSipData';
import { useSubscription, PLAN_LIMITS } from '@/hooks/useSubscription';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { trackActionForAd } from '@/lib/adService';
import { STOCK_CANDIDATES } from '@/lib/recentlyViewedStocks';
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
  const { user_region, display_currency } = useUserRegion();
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

  const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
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
          const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${pair}`);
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
            : isUsAccountForStocks
              ? cleaned
              : `${cleaned}.NS`;
          const data = await fetchYahooFinanceData(ySym, '1D', false, undefined, true, true);
          const p = data.regularMarketPrice
            || (data.candles?.length ? data.candles[data.candles.length - 1].close : 0);
          if (!cancelled && Number(p) > 0) {
            // For US stocks Yahoo returns USD — convert to INR for the
            // internal estimate so `netAmountInr / priceInr` stays consistent.
            const priceInr = isUsAccountForStocks ? Number(p) * (await getUsdToInrRate()) : Number(p);
            setLivePriceInr(priceInr);
          }
        }
      } catch {/* silent — breakdown still shows charges without units */}
    })();
    return () => { cancelled = true; };
  }, [activeSymbol, assetType, open, isUsAccountForStocks]);

  // ── Cost breakdown (SIP-discounted rates) — always computed in INR. ──
  const chargeMarket = assetType === 'crypto'
    ? 'crypto' as const
    : isUsAccountForStocks ? 'us_stock' as const : 'in_stock' as const;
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
  // The execution clock follows the *stock's* market, not the user's region.
  // An Indian user buying AAPL must see "9:30 AM ET (= 7:00 PM IST)", not
  // "9:30 AM IST". We detect the market from the symbol itself so the dialog
  // is correct regardless of which region the user is signed into.
  //   IN stocks: 09:30 IST (NSE opens 09:15 + 15m)
  //   US stocks: 10:00 ET  (NYSE opens 09:30 + 30m)
  //   Crypto:    09:30 in the user's local zone (24×7)
  const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const symbolForMarket = (activeSymbol || '').toUpperCase().trim();
  const symbolLooksIndian = /\.(NS|BO)$/i.test(symbolForMarket);
  const symbolLooksUs = !symbolLooksIndian && US_STOCK_SET.has(symbolForMarket.replace(/\.(NS|BO)$/i, ''));
  // Fall back to the user-region default when the symbol is unknown.
  const isUsStockSip = assetType === 'stock' && (
    symbolLooksUs || (!symbolLooksIndian && !symbolLooksUs && isUsAccountForStocks)
  );
  const execTz = assetType === 'crypto'
    ? userTz
    : isUsStockSip ? 'America/New_York' : 'Asia/Kolkata';
  const execHour = assetType === 'crypto' ? 9 : isUsStockSip ? 10 : 9;
  const execMinute = assetType === 'crypto' ? 30 : isUsStockSip ? 0 : 30;
  const execLocale = isUsStockSip ? 'en-US' : 'en-IN';

  // Compute the *next* execution moment as a real UTC instant by anchoring
  // 09:15/09:30 in the market's local zone on the chosen monthly day.
  const nextExecDate = useMemo(() => {
    const now = new Date();
    // Helper: build UTC ms for (y, m0, day, hour, min) interpreted in `execTz`.
    const utcFor = (y: number, m0: number, day: number) => {
      const lastDay = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
      const d = Math.min(day, lastDay);
      // Anchor at noon UTC, read back local hh:mm in execTz, then subtract.
      const noonUtc = Date.UTC(y, m0, d, 12, 0, 0);
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: execTz, hour: '2-digit', minute: '2-digit', hour12: false,
      }).formatToParts(new Date(noonUtc));
      const get = (t: string) => Number(parts.find(p => p.type === t)?.value || '0');
      const localMidnight = noonUtc - ((get('hour') % 24) * 60 + get('minute')) * 60_000;
      return localMidnight + (execHour * 60 + execMinute) * 60_000;
    };
    // Try this month first; if already past, roll to next month.
    let y = now.getFullYear();
    let m0 = now.getMonth();
    let ts = utcFor(y, m0, sipDay);
    if (ts <= now.getTime()) {
      m0 += 1;
      if (m0 > 11) { m0 = 0; y += 1; }
      ts = utcFor(y, m0, sipDay);
    }
    return new Date(ts);
  }, [sipDay, execTz, execHour, execMinute]);

  // Pretty label: shown in the USER's LOCAL timezone (what their clock will
  // actually read when the SIP fires) — e.g. an IN user with a US-stock SIP
  // sees "Mon, 16 Jun 2026 · 7:00 PM IST" (= 9:30 AM ET).
  const nextExecLabel = useMemo(() => {
    const userTzTag = (() => {
      try {
        const tzName = new Intl.DateTimeFormat(execLocale, {
          timeZone: userTz, timeZoneName: 'short',
        }).formatToParts(nextExecDate).find(p => p.type === 'timeZoneName')?.value;
        return tzName ? ` ${tzName}` : '';
      } catch { return ''; }
    })();
    const dateStr = new Intl.DateTimeFormat(execLocale, {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: userTz,
    }).format(nextExecDate);
    const timeStr = new Intl.DateTimeFormat(execLocale, {
      hour: 'numeric', minute: '2-digit', hour12: true, timeZone: userTz,
    }).format(nextExecDate);
    return `${dateStr} · ${timeStr}${userTzTag}`;
  }, [nextExecDate, execLocale, userTz]);

  // Header copy — also shown in the user's local clock, with a parenthetical
  // note of the market's own opening time so the relationship is obvious.
  const userClockForExec = new Intl.DateTimeFormat(execLocale, {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: userTz,
  }).format(nextExecDate);
  const userTzShort = (() => {
    try {
      return new Intl.DateTimeFormat(execLocale, {
        timeZone: userTz, timeZoneName: 'short',
      }).formatToParts(nextExecDate).find(p => p.type === 'timeZoneName')?.value || '';
    } catch { return ''; }
  })();
  const marketOpenLabel = assetType === 'crypto'
    ? '24×7'
    : isUsStockSip ? '10:00 AM ET' : '9:30 AM IST';
  const executionTimeText = assetType === 'crypto'
    ? `${userClockForExec}${userTzShort ? ' ' + userTzShort : ''} (crypto runs 24×7)`
    : `${userClockForExec}${userTzShort ? ' ' + userTzShort : ''} (${marketOpenLabel})`;
  const marketLabelForCopy = assetType === 'crypto'
    ? 'markets are always open'
    : isUsStockSip
      ? 'the next US trading day if Wall Street is closed'
      : 'the next trading day if NSE is closed';

  if (!open) return null;



  // start_date stored as today (so first execution = now); sipDay drives next month.
  // Build YYYY-MM-DD directly in LOCAL time to avoid UTC shifting (IST → previous day).
  const buildStartDate = (): string => {
    const now = new Date();
    const lastDayThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const day = Math.min(sipDay, lastDayThisMonth);
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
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
      ? `market:${isUsStockSip ? 'US' : 'IN'}`
      : undefined;
    createSip.mutate({
      asset_type: assetType,
      symbol,
      sip_type: 'fixed',
      monthly_budget: numericAmountInr,
      risk_level: 'medium',
      start_date: buildStartDate(),
      strategy,
    }, {
      onSuccess: () => {
        trackActionForAd('sip');
        onClose();
      },
      onError: (error: Error) => {
        if (error.message.toLowerCase().includes('free plan limit')) {
          toast.error('Free plan limit reached. Upgrade for unlimited SIPs.');
        }
      },
    });
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center">
      <div
        className="absolute inset-0 bg-background/70 backdrop-blur-xl animate-in fade-in duration-300"
        onClick={onClose}
      />

      <div
        className="relative w-full max-w-md max-h-[90dvh] flex flex-col safe-area-bottom
                   rounded-t-3xl sm:rounded-3xl
                   border border-primary/15
                   bg-card/85
                   backdrop-blur-2xl
                   shadow-[0_20px_60px_-20px_hsl(var(--background)/0.9)]
                   animate-in slide-in-from-bottom-4 duration-300"
      >
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

        <div className="relative p-5 space-y-4 overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-xl font-bold text-foreground tracking-tight leading-tight">Start SIP</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Invests on the {sipDay}{getOrdinal(sipDay)} of every month at {executionTimeText} (or {marketLabelForCopy})
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-full bg-muted/40 hover:bg-muted/60 transition-colors active:scale-95"
            >
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          {/* Symbol */}
          {allowSymbolInput ? (
            <div className="space-y-2">
              <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
                {assetType === 'stock' ? 'Search Stock' : 'Symbol'}
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60 pointer-events-none" />
                <input
                  type="text"
                  value={symbolInput}
                  onChange={e => setSymbolInput(e.target.value.toUpperCase().replace(/[^A-Z0-9.&_^ -]/g, ''))}
                  placeholder={assetType === 'stock' ? 'Search by name or symbol' : 'e.g. BTCUSDT'}
                  className="w-full pl-10 pr-4 h-12 rounded-xl bg-muted/30 border border-border/60 text-base font-bold text-foreground placeholder:text-muted-foreground/30 outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15 transition-all"
                />
              </div>

              {/* Search results */}
              {assetType === 'stock' && searchResults.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-xl border border-border/40 bg-muted/10 divide-y divide-border/20">
                  {searchResults.map(s => (
                    <div key={s.symbol} className="flex items-center gap-2 px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => setSymbolInput(s.symbol)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left active:scale-[0.98] transition-transform"
                      >
                        <StockLogo symbol={s.symbol} name={s.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-foreground truncate">{s.symbol}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{s.name}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(`/stock/${s.symbol}?openSip=1`);
                        }}
                        className="flex items-center gap-1 px-2.5 h-8 rounded-lg bg-primary/15 border border-primary/30 text-[10px] font-bold text-primary hover:bg-primary/25 active:scale-95 transition-all"
                      >
                        View <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-1.5">
                {(['stock', 'crypto'] as const).map(t => (
                  <button key={t} type="button" onClick={() => setAssetType(t)}
                    className={`flex-1 h-8 rounded-lg text-[11px] font-semibold transition-all active:scale-95 ${
                      assetType === t
                        ? 'bg-primary/15 text-primary border border-primary/40'
                        : 'bg-muted/20 text-muted-foreground border border-border/30 hover:bg-muted/40'
                    }`}>
                    {t === 'stock' ? 'Stock' : 'Crypto'}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between px-4 h-12 rounded-xl bg-primary/8 border border-primary/20">
              <div>
                <p className="text-[10px] uppercase tracking-[0.18em] text-primary/70 font-semibold">Asset</p>
                <p className="text-base font-bold text-foreground mt-0.5">{defaultSymbol || '—'}</p>
              </div>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                {defaultAssetType === 'stock' ? 'Stock' : 'Crypto'}
              </span>
            </div>
          )}

          {/* Amount stepper */}
          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Monthly Amount
            </label>
            <div className="flex items-center gap-2 p-1.5 h-16 rounded-2xl bg-muted/30 border border-border/60 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition-all">
              <button
                type="button"
                onClick={() => adjustBudget(-STEP)}
                aria-label="Decrease amount"
                className="h-full aspect-square flex items-center justify-center rounded-xl bg-background/40 border border-border/40 text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5 active:scale-90 transition-all"
              >
                <Minus className="w-4 h-4" strokeWidth={2.5} />
              </button>
              <div className="flex-1 flex items-center justify-center gap-1">
                <span className="text-2xl font-bold text-primary">{currencySymbol}</span>
                <input
                  ref={amountRef}
                  type="number"
                  inputMode="numeric"
                  value={budget}
                  onChange={e => setBudget(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  className="bg-transparent text-2xl font-bold text-foreground placeholder:text-muted-foreground/40 outline-none w-full text-center font-mono tracking-tight [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
              <button
                type="button"
                onClick={() => adjustBudget(STEP)}
                aria-label="Increase amount"
                className="h-full aspect-square flex items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-[0_2px_12px_-2px_hsl(var(--primary)/0.5)] hover:brightness-110 active:scale-90 transition-all"
              >
                <Plus className="w-4 h-4" strokeWidth={2.8} />
              </button>
            </div>
            <div className="flex gap-1.5">
              {QUICK_AMOUNTS.map(amt => {
                const active = Number(budget) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setBudget(String(amt))}
                    className={`flex-1 h-8 rounded-lg text-[11px] font-semibold transition-all active:scale-95 ${
                      active
                        ? 'bg-primary/15 text-primary border border-primary/40 shadow-[0_0_12px_-4px_hsl(var(--primary)/0.4)]'
                        : 'bg-muted/20 text-muted-foreground border border-border/30 hover:bg-muted/40 hover:text-foreground'
                    }`}
                  >
                    {isUsd ? `$${amt}` : `₹${amt >= 1000 ? `${amt / 1000}k` : amt}`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* SIP day picker */}
          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Monthly SIP Date
            </label>
            <button
              type="button"
              onClick={() => setShowDayPicker(v => !v)}
              className="w-full flex items-center justify-between px-4 h-12 rounded-xl bg-muted/30 border border-border/60 hover:border-primary/40 transition-all"
            >
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary" />
                <span className="text-sm font-semibold text-foreground">
                  {sipDay}{getOrdinal(sipDay)} of every month
                </span>
              </div>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                {showDayPicker ? 'Done' : 'Change'}
              </span>
            </button>
            {showDayPicker && (
              <div className="grid grid-cols-7 gap-1.5 p-2 rounded-xl bg-muted/20 border border-border/40 animate-in fade-in slide-in-from-top-2 duration-200">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(day => {
                  const active = day === sipDay;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSipDay(day)}
                      className={`h-8 rounded-md text-xs font-semibold transition-all active:scale-90 ${
                        active
                          ? 'bg-primary text-primary-foreground shadow-[0_2px_8px_-2px_hsl(var(--primary)/0.5)]'
                          : 'bg-background/40 text-muted-foreground hover:bg-primary/10 hover:text-foreground'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cost breakdown — what the SIP actually buys after fees */}
          {numericAmountInr > 0 && (
            <div className="space-y-2 rounded-2xl border border-primary/20 bg-primary/[0.04] p-3">
              <div className="flex items-center gap-1.5">
                <Info className="w-3 h-3 text-primary/70" />
                <span className="text-[10px] uppercase tracking-[0.18em] text-primary/80 font-bold">
                  Cost breakdown
                </span>
              </div>
              <div className="space-y-1.5 text-[12px] font-medium">
                <Row label="Monthly SIP amount" value={dispFromInr(numericAmountInr, 2)} />
                <Row
                  label="Estimated charges"
                  value={`− ${dispFromInr(charges.total, 2)}`}
                  tone="muted"
                />
                <div className="border-t border-border/40 my-1" />
                <Row
                  label="Net invested"
                  value={dispFromInr(netAmountInr, 2)}
                  tone="strong"
                />
                <Row
                  label="Estimated units"
                  value={
                    estimatedUnits != null
                      ? `${estimatedUnits.toLocaleString('en-IN', {
                          minimumFractionDigits: assetType === 'crypto' ? 6 : 4,
                          maximumFractionDigits: assetType === 'crypto' ? 6 : 4,
                        })} ${assetType === 'crypto' ? activeSymbol.replace(/USDT$/i, '') || 'units' : 'shares'}`
                      : 'Calculating…'
                  }
                  tone="muted"
                />
                <Row label="Frequency" value="Monthly" tone="muted" />
                <Row label="Next execution" value={nextExecLabel} tone="muted" />
              </div>
              <p className="text-[10px] text-muted-foreground/70 leading-snug pt-0.5">
                Charges include simulated brokerage, exchange &amp; GST (SIP discounted rate).
                Units are calculated from <span className="font-semibold text-foreground/80">net invested</span>, not the full SIP amount.
              </p>
            </div>
          )}

          {/* CTA */}
          {sipLimitReached ? (
            <div className="space-y-2 mt-1">
              <div className="flex items-start gap-2 p-3 rounded-xl bg-warning/10 border border-warning/30">
                <Lock className="w-4 h-4 text-warning flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-xs font-semibold text-foreground">SIP limit reached</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    You've used all {limits.maxSips} active SIPs on your current plan. Upgrade for a higher SIP limit.
                  </p>
                </div>
              </div>
              <Link
                to="/credits"
                onClick={onClose}
                className="w-full h-12 flex items-center justify-center rounded-xl font-semibold text-sm
                           bg-gradient-to-r from-primary to-primary/85
                           text-primary-foreground tracking-wide
                           shadow-[0_4px_20px_-6px_hsl(var(--primary)/0.5)]
                           hover:brightness-110
                           active:scale-[0.97]
                           transition-all duration-150"
              >
                Upgrade Plan
              </Link>
            </div>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={!isValid || createSip.isPending}
              className="w-full h-12 mt-1 rounded-xl font-semibold text-sm
                         bg-gradient-to-r from-primary to-primary/85
                         text-primary-foreground tracking-wide
                         shadow-[0_4px_20px_-6px_hsl(var(--primary)/0.5)]
                         hover:brightness-110
                         active:scale-[0.97]
                         disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:brightness-100
                         transition-all duration-150"
            >
              {createSip.isPending ? 'Starting SIP…' : 'Start SIP'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
