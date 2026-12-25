let cachedRate: number | null = null;
let lastFetch = 0;
const CACHE_TTL = 60000; // 1 minute for live feel

// Prioritized: forex APIs first (accurate mid-market rate), then crypto fallbacks
const RATE_APIS = [
  {
    // Free forex API - actual USD/INR mid-market rate
    url: 'https://open.er-api.com/v6/latest/USD',
    parse: (data: any) => data?.rates?.INR,
  },
  {
    // Another free forex source
    url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    parse: (data: any) => data?.usd?.inr,
  },
  {
    // CoinGecko USDT→INR (crypto rate, slight premium)
    url: 'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=inr',
    parse: (data: any) => data?.tether?.inr,
  },
  {
    // Binance USDT/INR (P2P rate, can have larger premium - last resort)
    url: 'https://data-api.binance.vision/api/v3/ticker/price?symbol=USDTINR',
    parse: (data: any) => parseFloat(data.price),
  },
];

export function getCachedUsdToInrRate(): number {
  return cachedRate ?? 85.5;
}

export async function getUsdToInrRate(): Promise<number> {
  if (cachedRate && Date.now() - lastFetch < CACHE_TTL) return cachedRate;

  for (const api of RATE_APIS) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(api.url, { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) {
        const data = await res.json();
        const rate = api.parse(data);
        if (rate && rate > 50 && rate < 200) {
          cachedRate = rate;
          lastFetch = Date.now();
          return cachedRate;
        }
      }
    } catch {}
  }

  // Fallback
  cachedRate = cachedRate || 85.5;
  lastFetch = Date.now();
  return cachedRate;
}

// Auto-refresh rate every 60s
let refreshInterval: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(rate: number) => void>();

