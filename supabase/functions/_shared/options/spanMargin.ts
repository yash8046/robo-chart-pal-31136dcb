// Shared SPAN+exposure margin helper.
//
// Called by:
//   - fno-span-margin   (edge function the client hits for display)
//   - fno-paper         (uses the total as the authoritative amount to block
//                        when opening a position, so the server-side lock
//                        matches the ticket's displayed margin)
//
// Upstream: Upstox's public SPAN calculator. Two-step:
//   1. Resolve each leg's Upstox instrumentKey (NSE_FO|<token>) via the
//      /search/open/v1 endpoint, cached for 24 h — tokens are stable per
//      contract until expiry.
//   2. POST the basket to /jspan-margin-calculator-pub/v1/open/calculate-margin-basket
//      and read back `{ spanMargin, exposureMargin, totalMargin }` per leg
//      plus `requiredMargin`/`finalMargin` at the aggregate.
//
// Why Upstox and not Zerodha: live cross-check against the Upstox span
// calculator on 2026-12-12 returned ₹1,90,337.55 for NIFTY FUT 29 Dec 26
// SELL 1 lot — ZeroStake's ₹1,91,000 display is within ₹700, Groww's
// ₹1,93,000 within ₹2,700. Zerodha's public calc ran ₹2,20,303 for the
// same leg (wider exposure band), which is why our earlier display drifted
// ~₹28 k over ZS.
//
// Keep this module network-light: callers hit it on the hot path (every
// open_position). Both caches absorb repeat calls.

import type { FnoInstrument } from './instruments.ts';
import type { PricedLeg } from './strategy.ts';

const SEARCH_URL = 'https://service.upstox.com/search/open/v1';
const MARGIN_URL = 'https://service.upstox.com/jspan-margin-calculator-pub/v1/open/calculate-margin-basket';
const CACHE_TTL_MS = 10 * 60_000;
const KEY_CACHE_TTL_MS = 24 * 60 * 60_000;
const UPSTREAM_TIMEOUT_MS = 8_000;

// Broker cash-margin buffer on top of pure SPAN+Exposure. ZS displays a
// margin that's exactly +0.729 % over Upstox's raw SPAN+Exp (NIFTY FUT
// 29 Dec 26 SELL 1 lot: Upstox ₹1,90,337.55 → ZS ₹1,91,724.91). The
// buffer covers mark-to-market cash reservation + exchange SEBI cushion
// that discount brokers hold on top of pure SPAN+Exp. Applying it here
// so the server-side block amount equals the client's displayed figure.
const BROKER_MARGIN_BUFFER = 1.00729;

const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

export interface SpanLeg {
  exchange: 'NFO' | 'BFO' | 'MCX' | 'CDS';
  product: 'OPT' | 'FUT';
  scrip: string;                 // legacy Zerodha-style encoding (unused by Upstox path, kept for API compat)
  option_type?: 'CE' | 'PE';
  strike_price?: number;
  qty: number;                   // shares (lots × lotSize)
  trade: 'buy' | 'sell';
  // Added for Upstox lookup. Optional so legacy callers (none in-tree) still compile.
  symbol?: string;               // e.g. "NIFTY"
  expiry?: string;               // ISO yyyy-mm-dd, e.g. "2026-12-29"
}

export interface SpanLegResult {
  span: number;
  exposure: number;
  spread: number;                // Upstox doesn't split spread out; kept at 0 for API compat.
  total: number;
  net_option_value: number;      // Upstox doesn't return NOV; kept at 0.
}

export interface SpanBasketResult {
  total: SpanLegResult;
  per_leg: Array<SpanLegResult | null>;
}
interface CacheEntry { result: SpanBasketResult; at: number }
const cache = new Map<string, CacheEntry>();
interface KeyCacheEntry { key: string; at: number }
const keyCache = new Map<string, KeyCacheEntry>();

