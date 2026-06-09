import { useState, useEffect } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, Crown, Zap, Star, Play, ShoppingCart, Gift, Loader2, Check, AlertTriangle, Flame, CalendarCheck, Gem, Sparkles, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useCredits } from '@/hooks/useCredits';
import { useSubscription, PLAN_LIMITS, PLAY_PRODUCT_IDS, type PlanType } from '@/hooks/useSubscription';
import { showRewardedAd } from '@/lib/adService';
import { processPurchaseFailSafe, purchaseInApp, purchaseSubscription, recoverPendingPurchases } from '@/lib/billingService';
import { Capacitor } from '@capacitor/core';
import { payWithRazorpay, subscribeWithRazorpay, isSubscriptionProduct } from '@/lib/razorpayService';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { CreditsHeaderTotal, DAILY_REWARD_AMOUNTS, getRewardDayIndexFromStreak, RewardCountdownPill, RewardStreakCards } from '@/components/DailyRewardSystem';
import { useGamificationContext } from '@/contexts/GamificationContext';
import GlassPopup from '@/components/ui/glass-popup';
import { haptics } from '@/lib/haptics';

const PLAN_CARDS: {
  id: PlanType;
  name: string;
  price: string;
  period: string;
  icon: typeof Zap;
  tag?: string;
  tone: 'starter' | 'trader' | 'pro';
  features: string[];
}[] = [
  {
    id: 'starter_plus',
    name: 'Starter',
    price: '₹99',
    period: '/mo',
    icon: Zap,
    tone: 'starter',
    features: ['20 Monthly Credits', '5 Daily Credits', 'Trade History Unlocked', '10 SIP Limit'],
  },
  {
    id: 'trader',
    name: 'Trader',
    price: '₹299',
    period: '/mo',
    icon: Star,
    tag: 'Best Value',
    tone: 'trader',
    features: ['100 Monthly Credits', 'Daily Credits Included', 'Detailed AI Reports', 'Priority Analysis', 'Unlimited SIP', 'Ad-Free Experience', 'All Starter benefits'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '₹499',
    period: '/mo',
    icon: Crown,
    tone: 'pro',
    features: ['250 Monthly Credits', '5 Daily Credits', 'All benefits of Trader plan', 'Ad-Free Experience', 'Priority Access'],
  },
];

const YEARLY_PLAN_CARDS: typeof PLAN_CARDS = [
  {
    id: 'starter_plus',
    name: 'Starter',
    price: '₹999',
    period: '/yr',
    icon: Zap,
    tone: 'starter',
    features: ['20 Monthly Credits', '5 Daily Credits', 'Trade History Unlocked', '10 SIP Limit'],
  },
  {
    id: 'trader',
    name: 'Trader',
    price: '₹2999',
    period: '/yr',
    icon: Star,
    tag: 'Best Value',
    tone: 'trader',
    features: ['100 Monthly Credits', 'Daily Credits Included', 'Detailed AI Reports', 'Priority Analysis', 'Unlimited SIP', 'Ad-Free Experience', 'All Starter benefits'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '₹4999',
    period: '/yr',
    icon: Crown,
    tone: 'pro',
    features: ['250 Monthly Credits', '5 Daily Credits', 'All benefits of Trader plan', 'Ad-Free Experience', 'Priority Access'],
  },
];

const CREDIT_PACKS = [
  { credits: 25, price: '₹49', productId: PLAY_PRODUCT_IDS.topups.credits_25 },
  { credits: 60, price: '₹99', best: true, productId: PLAY_PRODUCT_IDS.topups.credits_60 },
  { credits: 150, price: '₹199', productId: PLAY_PRODUCT_IDS.topups.credits_150 },
];

const segmentStyles = {
  daily: 'hsl(var(--warning))',
  monthly: 'hsl(var(--primary))',
  bonus: 'hsl(var(--gain))',
  purchased: 'hsl(var(--accent-foreground))',
};

const clampPercent = (value: number, max: number) => {
  if (max <= 0) return value > 0 ? 100 : 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
};

function GlassSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section
      className={cn('relative overflow-hidden rounded-3xl border p-4 backdrop-blur-xl', className)}
      style={{
        background: 'linear-gradient(145deg, hsl(var(--card) / 0.70), hsl(var(--background) / 0.42))',
        borderColor: 'hsl(var(--border) / 0.55)',
      }}
    >
      {children}
    </section>
  );
}

