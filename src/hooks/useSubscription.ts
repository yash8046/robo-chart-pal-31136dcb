import { useEffect, useCallback, useSyncExternalStore } from 'react';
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
  /** Set only for plans bought on the website. */
  razorpay_subscription_status: string | null;
  subscription_cancel_at_cycle_end: boolean;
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
let inflightUserId: string | null = null;

/** Canonical credit ledger row. Remaining amounts, already reset nightly server-side. */
async function fetchBalance(userId: string) {
  const { data, error } = await supabase
    .from('user_credit_balances')
    .select('daily_credits, monthly_credits, topup_credits, bonus_credits, bonus_expires_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  const bonusAlive = !data?.bonus_expires_at || new Date(data.bonus_expires_at) > new Date();
  return {
    daily_credits: data?.daily_credits ?? 0,
    monthly_credits: data?.monthly_credits ?? 0,
    purchased_credits: data?.topup_credits ?? 0,
    bonus_credits: bonusAlive ? (data?.bonus_credits ?? 0) : 0,
    bonus_credits_expiry: data?.bonus_expires_at ?? null,
  };
}

/** Last plan and credits seen on this device, shown while the server is unreachable. */
const SAVED_KEY = 'algoinsight.subscription:';
function readSaved(userId: string): Subscription | null {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY + userId) ?? 'null'); } catch { return null; }
}

/** Display only: the server ends plans itself and refuses plan changes coming from the app. */
function withoutLapsedPlan<T extends { plan: string; billing_cycle_end: string | null }>(row: T): T {
  const lapsed = row.plan !== 'starter' && (!row.billing_cycle_end || new Date(row.billing_cycle_end) <= new Date());
  return lapsed ? { ...row, plan: 'starter' } : row;
}

const PLAN_COLUMNS = 'plan, billing_cycle_end, razorpay_subscription_status, subscription_cancel_at_cycle_end';

async function fetchSubscriptionFor(userId: string) {
  // A fetch already running for a DIFFERENT user must never satisfy this one —
  // otherwise the new account renders the previous account's reward state.
  if (inflight && inflightUserId === userId) return inflight;
  inflightUserId = userId;
  inflight = (async () => {
    setStore({ loading: true });
    try {
      await (supabase as any).rpc('sync_expired_google_play_entitlement', { _user_id: userId });

      const { data, error } = await supabase
        .from('user_subscriptions')
        .select(PLAN_COLUMNS)
        .eq('user_id', userId)
        .maybeSingle();

      let planRow: any = !error ? data : null;

      if (!error && !data) {
        const { data: created, error: insertError } = await supabase
          .from('user_subscriptions')
          .insert({ user_id: userId, plan: 'starter' })
          .select(PLAN_COLUMNS)
          .single();
        if (insertError) await recoverBadSession(insertError);
        planRow = created ?? null;
      }

      if (planRow) {
        const balance = await fetchBalance(userId);
        const merged = { ...withoutLapsedPlan(planRow), ...balance } as unknown as Subscription;
        setStore({ subscription: merged, userId });
        try { localStorage.setItem(SAVED_KEY + userId, JSON.stringify(merged)); } catch { /* storage full */ }
        setBackendAdFreeCached(merged.plan === 'pro' || merged.plan === 'trader', userId);
      }
    } catch (e) {
      await recoverBadSession(e);
    } finally {
      if (storeState.userId !== userId || !storeState.subscription) {
        const saved = readSaved(userId);
        if (saved) setStore({ subscription: withoutLapsedPlan(saved), userId });
      }
      setStore({ loading: false });
      inflight = null;
      inflightUserId = null;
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
      // Drop the previous account's data BEFORE the new fetch resolves, so no
      // screen (reward popup, credits, profile) can show the old user's state.
      if (storeState.userId !== user.id && storeState.subscription !== null) {
        setStore({ subscription: null, userId: null, loading: true });
      }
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

  const monthlyCreditsRemaining = Math.max(0, subscription?.monthly_credits ?? 0);
  const purchasedCredits = subscription?.purchased_credits ?? 0;
  const bonusCreditsRemaining = subscription?.bonus_credits_expiry
    ? new Date(subscription.bonus_credits_expiry) > new Date() ? (subscription?.bonus_credits ?? 0) : 0
    : (subscription?.bonus_credits ?? 0);

  const totalCreditsAvailable = monthlyCreditsRemaining + bonusCreditsRemaining + purchasedCredits;

  return {
    subscription,
    plan,
    limits,
    loading,
    monthlyCreditsRemaining,
    bonusCreditsRemaining,
    purchasedCredits,
    totalCreditsAvailable,
    refetch,
  };
}
