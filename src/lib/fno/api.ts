import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { fnoSupabase } from '@/integrations/supabase/fnoClient';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { availableCash, type FnoAccount } from '../../../supabase/functions/_shared/options/ledger';
import type { LegSpec } from '../../../supabase/functions/_shared/options/strategy';
import { snapshotMarket } from '../../../supabase/functions/_shared/options/chain';
import type { FnoOrder, OrderEvent, TimeInForce } from '../../../supabase/functions/_shared/options/orders';
import { useFnoSettings } from './config';
import { useSubscription } from '@/hooks/useSubscription';
import { chainPollSeconds } from '../../../supabase/functions/_shared/options/settings';

export type { FnoOrder, OrderEvent, TimeInForce };
export interface FnoQuote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback' | 'historical_realized'; ivAsOf?: string; optionTick?: number; futureTick?: number; asOf: number; pricedAt?: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number; lotSizesByExpiry?: Record<string, number> }
export type FnoQuoteResult = { status: 'available'; quote: FnoQuote } | { status: 'unavailable'; message: string; retryAfterSeconds: number };
export interface FnoAccountResult { account: FnoAccount; version: number; marketOpen?: boolean; orders?: FnoOrder[]; events?: OrderEvent[]; closed?: { realized: number }; settings?: { tradingKill: boolean; marginPct: number } }

export class FnoRequestError extends Error { constructor(message: string, public code?: string) { super(message); } }

async function authedInvoke(name: string, body: Record<string, unknown>) {
  const call = async (token?: string) => supabase.functions.invoke(name, { body, headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new FnoRequestError('Please sign in again.', 'unauthorized');
  let result = await call(session.access_token);
  const status = (result.error as { context?: Response } | null)?.context?.status;
  if (status === 401) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session && refreshed.session.user.id === session.user.id) result = await call(refreshed.session.access_token);
  }
  return result;
}

export async function fnoRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await authedInvoke('fno-paper', body);
  if (error) {
    const context = (error as { context?: Response }).context;
    const payload = context ? await context.json().catch(() => null) : null;
    throw new FnoRequestError(payload?.error ?? error.message, payload?.code);
  }
  if (data?.error) throw new FnoRequestError(data.error, data.code);
  if (data?.status === 'unavailable' && body.action !== 'quote') throw new FnoRequestError(data.message, 'unavailable');
  return data as T;
}

/**
 * Fetch a FnoQuote-compatible payload from THIS project's fno-live, backed by
 * Groww. Used when fno-paper on Lovable doesn't know the symbol (MCX commodities
 * are the common case) and as a safety net when fno-paper returns 'unavailable'.
 */
async function fetchLiveQuote(symbol: string): Promise<FnoQuoteResult> {
  try {
    const { data, error } = await fnoSupabase.functions.invoke('fno-live', {
      body: { operation: 'quote', underlying: symbol },
    });
    if (error || !data) return { status: 'unavailable', message: error?.message ?? 'Live quote unavailable.', retryAfterSeconds: 30 };
    const d = data as { status?: string; quote?: FnoQuote; message?: string; retryAfterSeconds?: number };
    if (!d.quote || d.status === 'unavailable') return { status: 'unavailable', message: d.message ?? 'Live quote unavailable.', retryAfterSeconds: d.retryAfterSeconds ?? 30 };
    const inst = findInstrument(symbol);
    const quote: FnoQuote = {
      ...d.quote,
      // Spec-driven fallbacks when the live response omits a field (iv defaults, ticks).
      iv: d.quote.iv ?? inst?.fallbackIv ?? 0.2,
      ivSource: d.quote.iv ? 'historical_realized' : 'fallback',
      lotSize: d.quote.lotSize || inst?.lotSize || 0,
      strikeStep: d.quote.strikeStep ?? inst?.strikeStep ?? 50,
      optionTick: inst?.tickSize,
      futureTick: inst?.tickSize,
    };
    return { status: 'available', quote };
  } catch (e) {
    return { status: 'unavailable', message: e instanceof Error ? e.message : 'Live quote unavailable.', retryAfterSeconds: 30 };
  }
}

/** Live underlying + model IV; polls at the admin-set interval in session, 60s when closed; paused in background tabs. */
export function useFnoQuote(symbol: string, enabled = true) {
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  // Cadence tier — not replay authorization. useSubscription has already
  // downgraded the plan string to 'starter' when billing_cycle_end has lapsed,
  // so by the time we see 'pro'/'trader' the subscription is known-active.
  // Using replayCapabilities() here was double-gating on expiresAt and a
  // just-upgraded pro user (where billing_cycle_end hadn't propagated yet)
  // silently stayed on the 5 s free cadence.
  const advanced = plan === 'pro' || plan === 'trader';
  const pollSeconds = chainPollSeconds(settings, advanced);
  return useQuery({
    queryKey: ['fno-quote', symbol],
    queryFn: async (): Promise<FnoQuoteResult> => {
      try {
        const res = await fnoRequest<FnoQuoteResult>({ action: 'quote', symbol });
        if (res.status === 'available') return res;
        // fno-paper said unavailable (unknown instrument on Lovable, e.g. MCX) —
        // fall back to this project's Groww-backed quote.
        const live = await fetchLiveQuote(symbol);
        return live.status === 'available' ? live : res;
      } catch (e) {
        // fno-paper threw (unsupported symbol, bad instrument) — try the live path.
        const live = await fetchLiveQuote(symbol);
        if (live.status === 'available') return live;
        throw e;
      }
    },
    enabled,
    // No 2 s floor — a hard floor here silently clamped pro's 400 ms cadence
    // to 2 s. Keep a small buffer so refetchInterval isn't marked stale the
    // instant it fires, but let the full tier value through.
    staleTime: Math.max(100, pollSeconds * 1000 - 100),
    refetchInterval: query => {
      const d = query.state.data;
      if (!d) return chainPollSeconds(settings, advanced, true, true) * 1000;
      if (d.status === 'unavailable') return Math.max(d.retryAfterSeconds, chainPollSeconds(settings, advanced, true, true)) * 1000;
      return chainPollSeconds(settings, advanced, d.quote.marketOpen, query.state.error !== null) * 1000;
    },
    refetchIntervalInBackground: false,
  });
}

