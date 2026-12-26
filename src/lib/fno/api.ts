import { useCallback, useEffect } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { requestLiveFno } from './liveRequest';
import { sessionOpenFor } from './session';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import type { FnoAccount } from '../../../supabase/functions/_shared/options/ledger';
import type { LegSpec } from '../../../supabase/functions/_shared/options/strategy';
import { snapshotMarket, type ListedContracts } from '../../../supabase/functions/_shared/options/chain';
import type { FnoOrder, OrderEvent, TimeInForce } from '../../../supabase/functions/_shared/options/orders';
import { useFnoSettings } from './config';
import { useSubscription } from '@/hooks/useSubscription';
import { refreshSharedCash } from '@/stores/tradingStore';
import { chainPollSeconds } from '../../../supabase/functions/_shared/options/settings';
import { readSupabaseErrorPayload } from '@/lib/supabaseErrorPayload';
import { isGuestMode, promptAuth } from '@/lib/guestMode';

// Mutation actions on /fno-paper that need a real signed-in account.
// Guests get a sign-in prompt instead of a cryptic 401 toast — this is
// the single-point gate that covers every F&O order path (ticket, trade
// sheet, strategy builder, basket, mobile positions, bottom bar, …) so
// adding a new UI path can't bypass the gate by forgetting to check.
const FNO_MUTATION_ACTIONS = new Set([
  'open', 'close', 'match_pairs', 'reset', 'place_limit', 'place_bracket',
  'modify_amo', 'cancel_order', 'modify_sl_tp', 'fill_orders',
]);

export type { FnoOrder, OrderEvent, TimeInForce };
export interface FnoQuote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback' | 'historical_realized'; ivAsOf?: string; optionTick?: number; futureTick?: number; asOf: number; pricedAt?: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number; lotSizesByExpiry?: Record<string, number>; listed?: ListedContracts }
export type FnoQuoteResult = { status: 'available'; quote: FnoQuote } | { status: 'unavailable'; message: string; retryAfterSeconds: number };
/** What a market order did: lots that closed a holding, lots that opened or added, and the profit booked. */
export interface FnoExecutionResult { closedLots: number; openedLots: number; realized: number | null; price: number | null }
export interface FnoAccountResult { account: FnoAccount; version: number; marketOpen?: boolean; orders?: FnoOrder[]; events?: OrderEvent[]; closed?: { realized: number }; execution?: FnoExecutionResult; matched?: number; settings?: { tradingKill: boolean; marginPct: number } }

export class FnoRequestError extends Error { constructor(message: string, public code?: string) { super(message); } }

async function authedInvoke(name: string, body: Record<string, unknown>) {
  const call = async (token?: string) => supabase.functions.invoke(name, { body, headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new FnoRequestError(isGuestMode() ? 'Sign in to use your F&O practice account.' : 'Please sign in again.', 'unauthorized');
  let result = await call(session.access_token);
  const status = (result.error as { context?: Response } | null)?.context?.status;
  if (status === 401) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session && refreshed.session.user.id === session.user.id) result = await call(refreshed.session.access_token);
  }
  return result;
}

// ── 429 / rate-limit mitigation (ZS pattern: single-flight + backoff) ──
//
// Lovable's fno-paper runs on a shared Supabase edge-function pool with a
// per-project concurrency ceiling. When many tabs / components race on the
// same read action, utilization hits 1.0 and the gateway returns 429. ZS
// avoids this by proxying everything through its own single-flight server
// (super.zerostake.in). We mimic the same pattern client-side:
//   1. Dedupe concurrent READ requests for the same action+payload — only
//      one invocation in flight at a time; later callers await the same
//      promise. Mutations (open/close/place_*/modify_*/cancel_*/reset)
//      are ALWAYS sent fresh so no user action is silently dropped.
//   2. On 429, obey Retry-After with exponential backoff capped at 30s,
//      max 3 retries. During the wait, further callers for the same key
//      join the same waiting promise (no retry storm).
//   3. Treat "fill_orders" as a read for dedup too (safe: the server is
//      idempotent — second concurrent call returns the same board).
const inflight = new Map<string, Promise<unknown>>();
const READ_ACTIONS = new Set(['account', 'quote', 'fill_orders']);

