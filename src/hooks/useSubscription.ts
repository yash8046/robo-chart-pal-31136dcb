import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { setBackendAdFreeCached } from '@/lib/billingService';

export type PlanType = 'starter' | 'starter_plus' | 'trader' | 'pro';

export interface Subscription {
  plan: PlanType;
  monthly_credits: number;
  monthly_credits_used: number;
  daily_credits: number;
  daily_credits_used: number;
  daily_credits_reset_at: string;
  bonus_credits: number;
  bonus_credits_expiry: string | null;
  daily_insight_count: number;
  daily_backtest_count: number;
  daily_us_insight_count: number;
  billing_cycle_end: string | null;
  last_daily_claim: string | null;
  daily_reward_streak: number;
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

export function useSubscription() {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);
  const fetchingRef = useRef(false);

  const fetchSubscription = useCallback(async () => {
    if (!user || fetchingRef.current) return;
    fetchingRef.current = true;
    setLoading(true);
    try {
      await (supabase as any).rpc('sync_expired_google_play_entitlement', { _user_id: user.id });

      const { data, error } = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!error && data) {
        const now = new Date();
        const isPaidPlan = data.plan !== 'starter';
        const billingEndsAt = data.billing_cycle_end ? new Date(data.billing_cycle_end) : null;
        let activeData = data;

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
            .eq('user_id', user.id)
            .select()
            .single();
          activeData = downgraded || { ...data, plan: 'starter', monthly_credits: 0, monthly_credits_used: 0, daily_credits: 0, daily_credits_used: 0 };
        }

        // Check if daily credits need reset (24h)
        const resetAt = new Date(activeData.daily_credits_reset_at);
        const hoursSinceReset = (now.getTime() - resetAt.getTime()) / (1000 * 60 * 60);

        if (hoursSinceReset >= 24 && activeData.daily_credits > 0) {
          const { data: updated } = await supabase
            .from('user_subscriptions')
            .update({
              daily_credits_used: 0,
              daily_insight_count: 0,
              daily_backtest_count: 0,
              daily_us_insight_count: 0,
              daily_credits_reset_at: now.toISOString(),
            })
            .eq('user_id', user.id)
            .select()
            .single();
          if (updated) setSubscription(updated as unknown as Subscription);
          else setSubscription(activeData as unknown as Subscription);
        } else {
          setSubscription(activeData as unknown as Subscription);
        }
        setBackendAdFreeCached(activeData.plan === 'pro' || activeData.plan === 'trader', user.id);
      } else if (!data) {
        const { data: created } = await supabase
          .from('user_subscriptions')
          .insert({ user_id: user.id, plan: 'starter', daily_credits: 0, bonus_credits: 10 })
          .select()
          .single();
        if (created) {
          setSubscription(created as unknown as Subscription);
          setBackendAdFreeCached(created.plan === 'pro' || created.plan === 'trader', user.id);
        }
      }
    } catch {
      // silent
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchSubscription();
  }, [fetchSubscription]);

  const plan = (subscription?.plan || 'starter') as PlanType;
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.starter;

  const dailyCreditsRemaining = Math.max(0, (subscription?.daily_credits ?? 0) - (subscription?.daily_credits_used ?? 0));
  const monthlyCreditsRemaining = Math.max(0, (subscription?.monthly_credits ?? 0) - (subscription?.monthly_credits_used ?? 0));
  const purchasedCredits = subscription?.purchased_credits ?? 0;
  const bonusCreditsRemaining = subscription?.bonus_credits_expiry
    ? new Date(subscription.bonus_credits_expiry) > new Date() ? (subscription?.bonus_credits ?? 0) : 0
    : (subscription?.bonus_credits ?? 0);

  const totalCreditsAvailable = dailyCreditsRemaining + monthlyCreditsRemaining + bonusCreditsRemaining + purchasedCredits;

  const hoursUntilReset = subscription?.daily_credits_reset_at
    ? Math.max(0, 24 - ((Date.now() - new Date(subscription.daily_credits_reset_at).getTime()) / (1000 * 60 * 60)))
    : 24;

  // Daily claim check. Treat future/local-date claims as already claimed so the UI
  // never calls the claim function when the backend has already marked today.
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
    refetch: fetchSubscription,
  };
}