function PurchaseCelebrationPopup({
  open,
  onClose,
  title,
  subtitle,
  creditsAdded,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  creditsAdded?: number;
}) {
  return (
    <GlassPopup
      open={open}
      onClose={onClose}
      centered
      maxWidth={330}
      showClose={false}
      closeOnBackdrop
      swipeToClose={false}
      zIndex={9800}
    >
      <div className="relative overflow-hidden py-2 text-center">
        <div className="absolute left-1/2 top-8 h-24 w-24 -translate-x-1/2 rounded-full blur-2xl" style={{ background: 'hsl(var(--gain) / 0.18)' }} />
        <div className="relative mx-auto mb-3 grid h-16 w-16 place-items-center rounded-3xl border" style={{ background: 'linear-gradient(135deg, hsl(var(--gain) / 0.18), hsl(var(--primary) / 0.12))', borderColor: 'hsl(var(--gain) / 0.28)', boxShadow: '0 0 30px hsl(var(--gain) / 0.18)' }}>
          <CheckCircle2 className="h-8 w-8 text-gain" />
          <Sparkles className="absolute -right-1 -top-1 h-4 w-4 animate-pulse text-primary" />
        </div>
        <p className="text-[10px] font-black uppercase tracking-widest text-gain">Payment Successful</p>
        <h2 className="mt-1 text-xl font-black text-foreground">{title}</h2>
        <p className="mt-1 text-xs font-medium text-muted-foreground">{subtitle}</p>
        {typeof creditsAdded === 'number' && creditsAdded > 0 && (
          <div className="mx-auto mt-4 inline-flex items-center gap-2 rounded-2xl border px-4 py-2" style={{ background: 'hsl(var(--primary) / 0.10)', borderColor: 'hsl(var(--primary) / 0.22)' }}>
            <Zap className="h-4 w-4 text-primary" />
            <span className="font-mono text-lg font-black text-foreground">+{creditsAdded}</span>
            <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Credits</span>
          </div>
        )}
        <button
          onClick={onClose}
          className="mt-5 min-h-11 w-full rounded-2xl px-4 text-sm font-extrabold text-primary-foreground transition-all active:scale-[0.98]"
          style={{ background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--gain)))' }}
        >
          Done
        </button>
      </div>
    </GlassPopup>
  );
}

