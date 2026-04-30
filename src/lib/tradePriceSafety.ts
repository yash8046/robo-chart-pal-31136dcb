import type { YahooResponse } from '@/lib/yahooFinance';

const INDIAN_INDICES = new Set(['^NSEI', '^BSESN', '^NSEBANK']);

export type PriceSource = 'live-api' | 'live-websocket' | 'cache';

export interface FreshPrice {
  price: number;
  timestamp: number;
  source: PriceSource;
}

function zonedParts(timeZone: string, timestamp = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, weekday: 'short',
  }).formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find(p => p.type === type)?.value || '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: get('weekday'),
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

export function isIndianYahooSymbol(yahooSymbol?: string) {
  return !!yahooSymbol && (yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.has(yahooSymbol));
}

export function isStockMarketOpen(yahooSymbol?: string, region?: 'IN' | 'US') {
  const isIN = region === 'IN' || isIndianYahooSymbol(yahooSymbol);
  const zone = isIN ? 'Asia/Kolkata' : 'America/New_York';
  const p = zonedParts(zone);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const minutes = p.hour * 60 + p.minute;
  return isIN
    ? minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30
    : minutes >= 9 * 60 + 30 && minutes <= 16 * 60;
}

export function assertFreshStockQuote(resp: YahooResponse, yahooSymbol?: string, region?: 'IN' | 'US'): FreshPrice {
  if (!isStockMarketOpen(yahooSymbol || resp.symbol, region)) {
    throw new Error('Market is closed. Market orders are blocked until the next session opens.');
  }

  const price = Number(resp.regularMarketPrice || 0);
  const timestamp = Number(resp.regularMarketTime || 0) * 1000;
  if (!Number.isFinite(price) || price <= 0 || !timestamp) {
    throw new Error('Live market price unavailable. Please refresh and try again.');
  }

  const zone = isIndianYahooSymbol(yahooSymbol || resp.symbol) || region === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
  const quoteDate = zonedParts(zone, timestamp).dateKey;
  const currentDate = zonedParts(zone).dateKey;
  const ageMs = Date.now() - timestamp;

  if (quoteDate !== currentDate || ageMs < -60_000 || ageMs > 15 * 60_000) {
    throw new Error('Stale market price detected. Please wait for a fresh live tick.');
  }

  return { price, timestamp, source: 'live-api' };
}

/**
 * Returns the last known price from a Yahoo response without enforcing freshness or
 * market-open checks. Used for after-hours order queuing where we accept the most
 * recent close price and let a pending order execute when the market reopens.
 */
export function lastKnownStockPrice(resp: YahooResponse): FreshPrice | null {
  const price = Number(resp.regularMarketPrice || 0);
  if (!Number.isFinite(price) || price <= 0) return null;
  const timestamp = Number(resp.regularMarketTime || 0) * 1000 || Date.now();
  return { price, timestamp, source: 'cache' };
}

export function assertFreshCryptoTicker(ticker: any): FreshPrice {
  const price = Number(ticker?.lastPrice || 0);
  const timestamp = Number(ticker?.closeTime || Date.now());
  if (!Number.isFinite(price) || price <= 0 || !timestamp || Date.now() - timestamp > 60_000) {
    throw new Error('Fresh crypto price unavailable. Please refresh and try again.');
  }
  return { price, timestamp, source: 'live-api' };
}

export function logTradePrice(meta: { market: 'stock' | 'crypto'; symbol: string; side: string; price: number; timestamp: number; source: PriceSource }) {
  console.info('[TradeExecutionPrice]', {
    ...meta,
    priceTime: new Date(meta.timestamp).toISOString(),
    ageMs: Date.now() - meta.timestamp,
  });
}