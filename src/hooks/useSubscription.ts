import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { setBackendAdFreeCached } from '@/lib/billingService';
import { recoverBadSession } from '@/lib/sessionRecovery';

export type PlanType = 'starter' | 'starter_plus' | 'trader' | 'pro';

/**
 * Single source of truth for credits = `user_credit_balances` (canonical ledger).
 * The legacy per-subscription credit counters are no longer read anywhere in the
 * app; this hook only takes plan/billing/reward fields from `user_subscriptions`.
 */
export interface Subscription {
  plan: PlanType;
  billing_cycle_end: string | null;
  last_daily_claim: string | null;
  daily_reward_streak: number;
  /** Remaining credits, mirrored from the canonical ledger. */
  daily_credits: number;
  monthly_credits: number;
  bonus_credits: number;
  bonus_credits_expiry: string | null;
  purchased_credits: number;
}

export const PLAN_LIMITS = {
  starter: {
    label: 'Free',
    price: '₹0',
    priceNum: 0,
    dailyCredits: 0,
    monthlyCredits: 0,
    bonusCredits: 10,
    maxDailyInsights: 3,
    maxDailyBacktests: 1,
    maxDailyUsInsights: 2,
    maxSips: 5,
    usBacktest: false,
    detailedReports: false,
    priorityProcessing: false,
    exportReports: false,
    smartAlerts: false,
    strategyComparison: false,
    noAds: false,
    fullHistory: false,
    insightDepth: 'basic' as const,
  },
  starter_plus: {
    label: 'Basic',
    price: '₹99/mo',
    priceNum: 99,
    dailyCredits: 5,
    monthlyCredits: 20,
    bonusCredits: 0,
    maxDailyInsights: 5,
    maxDailyBacktests: 3,
    maxDailyUsInsights: 3,
    maxSips: 10,
    usBacktest: false,
    detailedReports: false,
    priorityProcessing: true,
    exportReports: false,
    smartAlerts: false,
    strategyComparison: false,
    noAds: false,
    fullHistory: true,
    insightDepth: 'basic' as const,
  },
  trader: {
    label: 'Pro',
    price: '₹299/mo',
    priceNum: 299,
    dailyCredits: 5,
    monthlyCredits: 100,
    bonusCredits: 0,
    maxDailyInsights: Infinity,
    maxDailyBacktests: 10,
    maxDailyUsInsights: Infinity,
    maxSips: Infinity,
    usBacktest: true,
    detailedReports: true,
    priorityProcessing: true,
    exportReports: false,
    smartAlerts: false,
    strategyComparison: false,
    noAds: true,
    fullHistory: true,
    insightDepth: 'standard' as const,
  },
  pro: {
    label: 'Elite',
    price: '₹499/mo',
    priceNum: 499,
    dailyCredits: 5,
    monthlyCredits: 250,
    bonusCredits: 0,
    maxDailyInsights: Infinity,
    maxDailyBacktests: Infinity,
    maxDailyUsInsights: Infinity,
    maxSips: Infinity,
    usBacktest: true,
    detailedReports: true,
    priorityProcessing: true,
    exportReports: true,
    smartAlerts: true,
    strategyComparison: true,
    noAds: true,
    fullHistory: true,
    insightDepth: 'advanced' as const,
  },
};

/** Google Play product IDs */
export const PLAY_PRODUCT_IDS = {
  subscriptions: {
    starter_plus: 'algo_99',
    trader: 'algo_299',
    pro: 'algo_499',
  },
  yearly: {
    starter_plus: 'algo_99_yearly',
    trader: 'algo_299_yearly',
    pro: 'algo_499_yearly',
  },
  /** Android Capacitor yearly plan IDs (separate from web/Razorpay IDs). */
  androidYearly: {
    starter_plus: 'base_yearly',
    trader: 'pro_yearly',
    pro: 'elite_yearly',
  },
  topups: {
    credits_25: 'credits_25',
    credits_60: 'credits_60',
    credits_150: 'credits_150',
  },
} as const;

// ─────────────────────────────────────────────────────────────
// Shared singleton store. Every `useSubscription()` caller reads
// from the SAME state, so Profile page, Credits page, sidebar and
// reward widgets can never drift out of sync (which caused the
// "Profile shows 21, Credits shows 2" mismatch — each screen had
// its own useState + independent fetch).
// ─────────────────────────────────────────────────────────────
type Store = {
  subscription: Subscription | null;
  loading: boolean;
  userId: string | null;
};
let storeState: Store = { subscription: null, loading: true, userId: null };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const setStore = (patch: Partial<Store>) => {
  storeState = { ...storeState, ...patch };
  notify();
};
const subscribeStore = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
const getStore = () => storeState;

let inflight: Promise<void> | null = null;

