import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { FnoAccount } from '../../../supabase/functions/_shared/options/ledger';
import type { LegSpec } from '../../../supabase/functions/_shared/options/strategy';
import type { MarketInputs } from '../../../supabase/functions/_shared/options/chain';

export interface FnoQuote { symbol: string; spot: number; prevClose: number | null; iv: number; ivSource: 'india_vix' | 'fallback'; asOf: number; marketOpen: boolean; expiries: string[]; futuresExpiries: string[]; lotSize: number; strikeStep: number }
export type FnoQuoteResult = { status: 'available'; quote: FnoQuote } | { status: 'unavailable'; message: string; retryAfterSeconds: number };
export interface FnoAccountResult { account: FnoAccount; version: number; marketOpen?: boolean }

export class FnoRequestError extends Error { constructor(message: string, public code?: string) { super(message); } }

export async function fnoRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('fno-paper', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    const payload = context ? await context.json().catch(() => null) : null;
    throw new FnoRequestError(payload?.error ?? error.message, payload?.code);
  }
  if (data?.error) throw new FnoRequestError(data.error, data.code);
  if (data?.status === 'unavailable' && 'retryAfterSeconds' in data && !('quote' in data)) {
    if (body.action !== 'quote') throw new FnoRequestError(data.message, 'unavailable');
  }
  return data as T;
}

/** Live underlying + model IV; polls every 5s in session, 60s when closed; paused in background tabs. */
export function useFnoQuote(symbol: string, enabled = true) {
  return useQuery({
    queryKey: ['fno-quote', symbol],
    queryFn: () => fnoRequest<FnoQuoteResult>({ action: 'quote', symbol }),
    enabled,
    staleTime: 4_000,
    refetchInterval: query => {
      const d = query.state.data;
      if (!d) return 15_000;
      if (d.status === 'unavailable') return d.retryAfterSeconds * 1000;
      return d.quote.marketOpen ? 5_000 : 60_000;
    },
    refetchIntervalInBackground: false,
  });
}

export const marketInputs = (q: FnoQuote, nowMs = Date.now()): MarketInputs => ({ spot: q.spot, prevClose: q.prevClose, iv: q.iv, nowMs });

export function useFnoAccount(enabled = true) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['fno-account'], queryFn: () => fnoRequest<FnoAccountResult>({ action: 'account' }), enabled, staleTime: 30_000 });
  const apply = useCallback((r: FnoAccountResult) => client.setQueryData(['fno-account'], r), [client]);
  const onError = (e: unknown) => { if (e instanceof FnoRequestError && e.code === 'conflict') void client.invalidateQueries({ queryKey: ['fno-account'] }); };
  const open = useMutation({
    mutationFn: (input: { symbol: string; expiry: string; legs: LegSpec[]; strategyName?: string }) => fnoRequest<FnoAccountResult>({ action: 'open', version: query.data?.version ?? 0, ...input }),
    onSuccess: apply, onError,
  });
  const close = useMutation({
    mutationFn: (positionId: string) => fnoRequest<FnoAccountResult>({ action: 'close', version: query.data?.version ?? 0, positionId }),
    onSuccess: apply, onError,
  });
  const reset = useMutation({
    mutationFn: () => fnoRequest<FnoAccountResult>({ action: 'reset', version: query.data?.version ?? 0 }),
    onSuccess: apply, onError,
  });
  return { ...query, open, close, reset };
}

export const inr = (n: number, digits = 2) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const fmtExpiry = (e: string) => new Date(`${e}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
