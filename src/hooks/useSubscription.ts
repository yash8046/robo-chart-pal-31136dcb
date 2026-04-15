import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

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
    maxAdsPerDay: 5,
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
    label: 'Starter Plus',
    price: '₹99/mo',
    priceNum: 99,
    dailyCredits: 0,
    monthlyCredits: 0,
    bonusCredits: 0,
    maxDailyInsights: 3,
    maxDailyBacktests: 1,
    maxDailyUsInsights: 2,
    maxAdsPerDay: 5,
    usBacktest: false,
    detailedReports: false,
    priorityProcessing: false,
    exportReports: false,
    smartAlerts: false,
    strategyComparison: false,
    noAds: false,
    fullHistory: true,
    insightDepth: 'basic' as const,
  },
  trader: {
    label: 'Trader',
    price: '₹299/mo',
    priceNum: 299,
    dailyCredits: 5,
    monthlyCredits: 0,
    bonusCredits: 100,
    maxDailyInsights: Infinity,
    maxDailyBacktests: 10,
    maxDailyUsInsights: Infinity,
    maxAdsPerDay: 5,
    usBacktest: true,
    detailedReports: true,
    priorityProcessing: false,
    exportReports: false,
    smartAlerts: false,
    strategyComparison: false,
    noAds: false,
    fullHistory: true,
    insightDepth: 'standard' as const,
  },
  pro: {
    label: 'Pro',
    price: '₹499/mo',
    priceNum: 499,
    dailyCredits: 0,
    monthlyCredits: 250,
    bonusCredits: 0,
    maxDailyInsights: Infinity,
    maxDailyBacktests: Infinity,
    maxDailyUsInsights: Infinity,
    maxAdsPerDay: 0,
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
      const { data, error } = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!error && data) {
        // Check if daily credits need reset (24h) — only for plans with daily credits
        const resetAt = new Date(data.daily_credits_reset_at);
        const now = new Date();
        const hoursSinceReset = (now.getTime() - resetAt.getTime()) / (1000 * 60 * 60);

        if (hoursSinceReset >= 24 && data.daily_credits > 0) {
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
          else setSubscription(data as unknown as Subscription);
        } else {
          setSubscription(data as unknown as Subscription);
        }
      } else if (!data) {
        const { data: created } = await supabase
          .from('user_subscriptions')
          .insert({ user_id: user.id, plan: 'starter', daily_credits: 0, bonus_credits: 10 })
          .select()
          .single();
        if (created) setSubscription(created as unknown as Subscription);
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
  const bonusCreditsRemaining = subscription?.bonus_credits_expiry
    ? new Date(subscription.bonus_credits_expiry) > new Date() ? (subscription?.bonus_credits ?? 0) : 0
    : (subscription?.bonus_credits ?? 0);

  const totalCreditsAvailable = dailyCreditsRemaining + monthlyCreditsRemaining + bonusCreditsRemaining;

  const hoursUntilReset = subscription?.daily_credits_reset_at
    ? Math.max(0, 24 - ((Date.now() - new Date(subscription.daily_credits_reset_at).getTime()) / (1000 * 60 * 60)))
    : 24;

  return {
    subscription,
    plan,
    limits,
    loading,
    dailyCreditsRemaining,
    monthlyCreditsRemaining,
    bonusCreditsRemaining,
    totalCreditsAvailable,
    hoursUntilReset,
    refetch: fetchSubscription,
  };
}