async function fetchSubscriptionFor(userId: string) {
  if (inflight) return inflight;
  inflight = (async () => {
    setStore({ loading: true });
    try {
      await (supabase as any).rpc('sync_expired_google_play_entitlement', { _user_id: userId });

      const { data, error } = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error && data) {
        const now = new Date();
        const isPaidPlan = data.plan !== 'starter';
        const billingEndsAt = data.billing_cycle_end ? new Date(data.billing_cycle_end) : null;
        let activeData: any = data;

        if (isPaidPlan && (!billingEndsAt || billingEndsAt <= now)) {
          const { data: downgraded } = await supabase
            .from('user_subscriptions')
            .update({
              plan: 'starter',
              monthly_credits: 0,
              monthly_credits_used: 0,
              daily_credits: 0,
              daily_credits_used: 0,
            })
            .eq('user_id', userId)
            .select()
            .single();
          activeData = downgraded || { ...data, plan: 'starter', monthly_credits: 0, monthly_credits_used: 0, daily_credits: 0, daily_credits_used: 0 };
        }

        const resetAt = new Date(activeData.daily_credits_reset_at);
        // Reset when the IST calendar day has rolled over (midnight IST = 18:30 UTC prev day).
        const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const needsReset = istDayOf(resetAt) !== istDayOf(now);

        if (needsReset && activeData.daily_credits > 0) {
          const { data: updated } = await supabase
            .from('user_subscriptions')
            .update({
              daily_credits_used: 0,
              daily_insight_count: 0,
              daily_backtest_count: 0,
              daily_us_insight_count: 0,
              daily_credits_reset_at: now.toISOString(),
            })
            .eq('user_id', userId)
            .select()
            .single();
          activeData = updated || activeData;
        }

        setStore({ subscription: activeData as unknown as Subscription, userId });
        setBackendAdFreeCached(activeData.plan === 'pro' || activeData.plan === 'trader', userId);
      } else if (!data) {
        const { data: created, error: insertError } = await supabase
          .from('user_subscriptions')
          .insert({ user_id: userId, plan: 'starter', daily_credits: 0, bonus_credits: 10 })
          .select()
          .single();
        if (insertError) await recoverBadSession(insertError);
        if (created) {
          setStore({ subscription: created as unknown as Subscription, userId });
          setBackendAdFreeCached(created.plan === 'pro' || created.plan === 'trader', userId);
        }
      }
    } catch (e) {
      await recoverBadSession(e);
    } finally {
      setStore({ loading: false });
      inflight = null;
    }
  })();
  return inflight;
}

export function useSubscription() {
  const { user } = useAuth();
  const state = useSyncExternalStore(subscribeStore, getStore, getStore);

  // First mount OR user change: fetch. Subsequent mounts reuse the shared cache.
  useEffect(() => {
    if (!user) {
      if (storeState.subscription !== null || storeState.userId !== null) {
        setStore({ subscription: null, userId: null, loading: false });
      }
      return;
    }
    if (storeState.userId !== user.id || storeState.subscription === null) {
      fetchSubscriptionFor(user.id);
    }
  }, [user]);

  // Refetch when the tab regains focus so long-mounted screens (e.g. Profile
  // opened in the background) never render a stale reward streak.
  useEffect(() => {
    if (!user) return;
    const onFocus = () => { fetchSubscriptionFor(user.id); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [user]);

  const refetch = useCallback(async () => {
    if (user) await fetchSubscriptionFor(user.id);
  }, [user]);

  const subscription = state.subscription;
  const loading = state.loading;

  const plan = (subscription?.plan || 'starter') as PlanType;
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.starter;

  const dailyCreditsRemaining = Math.max(0, (subscription?.daily_credits ?? 0) - (subscription?.daily_credits_used ?? 0));
  const monthlyCreditsRemaining = Math.max(0, (subscription?.monthly_credits ?? 0) - (subscription?.monthly_credits_used ?? 0));
  const purchasedCredits = subscription?.purchased_credits ?? 0;
  const bonusCreditsRemaining = subscription?.bonus_credits_expiry
    ? new Date(subscription.bonus_credits_expiry) > new Date() ? (subscription?.bonus_credits ?? 0) : 0
    : (subscription?.bonus_credits ?? 0);

  const totalCreditsAvailable = dailyCreditsRemaining + monthlyCreditsRemaining + bonusCreditsRemaining + purchasedCredits;

  // Hours until next midnight IST (00:00 IST daily reset).
  const _istNowMs = Date.now() + 5.5 * 60 * 60 * 1000;
  const _nextIstMidnightUtc = (Math.floor(_istNowMs / 86400000) + 1) * 86400000 - 5.5 * 60 * 60 * 1000;
  const hoursUntilReset = Math.max(0, (_nextIstMidnightUtc - Date.now()) / (1000 * 60 * 60));


  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const lastDailyClaim = subscription?.last_daily_claim as string | null | undefined;
  const canClaimDaily = !lastDailyClaim || lastDailyClaim < today;

  return {
    subscription,
    plan,
    limits,
    loading,
    dailyCreditsRemaining,
    monthlyCreditsRemaining,
    bonusCreditsRemaining,
    purchasedCredits,
    totalCreditsAvailable,
    hoursUntilReset,
    canClaimDaily,
    refetch,
  };
}
