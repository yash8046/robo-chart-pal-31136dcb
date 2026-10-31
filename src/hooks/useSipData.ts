import { paperTrade } from '@/lib/paperTradeApi';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { syncCounterMax } from '@/lib/trackCounter';
import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { formatCashINR } from '@/lib/exchangeRate';
import { isMarketOpenNow, type SipMarketRegion } from '@/lib/sipSchedule';

/**
 * Keep SIP-related caches fresh after the server-side `sip-cron` allocates
 * units. The global react-query config has `refetchOnMount: false` and a
 * 3-min staleTime, so without realtime invalidation the UI keeps showing
 * stale/empty SIP holdings even after units were deducted.
 */
function useSipRealtimeSync() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`sip-sync-${user.id}`)
      .on('postgres_changes' as never, { event: '*', schema: 'public', table: 'sip_holdings', filter: `user_id=eq.${user.id}` } as never,
        () => {
          qc.invalidateQueries({ queryKey: ['sip-holdings', user.id] });
          qc.invalidateQueries({ queryKey: ['portfolio-balance'] });
        })
      .on('postgres_changes' as never, { event: '*', schema: 'public', table: 'sip_transactions', filter: `user_id=eq.${user.id}` } as never,
        () => {
          qc.invalidateQueries({ queryKey: ['sip-transactions', user.id] });
          qc.invalidateQueries({ queryKey: ['sip-holdings', user.id] });
          qc.invalidateQueries({ queryKey: ['portfolio-balance'] });
        })
      .on('postgres_changes' as never, { event: '*', schema: 'public', table: 'sip_plans', filter: `user_id=eq.${user.id}` } as never,
        () => qc.invalidateQueries({ queryKey: ['sip-plans', user.id] }))
      .on('postgres_changes' as never, { event: '*', schema: 'public', table: 'limit_orders', filter: `user_id=eq.${user.id}` } as never,
        () => {
          qc.invalidateQueries({ queryKey: ['sip-sell-orders', user.id] });
          qc.invalidateQueries({ queryKey: ['sip-holdings', user.id] });
        })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.id, qc]);
}

export interface SipPlan {
  id: string;
  user_id: string;
  asset_type: string;
  symbol: string;
  sip_type: string;
  monthly_budget: number;
  risk_level: string;
  start_date: string;
  status: string;
  remaining_budget: number;
  strategy: string | null;
  next_run_at: string | null;
  next_target_date: string | null;
  original_sip_day: number | null;
  created_at: string;
  updated_at: string;
}

export interface SipTransaction {
  id: string;
  sip_id: string;
  user_id: string;
  symbol: string;
  price: number;
  quantity: number;
  total: number;
  action: string;
  reason: string | null;
  executed_at: string;
}

export interface SipHolding {
  id: string;
  user_id: string;
  symbol: string;
  asset_type: string;
  avg_price: number;
  total_qty: number;
  total_invested: number;
  updated_at: string;
}

export function useSipPlans() {
  const { user } = useAuth();
  useSipRealtimeSync();
  return useQuery({
    queryKey: ['sip-plans', user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sip_plans')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as SipPlan[];
    },
  });
}

export function useSipTransactions(sipId?: string) {
  const { user } = useAuth();
  useSipRealtimeSync();
  return useQuery({
    queryKey: ['sip-transactions', user?.id, sipId],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () => {
      let q = supabase.from('sip_transactions').select('*').order('executed_at', { ascending: false });
      if (sipId) q = q.eq('sip_id', sipId);
      const { data, error } = await q;
      if (error) throw error;
      // Keep the achievement counter in sync with real executed SIP buys.
      if (!sipId) syncCounterMax('sip_executed_count', (data ?? []).length);
      return data as SipTransaction[];
    },
  });
}

export function useSipHoldings() {
  const { user } = useAuth();
  useSipRealtimeSync();
  return useQuery({
    queryKey: ['sip-holdings', user?.id],
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () => {
      const { data, error } = await supabase.from('sip_holdings').select('*');
      if (error) throw error;
      return data as SipHolding[];
    },
  });
}

