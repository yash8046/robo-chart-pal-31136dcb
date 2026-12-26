/**
 * Last-known price cache.
 *
 * Persists the most recent valid price for any asset (stock / crypto) in
 * localStorage so the UI can render a meaningful number while a fresh quote
 * is being fetched — instead of flashing $0 / ₹0 and then snapping to the
 * real value, components show the previous price and animate to the new one.
 *
 * Keys are caller-provided and should be stable (e.g. "stock:AAPL",
 * "crypto:BTCUSDT") so they survive across navigations.
 */

const KEY_PREFIX = 'lastPrice:v1:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface Entry {
  v: number; // price
  t: number; // timestamp (ms)
}

function safeParse(raw: string | null): Entry | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (typeof obj?.v === 'number' && Number.isFinite(obj.v) && obj.v > 0) return obj as Entry;
  } catch {}
  return null;
}

export function getLastPrice(cacheKey: string, maxAge = MAX_AGE_MS): number | null {
  if (!cacheKey || typeof window === 'undefined') return null;
  const entry = safeParse(localStorage.getItem(KEY_PREFIX + cacheKey));
  if (!entry) return null;
  if (Date.now() - entry.t > maxAge) return null;
  return entry.v;
}

export function setLastPrice(cacheKey: string, price: number): void {
  if (!cacheKey || typeof window === 'undefined') return;
  if (!Number.isFinite(price) || price <= 0) return;
  try {
    localStorage.setItem(KEY_PREFIX + cacheKey, JSON.stringify({ v: price, t: Date.now() }));
  } catch {}
}

/* -------------------------------------------------------------------------
 * Quote cache — price + change, so cards can render the last known values
 * (including the up/down colour) instead of "0" while a quote is in flight.
 * ---------------------------------------------------------------------- */

const QUOTE_PREFIX = 'lastQuote:v1:';

export interface CachedQuote {
  price: number;
  change: number;
  changeAmount?: number;
  /** Currency of the price. Missing in entries of older versions. */
  currency?: 'INR' | 'USD';
}

export function getLastQuote(cacheKey: string, maxAge = MAX_AGE_MS): CachedQuote | null {
  if (!cacheKey || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(QUOTE_PREFIX + cacheKey);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (typeof obj?.p !== 'number' || !Number.isFinite(obj.p) || obj.p <= 0) return null;
    if (typeof obj?.t !== 'number' || Date.now() - obj.t > maxAge) return null;
    return {
      price: obj.p,
      change: Number.isFinite(obj.c) ? obj.c : 0,
      changeAmount: Number.isFinite(obj.a) ? obj.a : undefined,
      currency: obj.u === 'INR' || obj.u === 'USD' ? obj.u : undefined,
    };
  } catch {
    return null;
  }
}

export function setLastQuote(cacheKey: string, quote: CachedQuote): void {
  if (!cacheKey || typeof window === 'undefined') return;
  if (!Number.isFinite(quote.price) || quote.price <= 0) return;
  try {
    localStorage.setItem(
      QUOTE_PREFIX + cacheKey,
      JSON.stringify({ p: quote.price, c: quote.change, a: quote.changeAmount, u: quote.currency, t: Date.now() }),
    );
  } catch {}
}