// Cross-tab cache (BroadcastChannel). When tab A fetches `account`, it
// publishes the result; every other tab with an open fno-paper subscription
// consumes it instead of making its own invocation. Mirrors the browser
// layer of ZS's single-flight: one WS per browser profile, many tabs.
const BC_NAME = 'fno-paper-share';
const bc: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BC_NAME) : null;
interface SharedEntry<T = unknown> { value: T; at: number }
const sharedCache = new Map<string, SharedEntry>();
const SHARED_TTL_MS: Record<string, number> = { account: 5_000, fill_orders: 15_000, 'quote:': 3_000 };

function sharedKeyPrefix(key: string): string {
  return key.startsWith('quote:') ? 'quote:' : key;
}

function readShared<T>(key: string): T | null {
  const entry = sharedCache.get(key);
  if (!entry) return null;
  const ttl = SHARED_TTL_MS[sharedKeyPrefix(key)] ?? 0;
  if (ttl > 0 && Date.now() - entry.at > ttl) { sharedCache.delete(key); return null; }
  return entry.value as T;
}

function publishShared<T>(key: string, value: T) {
  sharedCache.set(key, { value, at: Date.now() });
  bc?.postMessage({ key, value, at: Date.now() });
}

bc?.addEventListener('message', (e) => {
  const d = e.data as { key?: string; value?: unknown; at?: number } | null;
  if (!d?.key || typeof d.at !== 'number') return;
  sharedCache.set(d.key, { value: d.value, at: d.at });
});