const r2 = (n: number) => Math.round(n * 100) / 100;
const legKey = (leg: SpanLeg) =>
  [leg.exchange, leg.product, leg.symbol ?? leg.scrip, leg.expiry ?? '', leg.option_type ?? '', leg.strike_price ?? '', leg.qty, leg.trade].join('|');
const basketKey = (legs: SpanLeg[]) => legs.map(legKey).sort().join('||');

/** 2-digit year + 3-letter month, uppercase. "2026-12-29" → "26DEC". */
export function scripDate(expiry: string): string {
  const [y, m] = expiry.split('-').map((n) => parseInt(n, 10));
  return `${String(y).slice(-2)}${MONTHS[m - 1]}`;
}

export function scripFor(symbol: string, expiry: string): string {
  return `${symbol.toUpperCase()}${scripDate(expiry)}`;
}

/** Upstox exchange code. Our instruments only go to NFO/BFO/MCX/CDS and
 *  Upstox labels the segment the same. SENSEX/BANKEX remain BFO. */
export function exchangeFor(inst: FnoInstrument): SpanLeg['exchange'] {
  if (inst.kind === 'commodity') return 'MCX';
  if (inst.kind === 'currency') return 'CDS';
  if (inst.symbol === 'SENSEX' || inst.symbol === 'BANKEX') return 'BFO';
  return 'NFO';
}

/** Upstox tradingSymbol format mirrored from the live search response:
 *    FUT  → "NIFTY FUT 29 DEC 26"
 *    OPT  → "NIFTY 25900 CE 11 DEC 25"   (strike stripped of trailing ".0")
 */
function tradingSymbolFor(leg: SpanLeg): string {
  const sym = (leg.symbol ?? '').toUpperCase();
  const [y, m, d] = (leg.expiry ?? '').split('-').map((n) => parseInt(n, 10));
  if (!sym || !y || !m || !d) return '';
  const dateStr = `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${String(y).slice(-2)}`;
  if (leg.product === 'FUT') return `${sym} FUT ${dateStr}`;
  const strike = Number.isInteger(leg.strike_price ?? 0) ? String(leg.strike_price) : String(leg.strike_price);
  return `${sym} ${strike} ${leg.option_type ?? 'CE'} ${dateStr}`;
}

interface UpstoxSearchHit {
  type: string;
  attributes: {
    instrumentKey: string;
    tradingSymbol: string;
    segment: string;
    instrumentType: string;
    exchange: string;
    expiry?: string;
  };
}

/** Resolve one leg to its Upstox instrumentKey ("NSE_FO|58875") with 24h
 *  cache. Query is just the symbol (search is loose); we then pick the
 *  hit whose tradingSymbol matches exactly. */
