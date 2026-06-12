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
    url: 'https://api.binance.com/api/v3/ticker/price?symbol=USDTINR',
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

// Virtual paper-trading accounts are denominated at a FIXED 1 USD = 100 INR
// peg so a fresh global account always shows exactly $100,000 (= ₹1 Cr) and
// the cash balance never drifts with the live FX rate. The live `cachedRate`
// is still used for `formatPrice` (real market quotes) but balances/PnL stored
// in INR convert through this fixed peg.
export const VIRTUAL_USD_INR_RATE = 100;

function inrToActive(val: number): { v: number; sym: string; locale: string } {
  if (_activeCurrency === 'USD') {
    return { v: val / VIRTUAL_USD_INR_RATE, sym: '$', locale: 'en-US' };
  }
  return { v: val, sym: '₹', locale: 'en-IN' };
}

export function formatINR(val: number): string {
  const { v, sym, locale } = inrToActive(val);
  return sym + v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Exact-amount display of an INR value (auto-switches to USD when active=USD).
 * Previously abbreviated to K/L/Cr/M/B — that created a vague impression of
 * holdings, P&L, locked cash and available balance. Per product rule, all
 * money in portfolios, holdings, positions, orders and balances must show
 * the full amount with thousands separators (e.g. ₹12,34,567.89).
 *
 * Kept the original function name so every existing caller (Portfolio,
 * Positions, OpenOrders, CryptoPositions, TradeBottomSheet, AISignals,
 * PortfolioSummary, etc.) is upgraded automatically.
 */
export function formatCompactINR(val: number): string {
  const { v, sym, locale } = inrToActive(val);
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  return `${sign}${sym}${abs.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Plain symbol + number (no decimals option). */
export function formatMoneyINR(val: number, opts: { decimals?: number } = {}): string {
  const { v, sym, locale } = inrToActive(val);
  const d = opts.decimals ?? 2;
  return sym + v.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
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
  opts: { decimals?: number } = {},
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
  return sym + v.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: d });
}
