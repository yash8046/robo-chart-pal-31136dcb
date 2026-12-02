// Shared SPAN+exposure margin helper.
//
// Called by:
//   - fno-span-margin   (edge function the client hits for display)
//   - fno-paper         (uses the total as the authoritative amount to block
//                        when opening a position, so the server-side lock
//                        matches the ticket's displayed margin)
//
// Proxies Zerodha's public /margin-calculator/SPAN with an in-process cache.
// Methodology matches NSE SPAN — numbers are within rupees of what Upstox
// (what ZeroStake displays) returns.
//
// Keep this module network-light: callers hit it on the hot path (every
// open_position). The cache absorbs repeat calls for the same instrument.

import type { FnoInstrument } from './instruments.ts';
import type { PricedLeg } from './strategy.ts';

const UPSTREAM = 'https://zerodha.com/margin-calculator/SPAN';
const CACHE_TTL_MS = 10 * 60_000;
const UPSTREAM_TIMEOUT_MS = 8_000;

export interface SpanLeg {
  exchange: 'NFO' | 'BFO' | 'MCX' | 'CDS';
  product: 'OPT' | 'FUT';
  scrip: string;
  option_type?: 'CE' | 'PE';
  strike_price?: number;
  qty: number;
  trade: 'buy' | 'sell';
}

export interface SpanLegResult {
  span: number;
  exposure: number;
  spread: number;
  total: number;
  net_option_value: number;
}

export interface SpanBasketResult {
  total: SpanLegResult;
  per_leg: Array<SpanLegResult | null>;
}
interface CacheEntry { result: SpanBasketResult; at: number }
const cache = new Map<string, CacheEntry>();

const r2 = (n: number) => Math.round(n * 100) / 100;
const legKey = (leg: SpanLeg) =>
  [leg.exchange, leg.product, leg.scrip, leg.option_type ?? '', leg.strike_price ?? '', leg.qty, leg.trade].join('|');
const basketKey = (legs: SpanLeg[]) => legs.map(legKey).sort().join('||');

/** 2-digit year + 3-letter month, uppercase. "2026-12-29" → "26DEC". */
export function scripDate(expiry: string): string {
  const [y, m] = expiry.split('-').map((n) => parseInt(n, 10));
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  return `${String(y).slice(-2)}${months[m - 1]}`;
}

export function scripFor(symbol: string, expiry: string): string {
  return `${symbol.toUpperCase()}${scripDate(expiry)}`;
}

/** Decide Zerodha exchange code from instrument.kind + symbol. */
export function exchangeFor(inst: FnoInstrument): SpanLeg['exchange'] {
  if (inst.kind === 'commodity') return 'MCX';
  if (inst.kind === 'currency') return 'CDS';
  if (inst.symbol === 'SENSEX' || inst.symbol === 'BANKEX') return 'BFO';
  return 'NFO';
}

/** POST all legs in one request so Zerodha's calculator applies spread
 *  benefit for defined-risk structures (bear-call, iron condor, etc.).
 *  Returns per-leg `last`-shape rows + aggregate `total`. */
async function fetchBasket(legs: SpanLeg[], signal: AbortSignal): Promise<SpanBasketResult | null> {
  const params = new URLSearchParams();
  params.append('action', 'calculate');
  for (const leg of legs) {
    params.append('exchange[]', leg.exchange);
    params.append('product[]', leg.product);
    params.append('scrip[]', leg.scrip);
    params.append('option_type[]', leg.option_type ?? 'CE');
    params.append('strike_price[]', leg.strike_price != null ? String(leg.strike_price) : '');
    params.append('qty[]', String(leg.qty));
    params.append('trade[]', leg.trade);
  }
  const res = await fetch(UPSTREAM, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'User-Agent': 'Mozilla/5.0 (compatible; AlgoInsightMarginProxy/1.0)',
      Accept: 'application/json, text/plain, */*',
    },
    body: params.toString(),
    signal,
  });
  if (!res.ok) return null;
  // Zerodha returns { total: {...}, last: {...} } for a single-leg POST
  // (where `total` == `last`), but a multi-leg POST returns an ARRAY of
  // per-leg shapes and the aggregate in `total`. Normalise both shapes.
  const data = await res.json().catch(() => null) as
    | { total?: { span?: number; exposure?: number; spread?: number; total?: number; netoptionvalue?: number }; last?: unknown }
    | null;
  const t = data?.total;
  if (!t || typeof t.total !== 'number') return null;
  const normLeg = (r: { span?: number; exposure?: number; spread?: number; total?: number; netoptionvalue?: number } | null | undefined): SpanLegResult | null => {
    if (!r || typeof r.total !== 'number') return null;
    return {
      span: r2(r.span ?? 0),
      exposure: r2(r.exposure ?? 0),
      spread: r2(r.spread ?? 0),
      total: r2(r.total ?? 0),
      net_option_value: r2(r.netoptionvalue ?? 0),
    };
  };
  // For a single-leg call Zerodha only returns one `last` object. For a
  // multi-leg call we don't currently parse the per-leg table (not shipped
  // in the public endpoint's JSON for all shapes). Each leg row falls back
  // to null so callers rely on the aggregate; UI shows the basket total.
  const perLeg: Array<SpanLegResult | null> = legs.length === 1
    ? [normLeg(data?.last as never)]
    : legs.map(() => null);
  return { total: normLeg(t) ?? { span: 0, exposure: 0, spread: 0, total: 0, net_option_value: 0 }, per_leg: perLeg };
}