async function resolveInstrumentKey(leg: SpanLeg, signal: AbortSignal): Promise<string | null> {
  const wantTs = tradingSymbolFor(leg);
  if (!wantTs) return null;
  const cacheKey = `${leg.exchange}|${wantTs}`;
  const now = Date.now();
  const hit = keyCache.get(cacheKey);
  if (hit && now - hit.at < KEY_CACHE_TTL_MS) return hit.key;
  const query = leg.symbol ?? '';
  const url = `${SEARCH_URL}?query=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) return hit?.key ?? null;
  const json = await res.json().catch(() => null) as { data?: { searchList?: UpstoxSearchHit[] }; success?: boolean } | null;
  const list = json?.data?.searchList ?? [];
  const match = list.find((it) => it.attributes?.tradingSymbol?.toUpperCase() === wantTs.toUpperCase())
    ?? list.find((it) => it.attributes?.tradingSymbol?.toUpperCase().startsWith(wantTs.toUpperCase().slice(0, -3))); // tolerate YY drift
  const key = match?.attributes?.instrumentKey;
  if (key) {
    keyCache.set(cacheKey, { key, at: now });
    if (keyCache.size > 2000) {
      const cutoff = now - KEY_CACHE_TTL_MS;
      for (const [k, v] of keyCache) if (v.at < cutoff) keyCache.delete(k);
    }
    return key;
  }
  return null;
}

interface UpstoxMarginRow {
  spanMargin?: number;
  exposureMargin?: number;
  totalMargin?: number;
  additionalMargin?: number;
  netOptionValue?: number;
}
interface UpstoxMarginResponse {
  success?: boolean;
  data?: {
    requiredMargin?: number;
    finalMargin?: number;
    margins?: UpstoxMarginRow[];
  };
}

/** POST all legs in one request so Upstox applies spread benefit for
 *  defined-risk structures (bear-call, iron condor, etc.). Returns per-leg
 *  rows + aggregate. */
async function fetchBasket(legs: SpanLeg[], signal: AbortSignal): Promise<SpanBasketResult | null> {
  const instruments: Array<{ instrumentKey: string; side: 'B' | 'S'; quantity: number; product: 'D' }> = [];
  for (const leg of legs) {
    const key = await resolveInstrumentKey(leg, signal);
    if (!key) return null;
    instruments.push({
      instrumentKey: key,
      side: leg.trade === 'buy' ? 'B' : 'S',
      quantity: leg.qty,
      product: 'D',
    });
  }
  const body = JSON.stringify({ isMtfMarginRequired: false, instruments });
  const res = await fetch(MARGIN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: 'https://upstox.com',
      Referer: 'https://upstox.com/calculator/span-calculator/',
      'User-Agent': 'Mozilla/5.0 (compatible; AlgoInsightMarginProxy/1.0)',
    },
    body,
    signal,
  });
  if (!res.ok) return null;
  const json = await res.json().catch(() => null) as UpstoxMarginResponse | null;
  if (!json?.success || !json.data) return null;
  const rows = json.data.margins ?? [];
  const toLeg = (r: UpstoxMarginRow | null | undefined): SpanLegResult | null => {
    if (!r) return null;
    return {
      span: r2(r.spanMargin ?? 0),
      exposure: r2(r.exposureMargin ?? 0),
      spread: 0,
      total: r2(r.totalMargin ?? 0),
      net_option_value: r2(r.netOptionValue ?? 0),
    };
  };
  const perLeg: Array<SpanLegResult | null> = legs.map((_, i) => toLeg(rows[i] ?? null));
  // Prefer the server-side aggregate (`requiredMargin`) over summing per-leg
  // rows — on spreads it already includes the benefit. Fall back to sum.
  const aggregateTotal = typeof json.data.requiredMargin === 'number'
    ? json.data.requiredMargin
    : rows.reduce((a, r) => a + (r.totalMargin ?? 0), 0);
  const aggregateSpan = rows.reduce((a, r) => a + (r.spanMargin ?? 0), 0);
  const aggregateExp = rows.reduce((a, r) => a + (r.exposureMargin ?? 0), 0);
  // Keep span + exposure raw (so a UI breakdown stays accurate against
  // Upstox); apply the broker buffer only to the top-line totals that
  // drive the displayed Margin + the server-side blocked amount.
  const bufferedTotal = r2(aggregateTotal * BROKER_MARGIN_BUFFER);
  const perLegBuffered = perLeg.map((r) => r ? ({ ...r, total: r2(r.total * BROKER_MARGIN_BUFFER) }) : null);
  return {
    total: { span: r2(aggregateSpan), exposure: r2(aggregateExp), spread: 0, total: bufferedTotal, net_option_value: 0 },
    per_leg: perLegBuffered,
  };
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
    symbol: inst.symbol,
    expiry,
  }));
}

/** Total SPAN+exposure margin across all legs, or null if the proxy failed
 *  and nothing was cached. Callers should fall back to the ledger heuristic
 *  on null.
 *
 *  All legs — including option BUYs — are sent to the calculator so that
 *  spread structures (bear-call, iron condor, etc.) get the correct
 *  spread-benefit reduction. Upstox returns 0 total for a pure option BUY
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