export const marketInputs = snapshotMarket;

/** Notifies other screens that F&O virtual funds changed (equity/crypto wallets ignore it: no balance key). */
export function emitFnoBalance(account: FnoAccount) {
  window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { market: 'fno', fnoAvailable: availableCash(account), fnoLocked: account.blocked } }));
}

export function useFnoAccount(enabled = true) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['fno-account'], queryFn: () => fnoRequest<FnoAccountResult>({ action: 'account' }), enabled, staleTime: 30_000 });
  useEffect(() => {
    if (!query.data) return;
    emitFnoBalance(query.data.account);
    if (query.data.orders) client.setQueryData(['fno-orders-active'], query.data.orders.filter(o => o.status === 'pending' || o.status === 'open').length);
  }, [query.data, client]);
  const apply = useCallback((r: FnoAccountResult) => {
    const prev = client.getQueryData<FnoAccountResult>(['fno-account']);
    if (prev && prev.version > r.version) return;
    client.setQueryData(['fno-account'], { ...r, settings: r.settings ?? prev?.settings });
    if (r.orders) client.setQueryData(['fno-orders-active'], r.orders.filter(o => o.status === 'pending' || o.status === 'open').length);
    emitFnoBalance(r.account);
  }, [client]);
  const onError = (e: Error) => { if (e instanceof FnoRequestError && e.code === 'conflict') void client.invalidateQueries({ queryKey: ['fno-account'] }); };
  const v = () => client.getQueryData<FnoAccountResult>(['fno-account'])?.version ?? query.data?.version ?? 0;
  const open = useMutation({ mutationFn: (input: { symbol: string; expiry: string; legs: LegSpec[]; strategyName?: string }) => fnoRequest<FnoAccountResult>({ action: 'open', version: v(), ...input }), onSuccess: apply, onError });
  const close = useMutation({ mutationFn: (positionId: string) => fnoRequest<FnoAccountResult>({ action: 'close', version: v(), positionId }), onSuccess: apply, onError });
  const reset = useMutation({ mutationFn: () => fnoRequest<FnoAccountResult>({ action: 'reset', version: v() }), onSuccess: apply, onError });
  const placeLimit = useMutation({ mutationFn: (input: { symbol: string; expiry: string; leg: LegSpec; limitPrice: number; timeInForce: TimeInForce; amo?: boolean }) => fnoRequest<FnoAccountResult>({ action: 'place_limit', version: v(), ...input }), onSuccess: apply, onError });
  const modifyAmo = useMutation({ mutationFn: (input: { orderId: string; limitPrice: number }) => fnoRequest<FnoAccountResult>({ action: 'modify_amo', version: v(), ...input }), onSuccess: apply, onError });
  const placeBracket = useMutation({ mutationFn: (input: { symbol: string; expiry: string; leg: LegSpec; stopLoss: number; target: number }) => fnoRequest<FnoAccountResult>({ action: 'place_bracket', version: v(), ...input }), onSuccess: apply, onError });
  const cancelOrder = useMutation({ mutationFn: (orderId: string) => fnoRequest<FnoAccountResult>({ action: 'cancel_order', version: v(), orderId }), onSuccess: apply, onError });
  const modifySlTp = useMutation({ mutationFn: (input: { groupId: string; stopLoss: number; target: number }) => fnoRequest<FnoAccountResult>({ action: 'modify_sl_tp', version: v(), ...input }), onSuccess: apply, onError });
  const fillOrders = useMutation({ mutationFn: () => fnoRequest<FnoAccountResult>({ action: 'fill_orders' }), onSuccess: apply });
  return { ...query, open, close, reset, placeLimit, placeBracket, cancelOrder, modifySlTp, modifyAmo, fillOrders };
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
  limitPrice?: number; orderType: 'limit' | 'market'; exit?: boolean;
}

export async function gttRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await authedInvoke('gtt', body);
  if (error) {
    const context = (error as { context?: Response }).context;
    const payload = context ? await context.json().catch(() => null) : null;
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
  const create = useMutation({ mutationFn: (input: { leg: GttLegInput; oco?: GttLegInput; expiresAt?: string }) => gttRequest<{ group_id: string; gtt_ids: string[] }>({ action: 'create', ...input }), onSuccess: done('GTT created'), onError: fail });
  const modify = useMutation({ mutationFn: (input: { gttId: string; patch: Partial<Pick<GttLegInput, 'triggerPrice' | 'triggerDir' | 'limitPrice' | 'orderType' | 'lots'>> & { expiresAt?: string } }) => gttRequest<{ ok: true }>({ action: 'modify', ...input }), onSuccess: done('GTT updated'), onError: fail });
  const cancel = useMutation({ mutationFn: (input: { gttId?: string; groupId?: string }) => gttRequest<{ ok: true }>({ action: 'cancel', ...input }), onSuccess: done('GTT cancelled'), onError: fail });
  return { ...query, create, modify, cancel };
}

export const inr = (n: number, digits = 2) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const fmtExpiry = (e: string) => new Date(`${e}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