/** Basket margin with 10-min cache. Single-leg calls remain fast because
 *  the cache key is order-independent. */
export async function marginForBasket(legs: SpanLeg[], signal?: AbortSignal): Promise<{ result: SpanBasketResult | null; stale: boolean; at: number }> {
  if (!legs.length) return { result: { total: { span: 0, exposure: 0, spread: 0, total: 0, net_option_value: 0 }, per_leg: [] }, stale: false, at: Date.now() };
  const key = basketKey(legs);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) {
    return { result: hit.result, stale: now - hit.at > 60_000, at: hit.at };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    const fresh = await fetchBasket(legs, ctrl.signal);
    if (fresh) {
      cache.set(key, { result: fresh, at: now });
      if (cache.size > 500) {
        const cutoff = now - CACHE_TTL_MS;
        for (const [k, v] of cache) if (v.at < cutoff) cache.delete(k);
      }
      return { result: fresh, stale: false, at: now };
    }
  } catch {
    // Serve stale cache if present, else null.
  } finally {
    clearTimeout(timer);
  }
  if (hit) return { result: hit.result, stale: true, at: hit.at };
  return { result: null, stale: false, at: now };
}

/** Back-compat shim for single-leg callers (edge function). */
export async function marginForLeg(leg: SpanLeg, signal?: AbortSignal): Promise<{ result: SpanLegResult | null; stale: boolean; at: number }> {
  const b = await marginForBasket([leg], signal);
  return { result: b.result?.total ?? null, stale: b.stale, at: b.at };
}

/** Build SpanLeg[] from priced ledger legs + instrument/expiry context. */
export function toSpanLegs(legs: PricedLeg[], inst: FnoInstrument, expiry: string): SpanLeg[] {
  const exchange = exchangeFor(inst);
  const scrip = scripFor(inst.symbol, expiry);
  return legs.map((l) => ({
    exchange,
    product: l.kind === 'future' ? 'FUT' : 'OPT',
    scrip,
    option_type: l.kind === 'option' ? l.optionType : undefined,
    strike_price: l.kind === 'option' ? l.strike : undefined,
    qty: l.lots * inst.lotSize,
    trade: l.side,
  }));
}

/** Total SPAN+exposure margin across all legs, or null if the proxy failed
 *  and nothing was cached. Callers should fall back to the ledger heuristic
 *  on null.
 *
 *  All legs — including option BUYs — are sent to the calculator so that
 *  spread structures (bear-call, iron condor, etc.) get the correct
 *  spread-benefit reduction. Zerodha returns 0 total for a pure option BUY
 *  single-leg basket (the premium itself is already debited as cash by the
 *  ledger), so this is additive, not double-counted.
 *
 *  Returns 0 (not null) when the basket is empty or when all legs are
 *  BUY options and the calculator returns 0 margin. */
export async function totalSpanMargin(legs: PricedLeg[], inst: FnoInstrument, expiry: string): Promise<number | null> {
  if (!legs.length) return 0;
  const allBuyOptions = legs.every((l) => l.kind === 'option' && l.side === 'buy');
  if (allBuyOptions) return 0; // ledger already handles premium debit; no margin to block.
  const spanLegs = toSpanLegs(legs, inst, expiry);
  const basket = await marginForBasket(spanLegs);
  if (!basket.result) return null;
  return r2(basket.result.total.total);
}
