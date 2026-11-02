import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { availableCash, type FnoAccount } from '../../../supabase/functions/_shared/options/ledger';
import type { LegSpec } from '../../../supabase/functions/_shared/options/strategy';
import type { MarketInputs } from '../../../supabase/functions/_shared/options/chain';
import type { FnoOrder, OrderEvent, TimeInForce } from '../../../supabase/functions/_shared/options/orders';
import { useFnoSettings } from './config';
import { useSubscription } from '@/hooks/useSubscription';
import { chainPollSeconds } from '../../../supabase/functions/_shared/options/settings';
import { replayCapabilities } from '../../../supabase/functions/_shared/replay/engine';

export type { FnoOrder, OrderEvent, TimeInForce };
export interface FnoQuote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback' | 'historical_realized'; ivAsOf?: string; optionTick?: number; futureTick?: number; asOf: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number; lotSizesByExpiry?: Record<string, number> }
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

/** Live underlying + model IV; polls at the admin-set interval in session, 60s when closed; paused in background tabs. */
export function useFnoQuote(symbol: string, enabled = true) {
  const settings = useFnoSettings();
  const { plan, subscription } = useSubscription();
  const advanced = replayCapabilities(plan, subscription?.billing_cycle_end ?? null, Date.now()).advanced;
  const pollSeconds = chainPollSeconds(settings, advanced);
  return useQuery({
    queryKey: ['fno-quote', symbol],
    queryFn: () => fnoRequest<FnoQuoteResult>({ action: 'quote', symbol }),
    enabled,
    staleTime: Math.max(2_000, pollSeconds * 1000 - 1_000),
    refetchInterval: query => {
      const d = query.state.data;
      if (!d) return chainPollSeconds(settings, advanced, true, true) * 1000;
      if (d.status === 'unavailable') return Math.max(d.retryAfterSeconds, chainPollSeconds(settings, advanced, true, true)) * 1000;
      return chainPollSeconds(settings, advanced, d.quote.marketOpen, query.state.error !== null) * 1000;
    },
    refetchIntervalInBackground: false,
  });
}

export const marketInputs = (q: FnoQuote, nowMs = Date.now()): MarketInputs => ({ spot: q.spot, prevClose: q.prevClose, iv: q.iv, nowMs, optionTick: q.optionTick, futureTick: q.futureTick });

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