function dedupKey(body: Record<string, unknown>): string | null {
  const action = typeof body.action === 'string' ? body.action : '';
  if (!READ_ACTIONS.has(action)) return null;
  // Include symbol for quote; the rest are account-wide.
  return action === 'quote' ? `quote:${body.symbol ?? ''}` : action;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function fnoRequest<T>(body: Record<string, unknown>): Promise<T> {
  // Guest short-circuit: never fire the server call for F&O mutations,
  // which would 401 and surface as "Please sign in again". Read-only
  // actions (quote, account) still pass through so Explore and chain
  // UIs keep working for guests.
  if (isGuestMode() && typeof body.action === 'string' && FNO_MUTATION_ACTIONS.has(body.action)) {
    promptAuth('F&O Trading', 'Sign in to place futures and options orders. Market stock and crypto orders work without sign-in.');
    throw new FnoRequestError('Sign in to place F&O orders.', 'guest_blocked');
  }
  const key = dedupKey(body);
  if (key) {
    // Fast path: another tab answered this call recently.
    const cached = readShared<T>(key);
    if (cached !== null) return cached;
    // Same tab, same call in flight — share the promise.
    if (inflight.has(key)) return inflight.get(key) as Promise<T>;
  }

  const run = (async (): Promise<T> => {
    let attempt = 0;
    const maxAttempts = 4;
    while (true) {
      const { data, error } = await authedInvoke('fno-paper', body);
      const status = (error as { context?: Response } | null)?.context?.status;
      if (status === 429 && attempt < maxAttempts - 1) {
        const retryHeader = (error as { context?: Response })?.context?.headers?.get('retry-after');
        const retrySec = Number(retryHeader);
        const waitMs = Number.isFinite(retrySec) && retrySec > 0
          ? Math.min(30_000, retrySec * 1000)
          : Math.min(30_000, 500 * Math.pow(2, attempt) + Math.random() * 400);
        attempt += 1;
        await sleep(waitMs);
        continue;
      }
      if (error) {
        const payload = await readSupabaseErrorPayload(error);
        throw new FnoRequestError(payload?.error ?? error.message, payload?.code);
      }
      if (data?.error) throw new FnoRequestError(data.error, data.code);
      if (data?.status === 'unavailable' && body.action !== 'quote') throw new FnoRequestError(data.message, 'unavailable');
      if (key) publishShared(key, data);
      return data as T;
    }
  })();

  if (key) {
    inflight.set(key, run);
    run.finally(() => { if (inflight.get(key) === run) inflight.delete(key); });
  }
  return run;
}

/**
 * Fetch a FnoQuote-compatible payload from THIS project's fno-live, backed by
 * the upstream. Used when fno-paper on Lovable doesn't know the symbol (MCX commodities
 * are the common case) and as a safety net when fno-paper returns 'unavailable'.
 */
async function fetchLiveQuote(symbol: string): Promise<FnoQuoteResult> {
  try {
    const data = await requestLiveFno<{ status?: string; quote?: FnoQuote; message?: string; retryAfterSeconds?: number }>({ operation: 'quote', underlying: symbol });
    if (!data) return { status: 'unavailable', message: 'Live quote unavailable.', retryAfterSeconds: 30 };
    const d = data as { status?: string; quote?: FnoQuote; message?: string; retryAfterSeconds?: number };
    // A quote without a price is not a quote: every screen divides by or formats it.
    if (!d.quote || !(d.quote.spot > 0) || d.status === 'unavailable') return { status: 'unavailable', message: d.message ?? 'Live quote unavailable.', retryAfterSeconds: d.retryAfterSeconds ?? 30 };
    const inst = findInstrument(symbol);
    const quote: FnoQuote = {
      ...d.quote,
      // Spec-driven fallbacks when the live response omits a field (iv defaults, ticks).
      iv: d.quote.iv ?? inst?.fallbackIv ?? 0.2,
      ivSource: d.quote.iv ? 'historical_realized' : 'fallback',
      lotSize: d.quote.lotSize || inst?.lotSize || 0,
      // The feed measures the step at the lowest strikes, which lie far apart (1500 for NIFTY).
      strikeStep: inst?.strikeStep ?? d.quote.strikeStep ?? 50,
      optionTick: inst?.tickSize,
      futureTick: inst?.tickSize,
      // The feed says "open" while either market trades; this is about this instrument's own.
      marketOpen: sessionOpenFor(symbol),
    };
    return { status: 'available', quote };
  } catch (e) {
    return { status: 'unavailable', message: e instanceof Error ? e.message : 'Live quote unavailable.', retryAfterSeconds: 30 };
  }
}

export async function loadFnoQuote(symbol: string): Promise<FnoQuoteResult> {
  try {
    const res = await fnoRequest<FnoQuoteResult>({ action: 'quote', symbol });
    if (res.status === 'available' && res.quote.spot > 0) return res;
    // fno-paper said unavailable (unknown instrument on Lovable, e.g. MCX) —
    // fall back to this project's the upstream-backed quote.
    return await fetchLiveQuote(symbol);
  } catch (e) {
    // fno-paper threw (unsupported symbol, bad instrument) — try the live path.
    const live = await fetchLiveQuote(symbol);
    if (live.status === 'available') return live;
    throw e;
  }
}

/** Live underlying + model IV; polls at the admin-set interval in session, 60s when closed; paused in background tabs.
 *  `preferExchange` (market screens): MCX contracts come straight from the live feed, at its faster cadence.
 *  Positions leave it off: fno-paper reads the same exchange contracts and sends their prices along
 *  (`listed`), so profit and loss is marked at exactly what the server would fill at. */
export function useFnoQuote(symbol: string, enabled = true, { preferExchange = false } = {}) {
  const queryFor = useFnoQuoteQuery();
  return useQuery(queryFor(symbol, enabled, preferExchange));
}

/** The same quotes for several instruments at once, e.g. everything the account holds. */
export function useFnoQuotes(symbols: string[]): Map<string, FnoQuote> {
  const queryFor = useFnoQuoteQuery();
  const list = [...new Set(symbols)];
  const results = useQueries({ queries: list.map(symbol => queryFor(symbol, true, false)) });
  return new Map(list.flatMap((symbol, i) => {
    const d = results[i].data;
    return d?.status === 'available' ? [[symbol, d.quote] as const] : [];
  }));
}

function useFnoQuoteQuery() {
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  // Cadence tier — not replay authorization. useSubscription has already
  // downgraded the plan string to 'starter' when billing_cycle_end has lapsed,
  // so by the time we see 'pro'/'trader' the subscription is known-active.
  // Using replayCapabilities() here was double-gating on expiresAt and a
  // just-upgraded pro user (where billing_cycle_end hadn't propagated yet)
  // silently stayed on the 5 s free cadence.
  const advanced = plan === 'pro' || plan === 'trader';
  return (symbol: string, enabled: boolean, preferExchange: boolean) => {
    const pollSeconds = chainPollSeconds(settings, advanced, sessionOpenFor(symbol));
    const exchangeFirst = preferExchange && findInstrument(symbol)?.exchange === 'MCX';
    return {
      queryKey: exchangeFirst ? ['fno-quote', symbol, 'exchange'] : ['fno-quote', symbol],
      queryFn: () => (exchangeFirst ? fetchLiveQuote(symbol) : loadFnoQuote(symbol)),
      enabled,
      // No 2 s floor — a hard floor here silently clamped pro's 400 ms cadence
      // to 2 s. Keep a small buffer so refetchInterval isn't marked stale the
      // instant it fires, but let the full tier value through.
      staleTime: Math.max(100, pollSeconds * 1000 - 100),
      refetchInterval: (query: Query<FnoQuoteResult>) => {
        const d = query.state.data;
        if (!d) return chainPollSeconds(settings, advanced, true, true) * 1000;
        if (d.status === 'unavailable') return Math.max(d.retryAfterSeconds, chainPollSeconds(settings, advanced, true, true)) * 1000;
        // AND server's marketOpen with local session check: if either says closed,
        // drop to degraded cadence. Prevents a stale/incorrect server marketOpen=true
        // from keeping the poll at the live tier through the whole evening.
        const openNow = d.quote.marketOpen && sessionOpenFor(symbol);
        return chainPollSeconds(settings, advanced, openNow, query.state.error !== null) * 1000;
      },
      refetchIntervalInBackground: false,
    };
  };
}

export const marketInputs = snapshotMarket;

let cashVersion: number | null = null;
/** F&O shares its cash with stocks and crypto. Every new version of the F&O account means that cash
 *  changed, so all other screens get the new amount. Seeing the same version again reads nothing. */
export function syncSharedCash(result: Pick<FnoAccountResult, 'version'>) {
  if (result.version === cashVersion) return;
  cashVersion = result.version;
  void refreshSharedCash();
}

export function useFnoAccount(enabled = true) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['fno-account'], queryFn: () => fnoRequest<FnoAccountResult>({ action: 'account' }), enabled, staleTime: 30_000 });
  useEffect(() => {
    if (!query.data) return;
    syncSharedCash(query.data);
    if (query.data.orders) client.setQueryData(['fno-orders-active'], query.data.orders.filter(o => o.status === 'pending' || o.status === 'open').length);
  }, [query.data, client]);
  const apply = useCallback((r: FnoAccountResult) => {
    const prev = client.getQueryData<FnoAccountResult>(['fno-account']);
    if (prev && prev.version > r.version) return;
    client.setQueryData(['fno-account'], { ...r, settings: r.settings ?? prev?.settings });
    if (r.orders) client.setQueryData(['fno-orders-active'], r.orders.filter(o => o.status === 'pending' || o.status === 'open').length);
    syncSharedCash(r);
  }, [client]);
  const onError = (e: Error) => { if (e instanceof FnoRequestError && e.code === 'conflict') void client.invalidateQueries({ queryKey: ['fno-account'] }); };
  const v = () => client.getQueryData<FnoAccountResult>(['fno-account'])?.version ?? query.data?.version ?? 0;
  const open = useMutation({ mutationFn: (input: { symbol: string; expiry: string; legs: LegSpec[]; strategyName?: string }) => fnoRequest<FnoAccountResult>({ action: 'open', version: v(), ...input }), onSuccess: apply, onError });
  const close = useMutation({ mutationFn: ({ positionId, lots }: { positionId: string; /** Leave out to close all lots. */ lots?: number }) => fnoRequest<FnoAccountResult>({ action: 'close', version: v(), positionId, ...(lots ? { lots } : {}) }), onSuccess: apply, onError });
  const matchPairs = useMutation({ mutationFn: () => fnoRequest<FnoAccountResult>({ action: 'match_pairs', version: v() }), onSuccess: apply, onError });
  const reset = useMutation({ mutationFn: () => fnoRequest<FnoAccountResult>({ action: 'reset', version: v() }), onSuccess: apply, onError });
  const placeLimit = useMutation({ mutationFn: (input: { symbol: string; expiry: string; leg: LegSpec; limitPrice: number; timeInForce: TimeInForce; amo?: boolean }) => fnoRequest<FnoAccountResult>({ action: 'place_limit', version: v(), ...input }), onSuccess: apply, onError });
  const modifyAmo = useMutation({ mutationFn: (input: { orderId: string; limitPrice: number }) => fnoRequest<FnoAccountResult>({ action: 'modify_amo', version: v(), ...input }), onSuccess: apply, onError });
  const placeBracket = useMutation({ mutationFn: (input: { symbol: string; expiry: string; leg: LegSpec; stopLoss: number; target: number }) => fnoRequest<FnoAccountResult>({ action: 'place_bracket', version: v(), ...input }), onSuccess: apply, onError });
  const cancelOrder = useMutation({ mutationFn: (orderId: string) => fnoRequest<FnoAccountResult>({ action: 'cancel_order', version: v(), orderId }), onSuccess: apply, onError });
  const modifySlTp = useMutation({ mutationFn: (input: { groupId: string; stopLoss: number; target: number }) => fnoRequest<FnoAccountResult>({ action: 'modify_sl_tp', version: v(), ...input }), onSuccess: apply, onError });
  const fillOrders = useMutation({ mutationFn: () => fnoRequest<FnoAccountResult>({ action: 'fill_orders' }), onSuccess: apply });
  return { ...query, open, close, matchPairs, reset, placeLimit, placeBracket, cancelOrder, modifySlTp, modifyAmo, fillOrders };
}