export function useCreateSip() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { trackFeatureUse } = useGamificationContext();

  return useMutation({
    mutationFn: async (plan: {
      asset_type: string;
      symbol: string;
      sip_type: string;
      monthly_budget: number;
      risk_level: string;
      start_date: string;
      next_run_at?: string;
      next_target_date?: string;
      original_sip_day?: number;
      strategy?: string;
    }) => {
      if (!user) throw new Error('Not authenticated');

      // Seed the first execution at the exact market-aware run time chosen in
      // the modal. Only call the executor immediately when that run is already due.
      const nextRunAt = plan.next_run_at || new Date().toISOString();
      const targetDate = plan.next_target_date || plan.start_date;
      const sipDay = Number(plan.original_sip_day) || Number(plan.start_date.slice(8, 10)) || new Date().getDate();

      const { data, error } = await supabase.from('sip_plans').insert({
        ...plan,
        user_id: user.id,
        remaining_budget: plan.monthly_budget,
        next_run_at: nextRunAt,
        next_target_date: targetDate,
        original_sip_day: sipDay,
      }).select().single();
      if (error) throw error;

      // Decide whether to fire sip-cron immediately.
      //   • crypto: 24×7, so any new SIP runs now
      //   • stock: run now if its exchange is currently open OR the chosen
      //     run time is already due (within 30s).
      // Previously we only ran when nextRunAt <= now+30s, which caused
      // every market-hours SIP to wait for the next scheduled cron tick
      // (could be up to an hour later) and the UI to say "queued".
      const region: SipMarketRegion = (plan.strategy || '').includes('market:US') ? 'US' : 'IN';
      const runNow =
        plan.asset_type === 'crypto' ||
        isMarketOpenNow(region) ||
        new Date(nextRunAt).getTime() <= Date.now() + 30_000;

      let execData: any = null;
      let immediateRan = false;
      if (runNow) {
        immediateRan = true;
        const { data: runData, error: execErr } = await supabase.functions.invoke('sip-cron', {
          body: { planId: data.id },
        });
        execData = runData;
        if (execErr) {
          console.error('Immediate SIP execution failed:', execErr);
          toast.error('SIP created, but first investment failed. Will retry shortly.');
        } else if (execData?.result === 'deferred') {
          toast.info('SIP scheduled', { description: execData.reason });
        } else if (execData?.result === 'failed') {
          console.warn('SIP first execution failed:', execData);
          const reason = execData.reason || 'Unknown error';
          if (reason.toLowerCase().includes('market closed')) {
            toast.info('SIP scheduled — first buy will run when the market opens.');
          } else if (reason.toLowerCase().includes('market data')) {
            // Yahoo/Binance hiccup — retry once after a short delay so the
            // user doesn't have to wait for the next scheduled cron tick.
            setTimeout(() => {
              supabase.functions.invoke('sip-cron', { body: { planId: data.id } }).catch(() => {});
            }, 8_000);
            toast.warning('Market data was briefly unavailable — retrying your first buy now.');
          } else {
            toast.warning(`SIP created, first buy failed: ${reason}`);
          }
        }
      }

      // Send "SIP created" confirmation email. Only surface email status when
      // it actually succeeded — if email is skipped/disabled, just confirm
      // the SIP is active without mentioning email at all.
      let emailSent = false;
      try {
        const { data: emailData, error: emailErr } = await supabase.functions.invoke('send-sip-confirmation', {
          body: {
            symbol: plan.symbol,
            amount: plan.monthly_budget,
            startDate: plan.start_date,
          },
        });
        // Treat as sent only when the function explicitly confirms delivery.
        emailSent = !emailErr && !!emailData?.sent && !emailData?.skipped;
      } catch (e) {
        console.warn('SIP confirmation email failed:', e);
      }
      const ranSuccessfully = immediateRan && execData?.result === 'success';
      toast.success(
        ranSuccessfully ? 'SIP created · first buy executed' : 'SIP created successfully',
        {
          description: ranSuccessfully
            ? `First allocation done for ${plan.symbol}.${emailSent ? ' Confirmation email sent.' : ''}`
            : emailSent
              ? 'Confirmation email sent to your inbox.'
              : 'Your SIP is active and will run at the next market window.',
        },
      );

      return { plan: data, execution: execData };
    },
    onSuccess: ({ plan }) => {
      trackFeatureUse('sip_count').catch(() => {});
      qc.setQueryData<SipPlan[]>(['sip-plans', user?.id], (old) => {
        if (!old) return [plan as SipPlan];
        if (old.some((p) => p.id === plan.id)) return old;
        return [plan as SipPlan, ...old];
      });
      qc.invalidateQueries({ queryKey: ['sip-plans'] });
      qc.invalidateQueries({ queryKey: ['sip-transactions'] });
      qc.invalidateQueries({ queryKey: ['sip-holdings'] });
      qc.invalidateQueries({ queryKey: ['portfolio-balance'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useToggleSipStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await supabase.from('sip_plans').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sip-plans'] }),
  });
}

export function useDeleteSip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('sip_plans').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sip-plans'] });
      toast.success('SIP deleted');
    },
  });
}