export function subscribeToRate(cb: (rate: number) => void): () => void {
  listeners.add(cb);
  if (!refreshInterval) {
    refreshInterval = setInterval(async () => {
      const rate = await getUsdToInrRate();
      listeners.forEach(fn => fn(rate));
    }, 60000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  };
}

// ───── Active display currency (set by useUserRegion) ─────
// All format* helpers below take values stored in INR (the app's internal unit)
// and convert + re-symbol when active = USD. This lets a single hook switch
// every label across the app without prop drilling.
type ActiveCurrency = 'INR' | 'USD';
let _activeCurrency: ActiveCurrency = (typeof localStorage !== 'undefined'
  && (localStorage.getItem('display_currency') as ActiveCurrency)) || 'INR';
const currencyListeners = new Set<(c: ActiveCurrency) => void>();

export function setActiveCurrency(c: ActiveCurrency) {
  if (_activeCurrency === c) return;
  _activeCurrency = c;
  try { localStorage.setItem('display_currency', c); } catch {}
  currencyListeners.forEach(fn => fn(c));
}
export function getActiveCurrency(): ActiveCurrency { return _activeCurrency; }
export function subscribeToCurrency(cb: (c: ActiveCurrency) => void): () => void {
  currencyListeners.add(cb);
  return () => { currencyListeners.delete(cb); };
}

// Virtual paper-trading CASH BALANCE is denominated at a FIXED 1 USD = 100 INR
// peg so a fresh global account always shows exactly $100,000 (= ₹1 Cr) and
// the cash balance never drifts with the live FX rate. All OTHER monetary
// values (holdings value, P&L, stock & crypto prices, fundamentals) use the
// LIVE mid-market rate so they reflect real market value when switching
// regions. Cash uses peg; everything else uses live.
export const VIRTUAL_USD_INR_RATE = 100;

// Live-rate converter — used for holdings, P&L, prices, fundamentals.
function inrToActive(val: number): { v: number; sym: string; locale: string } {
  if (_activeCurrency === 'USD') {
    const rate = cachedRate ?? 85.5;
    return { v: val / rate, sym: '$', locale: 'en-US' };
  }
  return { v: val, sym: '₹', locale: 'en-IN' };
}

// Peg converter — used ONLY for cash balance displays.
function inrToActiveCash(val: number): { v: number; sym: string; locale: string } {
  if (_activeCurrency === 'USD') {
    return { v: val / VIRTUAL_USD_INR_RATE, sym: '$', locale: 'en-US' };
  }
  return { v: val, sym: '₹', locale: 'en-IN' };
}

/** "-₹8.80", never "₹-8.80". */
const money = (sym: string, v: number, locale: string, digits: number, minDigits = digits) =>
  `${v < 0 ? '-' : ''}${sym}${Math.abs(v).toLocaleString(locale, { minimumFractionDigits: minDigits, maximumFractionDigits: digits })}`;

export function formatINR(val: number): string {
  const { v, sym, locale } = inrToActive(val);
  return money(sym, v, locale, 2);
}

/**
 * Exact-amount display of an INR value (auto-switches to USD when active=USD).
 * Uses LIVE mid-market exchange rate for accurate market-value display of
 * holdings, P&L and portfolio totals when switching regions.
 *
 * For CASH BALANCE displays, use {@link formatCashINR} instead — cash is
 * pegged at 1 USD = 100 INR so virtual balances stay stable across regions.
 */
export function formatCompactINR(val: number): string {
  const { v, sym, locale } = inrToActive(val);
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  return `${sign}${sym}${abs.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Plain symbol + number (no decimals option). Live rate. */
export function formatMoneyINR(val: number, opts: { decimals?: number } = {}): string {
  const { v, sym, locale } = inrToActive(val);
  const d = opts.decimals ?? 2;
  return money(sym, v, locale, d);
}

/**
 * Cash balance formatter — uses the FIXED 1 USD = 100 INR peg.
 * Use this for "Cash Available" / wallet balance displays so virtual cash
 * stays stable when toggling region (₹1 Cr ↔ $100,000), independent of the
 * live FX rate. Order-debit math (`balance - totalDebit`) also uses peg so
 * pass the result through here too.
 */
export function formatCashINR(val: number, opts: { decimals?: number } = {}): string {
  const { v, sym, locale } = inrToActiveCash(val);
  const d = opts.decimals ?? 2;
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  return `${sign}${sym}${abs.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}


export function currentCurrencySymbol(): string {
  return _activeCurrency === 'USD' ? '$' : '₹';
}

/**
 * Format a price whose source currency may differ (e.g. US stock price is USD,
 * Indian stock price is INR). Converts to the user's active display currency.
 */
export function formatPrice(
  val: number,
  sourceCurrency: 'INR' | 'USD',
  opts: { decimals?: number; minDecimals?: number } = {},
): string {
  const rate = cachedRate ?? 85.5;
  let v = val;
  if (sourceCurrency !== _activeCurrency) {
    if (sourceCurrency === 'USD' && _activeCurrency === 'INR') v = val * rate;
    else if (sourceCurrency === 'INR' && _activeCurrency === 'USD') v = val / rate;
  }
  const sym = _activeCurrency === 'USD' ? '$' : '₹';
  const locale = _activeCurrency === 'USD' ? 'en-US' : 'en-IN';
  const d = opts.decimals ?? 2;
  // Default minDecimals = decimals so 978 shows as 978.00 and 978.3 as
  // 978.30 — no horizontal jitter and always consistent precision.
  // Callers can pass {minDecimals: 0} to opt out (e.g. whole-rupee
  // milestone counters).
  const mn = opts.minDecimals ?? d;
  return money(sym, v, locale, d, mn);
}

/**
 * Format an INR-source price into the user's active display currency.
 * Use this in notification/toast text so amounts honour the account region
 * (₹ for India accounts, $ for global accounts) instead of always showing ₹.
 */
export function formatAccountPriceFromInr(inrVal: number, opts: { decimals?: number } = {}): string {
  return formatPrice(inrVal, 'INR', opts);
}

/** Format a USD-source price into the user's active display currency. */
export function formatAccountPriceFromUsd(usdVal: number, opts: { decimals?: number } = {}): string {
  return formatPrice(usdVal, 'USD', opts);
}

/**
 * Format a value in an EXPLICIT currency, ignoring the user's current active
 * display currency. Use this for notifications/toasts tied to an order that was
 * placed in a specific currency — the alert must show the same currency the
 * user saw at placement, even if they later switch region/display.
 *
 * `val` is interpreted as already being in `currency`. No FX conversion is done.
 */
export function formatInCurrency(
  val: number,
  currency: 'INR' | 'USD',
  opts: { decimals?: number } = {},
): string {
  const sym = currency === 'USD' ? '$' : '₹';
  const locale = currency === 'USD' ? 'en-US' : 'en-IN';
  const d = opts.decimals ?? 2;
  const safe = Number.isFinite(val) ? val : 0;
  return sym + safe.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: d });
}