// ---- GTT (good-till-triggered) practice orders ----

export interface GttOrder {
  id: string; user_id: string; group_id: string; gtt_type: 'single' | 'oco';
  instrument: string; expiry: string; kind: 'option' | 'future';
  option_type: 'CE' | 'PE' | null; strike: number | null; side: 'buy' | 'sell';
  lots: number; lot_size: number; trigger_price: number; trigger_dir: 'above' | 'below';
  limit_price: number | null; order_type: 'limit' | 'market';
  status: 'active' | 'triggered' | 'cancelled' | 'expired' | 'rejected';
  expires_at: string; created_at: string; triggered_at: string | null; last_reason: string | null;
}

export interface GttLegInput {
  instrument: string; expiry: string; kind: 'option' | 'future';
  optionType?: 'CE' | 'PE'; strike?: number; side: 'buy' | 'sell'; lots: number;
  triggerPrice: number; triggerDir: 'above' | 'below';
  limitPrice?: number; orderType: 'limit' | 'market';
}

export async function gttRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await authedInvoke('gtt', body);
  if (error) {
    const payload = await readSupabaseErrorPayload(error);
    throw new FnoRequestError(payload?.error ?? error.message, payload?.code);
  }
  if (data?.error) throw new FnoRequestError(data.error, data.code);
  return data as T;
}

