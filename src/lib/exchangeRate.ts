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

function inrToActive(val: number): { v: number; sym: string; locale: string } {
  if (_activeCurrency === 'USD') {
    const rate = cachedRate ?? 85.5;
    return { v: val / rate, sym: '$', locale: 'en-US' };
  }
  return { v: val, sym: '₹', locale: 'en-IN' };
}

export function formatINR(val: number): string {
  const { v, sym, locale } = inrToActive(val);
  return sym + v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Compact display of an INR value, auto-switching to USD ($K/M/B) when active=USD. */
export function formatCompactINR(val: number): string {
  const { v, sym, locale } = inrToActive(val);
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (_activeCurrency === 'USD') {
    if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
    return `${sign}${sym}${abs.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (abs >= 1e7) return `${sign}${sym}${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}${sym}${(abs / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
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