export function useSellSipUnits() {
  const { user } = useAuth();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({ holdingId, quantity, price }: { holdingId: string; quantity: number; price: number }) => {
      if (!user) throw new Error('Not authenticated');
      // Server prices the sale itself; the client price is display-only.
      void price;
      const data = await paperTrade({ action: 'sip_sell', holding_id: holdingId, quantity });
      const result = data as { result?: string; reason?: string; proceeds?: number } | null;
      if (result?.result !== 'success') throw new Error(result?.reason || 'Could not sell SIP units');
      return result;
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['sip-holdings'] });
      qc.invalidateQueries({ queryKey: ['sip-transactions'] });
      qc.invalidateQueries({ queryKey: ['portfolio-balance'] });
      toast.success(`SIP units sold${result.proceeds ? ` · ${formatCashINR(Number(result.proceeds))}` : ''}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

// ───────────────────────────────────────────────────────────────────────────
// SIP sell orders (queued limit orders with order_kind = 'sip_sell').
// Storage: public.limit_orders. Execution: execute-limit-orders cron.
// ───────────────────────────────────────────────────────────────────────────
export interface SipSellOrder {
  id: string;
  user_id: string;
  sip_holding_id: string | null;
  symbol: string;
  quantity: number;
  limit_price: number;
  status: 'pending' | 'open' | 'triggered' | 'executing' | 'filled' | 'cancelled' | 'failed' | 'expired';
  executed_price: number | null;
  executed_at: string | null;
  cancelled_at: string | null;
  last_status_reason: string | null;
  cost_basis_inr: number | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
}

export function useSipSellOrders() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['sip-sell-orders', user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('limit_orders')
        .select('id,user_id,sip_holding_id,symbol,quantity,limit_price,status,executed_price,executed_at,cancelled_at,last_status_reason,cost_basis_inr,created_at,metadata')
        .eq('order_kind', 'sip_sell')
        .in('status', ['pending', 'open', 'triggered', 'executing', 'failed'])
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as SipSellOrder[];
    },
  });
}

/** Compatibility alias: existing callers reference `holding_id`. */
export function useSipSellOrdersByHolding(holdingId: string | null) {
  const { data, ...rest } = useSipSellOrders();
  return {
    ...rest,
    data: (data || []).filter(o => o.sip_holding_id === holdingId),
  };
}

export function useQueueSipSell() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      holdingId, quantity, limitPrice,
    }: {
      holdingId: string;
      quantity: number;
      limitPrice: number;
      // legacy fields accepted for backward compatibility, unused
      symbol?: string;
      assetType?: 'stock' | 'crypto';
    }) => {
      if (!user) throw new Error('Not authenticated');
      if (quantity <= 0 || limitPrice <= 0) throw new Error('Invalid quantity or price');
      const { data, error } = await supabase.rpc('queue_sip_sell_order' as never, {
        _holding_id: holdingId,
        _quantity: quantity,
        _limit_price: limitPrice,
      } as never);
      if (error) throw error;
      const res = data as { result?: string; error?: string; order_id?: string } | null;
      if (res?.error) throw new Error(res.error);
      if (res?.result !== 'success') throw new Error('Could not queue SIP sell');
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sip-sell-orders', user?.id] });
      qc.invalidateQueries({ queryKey: ['sip-holdings'] });
      toast.success('Sell order queued · will fill when market opens');
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useCancelSipSellOrder() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase
        .from('limit_orders')
        .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
        .eq('id', orderId)
        .eq('order_kind', 'sip_sell')
        .in('status', ['pending', 'open', 'triggered', 'failed']);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sip-sell-orders', user?.id] });
      qc.invalidateQueries({ queryKey: ['sip-holdings'] });
      toast.success('Sell order cancelled');
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

/** FIFO cost-basis preview for live order builder. */
export function useSipFifoPreview(holdingId: string | null, quantity: number) {
  return useQuery({
    queryKey: ['sip-fifo-preview', holdingId, quantity],
    enabled: !!holdingId && quantity > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('preview_sip_fifo_sell' as never, {
        _holding_id: holdingId,
        _quantity: quantity,
      } as never);
      if (error) throw error;
      const res = data as { cost_basis?: number; avg_cost?: number; error?: string } | null;
      if (res?.error) throw new Error(res.error);
      return {
        costBasis: Number(res?.cost_basis ?? 0),
        avgCost: Number(res?.avg_cost ?? 0),
      };
    },
  });
}