export function useGttOrders(enabled = true) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['gtt-orders'], queryFn: () => gttRequest<{ gtts: GttOrder[] }>({ action: 'list' }), enabled, staleTime: 30_000 });
  const done = (message: string) => () => { toast.success(message); void client.invalidateQueries({ queryKey: ['gtt-orders'] }); };
  const fail = (e: Error) => toast.error(e.message);
  const create = useMutation({ mutationFn: (input: { leg: GttLegInput; oco?: GttLegInput; expiresAt?: string }) => gttRequest<{ group_id: string; gtt_ids: string[] }>({ action: 'create', ...input }), onSuccess: done('Trigger set'), onError: fail });
  const modify = useMutation({ mutationFn: (input: { gttId: string; patch: Partial<Pick<GttLegInput, 'triggerPrice' | 'triggerDir' | 'limitPrice' | 'orderType' | 'lots'>> & { expiresAt?: string } }) => gttRequest<{ ok: true }>({ action: 'modify', ...input }), onSuccess: () => { void client.invalidateQueries({ queryKey: ['gtt-orders'] }); } });
  const cancel = useMutation({ mutationFn: (input: { gttId?: string; groupId?: string }) => gttRequest<{ ok: true }>({ action: 'cancel', ...input }), onSuccess: done('Trigger cancelled'), onError: fail });
  return { ...query, create, modify, cancel };
}

import { getActiveCurrency, getCachedUsdToInrRate } from '@/lib/exchangeRate';

// Currency-aware money formatter for the F&O surface. The raw numbers stay
// in INR (Indian F&O is always INR-settled), but the display currency
// follows the user's active-currency selection — so when a USD-region
// account visits /fno, every price / margin / P&L reads as $ using the live
// USD/INR rate. Mirrors how Stocks and Crypto respect active currency.
export const inr = (n: number, digits = 2): string => {
  if (!Number.isFinite(n)) return '—';
  const ccy = getActiveCurrency();
  if (ccy === 'USD') {
    const rate = getCachedUsdToInrRate();
    if (rate > 0) {
      const usd = n / rate;
      return `${usd < 0 ? '-' : ''}$${Math.abs(usd).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
    }
  }
  return `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
/** Empty until the contract's expiry is known, so a loading screen never reads "Invalid Date". */
export const fmtExpiry = (e: string | null | undefined) => {
  const date = new Date(`${e}T12:00:00+05:30`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};