export default function CreditsPage() {
  const { credits, balance, loading, addCredits, addLocalCredits, fetchCredits } = useCredits();
  const {
    plan,
    subscription,
    canClaimDaily,
    loading: subLoading,
    refetch,
  } = useSubscription();
  const planLimits = PLAN_LIMITS[plan];
  const [adLoading, setAdLoading] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimedDay, setClaimedDay] = useState<number | null>(null);
  const [billingLoading, setBillingLoading] = useState<string | null>(null);
  const [forceUpdate, setForceUpdate] = useState(false);
  const [purchaseCelebration, setPurchaseCelebration] = useState<{ title: string; subtitle: string; creditsAdded?: number } | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');

  const { streak: gamificationStreak } = useGamificationContext();
  const effectiveStreak = Math.max(
    Number(subscription?.daily_reward_streak ?? 0),
    Number(gamificationStreak?.currentStreak ?? 0),
  );
  const streakDay = getRewardDayIndexFromStreak(canClaimDaily, subscription?.last_daily_claim, effectiveStreak);
  const displayStreak = Math.min(7, Math.max(1, effectiveStreak || 1));

  const [countdown, setCountdown] = useState('');
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
      const tomorrow = new Date(istNow);
      tomorrow.setUTCHours(0, 0, 0, 0);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      const diff = tomorrow.getTime() - istNow.getTime();
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setCountdown(`${h}h ${m}m ${s}s`);
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    recoverPendingPurchases()
      .then((changed) => {
        if (changed) return Promise.all([fetchCredits(), refetch()]);
      })
      .catch(() => {});
  }, [fetchCredits, refetch]);

  useEffect(() => {
    if (!purchaseCelebration) return;
    haptics.success();
    const timer = setTimeout(() => setPurchaseCelebration(null), 4200);
    return () => clearTimeout(timer);
  }, [purchaseCelebration]);

  const handleClaimDaily = async () => {
    if (claiming || !canClaimDaily) return;
    setClaiming(true);
    // Optimistic UI — mark today claimed immediately, refetch in background.
    setClaimedDay(streakDay);
    try {
      const { data, error } = await supabase.functions.invoke('claim-daily-credits');
      if (data?.claimed || error?.context?.status === 429) {
        toast.info('Already claimed today. Come back tomorrow.');
      } else if (error || data?.error) {
        // Roll back optimistic state on real failure
        setClaimedDay(null);
        toast.error(data?.error || 'Could not claim credits. Try again later.');
      } else {
        toast.success(`Claimed ${data.added} credits!`);
      }
      // Fire-and-forget refresh; don't block the spinner on it.
      Promise.all([fetchCredits(), refetch()]).catch(() => {});
    } catch {
      setClaimedDay(null);
      toast.error('Something went wrong.');
    } finally {
      setClaiming(false);
    }
  };

  const handleWatchAd = async () => {
    if (adLoading || loading) return;
    setAdLoading(true);
    try {
      try {
        const adResult = await showRewardedAd('Credits');
        if (!adResult.granted || !adResult.adShown) {
          toast.error('Rewarded ad is not ready. Please try again in a moment.');
          return;
        }
      } catch {
        toast.error('Rewarded ad failed to show. Please try again.');
        return;
      }
      const success = await addCredits(1, 'ad_reward');
      if (success) toast.success('Earned 1 credit!');
      else toast.error('Could not add reward credit. Please try again.');
    } catch {
      toast.error('Something went wrong. Try again.');
    } finally {
      setAdLoading(false);
    }
  };

  const handleUpgrade = async (planId: PlanType) => {
    if (planId === 'starter' || planId === plan || billingLoading) return;
    const productId = billingCycle === 'yearly'
      ? PLAY_PRODUCT_IDS.yearly[planId as keyof typeof PLAY_PRODUCT_IDS.yearly]
      : PLAY_PRODUCT_IDS.subscriptions[planId as keyof typeof PLAY_PRODUCT_IDS.subscriptions];
    if (!productId) return;
    setBillingLoading(productId);
    try {
      // Web users → Razorpay (recurring subscription); native Android → Google Play Billing
      if (!Capacitor.isNativePlatform()) {
        const res = isSubscriptionProduct(productId)
          ? await subscribeWithRazorpay(productId)
          : await payWithRazorpay(productId);
        if (res.cancelled) return;
        if (!res.success) {
          toast.error(res.error || 'Payment failed');
          return;
        }
        // Credits arrive via webhook (subscription.charged). Poll briefly so UI reflects it.
        await fetchCredits();
        await refetch();
        setTimeout(async () => { await fetchCredits(); await refetch(); }, 4000);
        toast.success('Subscription activated! Credits will appear shortly.');
        setPurchaseCelebration({ title: 'Plan Activated', subtitle: 'Auto-renewing monthly. Manage anytime in Profile.', creditsAdded: res.creditsAdded });
        return;
      }
      const result = await purchaseSubscription(productId);
      if (result) {
        const { verified } = await processPurchaseFailSafe(result, 'subs');
        await fetchCredits();
        await refetch();
        const creditedAmount = Number(verified.creditsAdded ?? verified.credits_added ?? 0);
        if (creditedAmount > 0) {
          // Credits + plan activated. Server-side verification continues silently in background.
          toast.success('Plan activated! Credits added.');
          setPurchaseCelebration({ title: 'Plan Activated', subtitle: 'Your subscription is ready.', creditsAdded: creditedAmount });
        } else if (verified.duplicate) {
          toast.success('Plan already verified.');
          setPurchaseCelebration({ title: 'Plan Already Active', subtitle: 'Your subscription is ready.' });
        } else if (verified.pending || verified.pendingVerification) {
          toast.info('Payment received. Credits will appear shortly.');
        } else {
          toast.success('Plan verified and credits added.');
          setPurchaseCelebration({ title: 'Plan Activated', subtitle: 'Your subscription is ready.' });
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not verify Google Play billing.');
    } finally {
      setBillingLoading(null);
    }
  };

  const handleTopUp = async (pack: (typeof CREDIT_PACKS)[number]) => {
    if (billingLoading) return;
    const unitPrice = Number(pack.price.replace(/[^0-9.]/g, '')) || 0;
    const totalAmount = unitPrice;
    setBillingLoading(pack.productId);
    try {
      // Web users → Razorpay; native Android → Google Play Billing
      if (!Capacitor.isNativePlatform()) {
        const res = await payWithRazorpay(pack.productId);
        if (res.cancelled) {
          return;
        }
        if (!res.success) {
          toast.error(res.error || 'Payment failed');
          return;
        }
        const added = res.creditsAdded ?? pack.credits;
        addLocalCredits(added);
        await fetchCredits();
        await refetch();
        toast.success(`${pack.price} purchase successful! +${added} credits added`);
        setPurchaseCelebration({ title: 'Credits Added', subtitle: `${pack.price} purchase complete`, creditsAdded: added });
        setForceUpdate((p) => !p);
        return;
      }
      console.log('BUY TAP DEBUG:', { productId: pack.productId, quantity: 1, totalAmount, credits: pack.credits, price: pack.price });
      console.log('SECOND PURCHASE DEBUG: token source decision', {
        productId: pack.productId,
        willReuseOldOwnedPurchase: false,
        oldPurchaseToken: null,
        oldOrderId: null,
      });
      const result = await purchaseInApp(pack.productId, 1, totalAmount);
      console.log('STEP 1: Purchase result', result);
      console.log('Token flow:', {
        purchaseToken: result?.purchaseToken ?? null,
        isNew: true,
        reusedOwnedPurchase: false,
        alreadyProcessed: false,
        productId: result?.productId ?? pack.productId,
        orderId: result?.orderId ?? null,
      });
      if (!result) return;

      const { verified, consumed } = await processPurchaseFailSafe(result, 'inapp');
      console.log('FINAL VERIFIED RESULT:', verified);
      console.log('STEP 3: Backend response', verified);
      console.log('STEP 4: Consume result', consumed);
      console.log('Consumption status:', {
        purchaseToken: result.purchaseToken,
        consumed,
      });
      console.log('Token flow:', {
        purchaseToken: result.purchaseToken,
        isNew: true,
        alreadyProcessed: Boolean(verified.alreadyProcessed || verified.duplicate),
        creditsAdded: verified.creditsAdded ?? verified.credits_added ?? 0,
        pending: Boolean(verified.pending || verified.pendingVerification),
      });
      const creditedAmount = Number(verified.creditsAdded ?? verified.credits_added ?? 0);
      const displayedCreditAmount = creditedAmount > 0 ? creditedAmount : pack.credits;
      const hasSuccessfulCredit = verified.success && (creditedAmount > 0 || verified.fallbackCredited || verified.alreadyProcessed || verified.duplicate);

      if (hasSuccessfulCredit && creditedAmount > 0) {
        addLocalCredits(displayedCreditAmount);
      }

      console.log('UI UPDATE TRIGGERED');
      console.log('NEW CREDITS:', (credits ?? 0) + (hasSuccessfulCredit && creditedAmount > 0 ? displayedCreditAmount : 0));

      if (hasSuccessfulCredit) {
        const purchasedAmount = displayedCreditAmount;
        const displayPrice = `₹${totalAmount}`;
        toast.success(`${displayPrice} purchase successful! +${purchasedAmount} credits added`);
        setPurchaseCelebration({ title: 'Credits Added', subtitle: `${displayPrice} purchase complete`, creditsAdded: purchasedAmount });
      } else if (verified.pending || verified.pendingVerification) {
        toast.info('Payment received. Credits will appear shortly.');
      } else {
        toast.error('Purchase failed. Please contact support.');
      }

      await new Promise((res) => setTimeout(res, 1000));
      await fetchCredits();
      await refetch();
      setForceUpdate((prev) => !prev);

      if (verified.pending) {
        setTimeout(async () => {
          await fetchCredits();
          await refetch();
          setForceUpdate((prev) => !prev);
        }, 3000);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not complete top-up.');
    } finally {
      setBillingLoading(null);
    }
  };

  const dailyMax = Math.max(planLimits.dailyCredits, 0);
  const monthlyMax = Math.max(planLimits.monthlyCredits, 0);
  const totalCredits = Math.max(0, balance?.total ?? credits ?? 0);
  const dailyCreditsRemaining = balance?.daily ?? 0;
  const monthlyCreditsRemaining = balance?.monthly ?? 0;
  const purchasedCredits = balance?.purchased ?? 0;
  const bonusCreditsRemaining = balance?.bonus ?? 0;
  const isLowCredits = totalCredits <= 2;
  const currentPlanLabel = planLimits.label === 'Free' ? 'Free Plan' : `${planLimits.label} Plan`;
  const isPaidPlan = plan !== 'starter';
  const billingEnd = subscription?.billing_cycle_end ? new Date(subscription.billing_cycle_end) : null;
  const planExpiryInfo = isPaidPlan && billingEnd
    ? (() => {
        const msLeft = billingEnd.getTime() - Date.now();
        const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
        const dateStr = billingEnd.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        if (daysLeft <= 0) return { label: `Expired on ${dateStr}`, urgent: true, expired: true };
        if (daysLeft <= 7) return { label: `Expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} • ${dateStr}`, urgent: true, expired: false };
        return { label: `Renews on ${dateStr} • ${daysLeft} days left`, urgent: false, expired: false };
      })()
    : null;

  const segments = [
    { key: 'daily', label: 'Daily', value: dailyCreditsRemaining, max: dailyMax, text: `${dailyCreditsRemaining}/${dailyMax}` },
    { key: 'monthly', label: 'Monthly', value: monthlyCreditsRemaining, max: monthlyMax, text: monthlyMax > 0 ? `${monthlyCreditsRemaining}/${monthlyMax}` : `${monthlyCreditsRemaining}` },
    { key: 'bonus', label: 'Extra', value: bonusCreditsRemaining, max: Math.max(planLimits.bonusCredits, bonusCreditsRemaining), text: `${bonusCreditsRemaining}` },
    { key: 'purchased', label: 'Top up', value: purchasedCredits, max: Math.max(purchasedCredits, 1), text: `${purchasedCredits}` },
  ] as const;

  return (
    <DesktopLayout>
      <PurchaseCelebrationPopup
        open={Boolean(purchaseCelebration)}
        onClose={() => setPurchaseCelebration(null)}
        title={purchaseCelebration?.title ?? ''}
        subtitle={purchaseCelebration?.subtitle ?? ''}
        creditsAdded={purchaseCelebration?.creditsAdded}
      />
      <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
        <div className="sticky top-0 z-40 md:hidden">
          <TopBar />
        </div>

        <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))]" style={{ scrollbarWidth: 'none' }}>
          <div className="mb-4 flex min-w-0 items-center gap-3">
            <Link
              to="/profile"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border text-muted-foreground transition-all active:scale-95"
              style={{ background: 'hsl(var(--card) / 0.55)', borderColor: 'hsl(var(--border) / 0.55)' }}
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-foreground">Credits & Subscription</h1>
              <p className="text-[11px] text-muted-foreground">Manage rewards, balance and plan</p>
            </div>
          </div>

            <div key={String(forceUpdate)} className="credits-page space-y-5 overflow-x-hidden">
            <div className="relative">
              <CreditsHeaderTotal totalCredits={totalCredits} loading={credits === null || subLoading} planLabel={currentPlanLabel} />
              {planExpiryInfo && (
                <div
                  className={`mt-3 flex items-center gap-2 rounded-2xl border px-3 py-2 text-[11px] font-semibold ${planExpiryInfo.urgent ? 'text-warning' : 'text-muted-foreground'}`}
                  style={{
                    background: planExpiryInfo.urgent ? 'hsl(var(--warning) / 0.08)' : 'hsl(var(--card) / 0.55)',
                    borderColor: planExpiryInfo.urgent ? 'hsl(var(--warning) / 0.20)' : 'hsl(var(--border) / 0.55)',
                  }}
                >
                  <Crown className="h-3.5 w-3.5" />
                  {planExpiryInfo.label}
                </div>
              )}
              {isLowCredits && credits !== null && (
                <div className="mt-3 flex items-center gap-2 rounded-2xl border px-3 py-2 text-[11px] text-warning" style={{ background: 'hsl(var(--warning) / 0.08)', borderColor: 'hsl(var(--warning) / 0.20)' }}>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Low balance — claim or earn more credits.
                </div>
              )}
            </div>

            <GlassSection>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Credit Usage</h2>
                  <p className="text-[10px] text-muted-foreground">Daily → Monthly → Purchased → Bonus</p>
                </div>
                <Zap className="h-4 w-4 text-primary" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                {segments.map((segment) => (
                  <div key={segment.key} className="min-w-0 rounded-2xl border px-2.5 py-2.5" style={{ background: 'hsl(var(--background) / 0.36)', borderColor: 'hsl(var(--border) / 0.45)' }}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                        <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: segmentStyles[segment.key] }} />
                        <span className="truncate">{segment.label}</span>
                      </div>
                      <div className="shrink-0 font-mono text-[11px] font-bold text-foreground">{segment.text}</div>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'hsl(var(--muted) / 0.38)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${clampPercent(segment.value, segment.max)}%`,
                          background: segmentStyles[segment.key],
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </GlassSection>

            <GlassSection className="p-0 shadow-2xl">
              <div className="relative overflow-hidden p-5" style={{ background: 'linear-gradient(145deg, hsl(var(--card) / 0.74), hsl(var(--primary) / 0.14), hsl(var(--gain) / 0.10), hsl(190 90% 72% / 0.08))' }}>
                <div className="pointer-events-none absolute -right-10 -top-14 h-32 w-32 rounded-full blur-3xl" style={{ background: 'hsl(var(--primary) / 0.24)' }} />
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-xl font-black tracking-normal text-foreground">
                      <span className="grid h-10 w-10 place-items-center rounded-2xl" style={{ background: 'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(var(--gain) / 0.16))', boxShadow: '0 0 24px hsl(var(--primary) / 0.16)' }}>
                        <Gift className="h-4 w-4 text-gain" />
                      </span>
                      Daily Rewards
                    </h2>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black text-foreground" style={{ background: 'hsl(var(--background) / 0.34)', borderColor: 'hsl(var(--warning) / 0.24)' }}>
                        <Flame className="h-3.5 w-3.5 text-warning" /> {displayStreak} Day Streak
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black text-foreground" style={{ background: 'hsl(var(--background) / 0.34)', borderColor: 'hsl(var(--primary) / 0.24)' }}>
                        <Gift className="h-3.5 w-3.5 text-primary" /> Next Reward: +{DAILY_REWARD_AMOUNTS[streakDay]}
                      </span>
                    </div>
                  </div>
                  <RewardCountdownPill countdown={countdown} canClaimDaily={canClaimDaily} />
                </div>

                <RewardStreakCards currentDayIndex={streakDay} canClaimDaily={canClaimDaily} claimedDay={claimedDay} layout="popup" onClaim={handleClaimDaily} claiming={claiming} />

                <div className="mt-4 h-2 overflow-hidden rounded-full" style={{ background: 'hsl(var(--background) / 0.42)' }}>
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(displayStreak / 7) * 100}%`, background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--gain)), hsl(var(--warning)))' }} />
                </div>

              <button
                onClick={handleClaimDaily}
                disabled={!canClaimDaily || claiming}
                className="reward-claim-button mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-extrabold text-primary-foreground transition-all active:scale-[0.98] disabled:opacity-75"
              >
                {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : canClaimDaily ? <Gift className="h-4 w-4" /> : <CalendarCheck className="h-4 w-4" />}
                {claiming ? 'Claiming…' : canClaimDaily ? 'Claim Reward' : `Next reward in ${countdown}`}
              </button>
              </div>
            </GlassSection>

            <section className="overflow-x-hidden">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Subscription Plans</h2>
                  <p className="text-[10px] text-muted-foreground">Three plans, no sideways scrolling.</p>
                </div>
                <div className="flex rounded-2xl border p-0.5" style={{ borderColor: 'hsl(var(--border) / 0.55)', background: 'hsl(var(--background) / 0.36)' }}>
                  <button
                    onClick={() => setBillingCycle('monthly')}
                    className={cn(
                      'rounded-xl px-2.5 py-1 text-[10px] font-extrabold transition-all',
                      billingCycle === 'monthly' ? 'text-primary-foreground shadow-sm' : 'text-muted-foreground'
                    )}
                    style={billingCycle === 'monthly' ? { background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--gain)))' } : undefined}
                  >
                    Monthly
                  </button>
                  <button
                    onClick={() => setBillingCycle('yearly')}
                    className={cn(
                      'rounded-xl px-2.5 py-1 text-[10px] font-extrabold transition-all',
                      billingCycle === 'yearly' ? 'text-primary-foreground shadow-sm' : 'text-muted-foreground'
                    )}
                    style={billingCycle === 'yearly' ? { background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--gain)))' } : undefined}
                  >
                    Yearly
                  </button>
                </div>
              </div>

              <div className="grid min-w-0 grid-cols-3 gap-2 overflow-visible">
                {(billingCycle === 'monthly' ? PLAN_CARDS : YEARLY_PLAN_CARDS).map((p) => {
                  const isCurrent = p.id === plan;
                  const isPopular = p.id === 'trader';
                  const Icon = p.icon;

                  return (
                    <article
                      key={p.id}
                      className={cn('relative min-w-0 rounded-3xl border p-2.5 backdrop-blur-xl transition-all duration-300 active:scale-[0.98]', isPopular && 'z-10 -mt-2 p-3')}
                      style={{
                        background: isPopular
                          ? 'linear-gradient(160deg, hsl(var(--primary) / 0.17), hsl(268 88% 66% / 0.10), hsl(var(--card) / 0.72))'
                          : p.tone === 'pro'
                            ? 'linear-gradient(160deg, hsl(268 88% 66% / 0.11), hsl(var(--card) / 0.70))'
                            : 'linear-gradient(160deg, hsl(var(--card) / 0.72), hsl(var(--background) / 0.42))',
                        borderColor: isPopular ? 'hsl(var(--primary) / 0.35)' : 'hsl(var(--border) / 0.55)',
                      }}
                    >
                      {p.tag && (
                        <div className="mb-2 rounded-full px-1.5 py-1 text-center text-[7px] font-extrabold uppercase tracking-wide text-primary-foreground" style={{ background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(204 90% 58%))' }}>
                          {p.tag}
                        </div>
                      )}

                      {isCurrent && (
                        <div className="mb-2 rounded-full border px-1.5 py-1 text-center text-[7px] font-bold uppercase text-gain" style={{ background: 'hsl(var(--gain) / 0.10)', borderColor: 'hsl(var(--gain) / 0.22)' }}>
                          Current
                        </div>
                      )}

                      <div className="mb-2 flex min-w-0 flex-col items-center text-center">
                        <div className="mb-1 grid h-8 w-8 place-items-center rounded-2xl" style={{ background: isPopular ? 'hsl(var(--primary) / 0.16)' : 'hsl(var(--background) / 0.42)' }}>
                          <Icon className={cn('h-4 w-4', isPopular ? 'text-primary' : p.tone === 'pro' ? 'text-primary' : 'text-muted-foreground')} />
                        </div>
                        <h3 className="truncate text-[11px] font-extrabold text-foreground">{p.name}</h3>
                        <div className="mt-1 text-lg font-black tracking-tight text-foreground">
                          {p.price}<span className="text-[8px] font-semibold text-muted-foreground">{p.period}</span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {p.features.map((feature) => (
                          <div key={feature} className="flex min-w-0 items-start gap-1">
                            <Check className="mt-0.5 h-2.5 w-2.5 shrink-0 text-gain" />
                            <span className="min-w-0 text-[8px] leading-tight text-muted-foreground">{feature}</span>
                          </div>
                        ))}
                      </div>

                      <button
                        onClick={() => handleUpgrade(p.id)}
                        disabled={isCurrent}
                        className={cn(
                          'mt-3 min-h-9 w-full rounded-2xl text-[9px] font-extrabold transition-all active:scale-95 disabled:opacity-70',
                          isPopular ? 'btn-gradient-primary text-primary-foreground' : 'border text-foreground'
                        )}
                        style={!isPopular ? { background: 'hsl(var(--background) / 0.45)', borderColor: 'hsl(var(--border) / 0.55)' } : undefined}
                      >
                        {billingLoading === (billingCycle === 'yearly'
                          ? PLAY_PRODUCT_IDS.yearly[p.id as keyof typeof PLAY_PRODUCT_IDS.yearly]
                          : PLAY_PRODUCT_IDS.subscriptions[p.id as keyof typeof PLAY_PRODUCT_IDS.subscriptions]) ? 'Opening…' : isCurrent ? 'Current' : 'Upgrade'}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>

            {!planLimits.noAds && (
              <GlassSection className="p-3.5">
                <button onClick={handleWatchAd} disabled={adLoading || loading} className="flex min-h-14 w-full items-center gap-3 rounded-2xl text-left transition-all active:scale-[0.98] disabled:opacity-50">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" style={{ background: 'hsl(var(--gain) / 0.12)' }}>
                    {adLoading ? <Loader2 className="h-5 w-5 animate-spin text-gain" /> : <Play className="h-5 w-5 text-gain" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-foreground">Earn Credits</span>
                    <span className="block text-[10px] text-muted-foreground">Watch ad · no daily cap</span>
                  </span>
                  <span className="font-mono text-xl font-black text-gain">+1</span>
                </button>
              </GlassSection>
            )}

            <GlassSection className="p-3.5">
              <div className="mb-3 flex items-center justify-between gap-3 text-sm font-bold text-foreground">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-primary" />
                  Credit Packs
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {CREDIT_PACKS.map((pack) => (
                  <button
                    key={pack.credits}
                    onClick={() => handleTopUp(pack)}
                    disabled={billingLoading === pack.productId}
                    className="relative min-h-24 min-w-0 rounded-3xl border p-2 text-center transition-all active:scale-95"
                    style={{
                      background: pack.best ? 'linear-gradient(160deg, hsl(var(--primary) / 0.13), hsl(var(--gain) / 0.08))' : 'hsl(var(--background) / 0.38)',
                      borderColor: pack.best ? 'hsl(var(--primary) / 0.30)' : 'hsl(var(--border) / 0.55)',
                    }}
                  >
                    {pack.best && <span className="mb-1 block text-[7px] font-black uppercase text-primary">Best</span>}
                    <span className="block font-mono text-xl font-black text-foreground">
                      {billingLoading === pack.productId ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : pack.credits}
                    </span>
                    <span className="block text-[8px] text-muted-foreground">credits</span>
                    <span className="mt-1 block text-xs font-extrabold text-primary">{pack.price}</span>
                  </button>
                ))}
              </div>
            </GlassSection>
          </div>
        </main>
      </div>
    </DesktopLayout>
  );
}
