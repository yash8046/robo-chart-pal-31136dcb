import { useState, useEffect, useMemo } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, Crown, Zap, Star, Play, ShoppingCart, Gift, Loader2, Check, AlertTriangle, Flame, History } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useCredits } from '@/hooks/useCredits';
import { useSubscription, PLAN_LIMITS, PLAY_PRODUCT_IDS, type PlanType } from '@/hooks/useSubscription';
import { showRewardedAd } from '@/lib/adService';
import { consumePurchase, fetchInAppPurchases, purchaseInApp, purchaseSubscription } from '@/lib/billingService';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { CreditsHeaderTotal, CreditsRewardHistory, DAILY_REWARD_AMOUNTS, getRewardDayIndex, RewardCountdownPill, RewardStreakCards } from '@/components/DailyRewardSystem';

async function verifyGooglePlayPurchase(result: { productId: string; purchaseToken: string; orderId?: string }, productType: 'subs' | 'inapp') {
  const { data, error } = await supabase.functions.invoke('verify-google-play-purchase', {
    body: { productId: result.productId, purchaseToken: result.purchaseToken, orderId: result.orderId, productType },
  });
  const message = data?.error || error?.message || 'Purchase verification failed';
  if (error || data?.error) {
    if (message.includes('Android Developer API') || message.includes('SERVICE_DISABLED') || message.includes('PERMISSION_DENIED')) {
      throw new Error('Payment was taken, but verification is blocked because Google Play Android Developer API is disabled. Enable it in Google Cloud, then contact support to credit this purchase.');
    }
    throw new Error(message);
  }
  return data;
}

const PLAN_CARDS: {
  id: PlanType;
  name: string;
  price: string;
  icon: typeof Zap;
  tag?: string;
  tone: 'starter' | 'trader' | 'pro';
  features: string[];
}[] = [
  {
    id: 'starter_plus',
    name: 'Starter',
    price: '₹99',
    icon: Zap,
    tone: 'starter',
    features: ['20 Monthly Credits', '5 Daily Credits', 'Trade History Unlocked', '10 SIP Limit'],
  },
  {
    id: 'trader',
    name: 'Trader',
    price: '₹299',
    icon: Star,
    tag: 'Best Value',
    tone: 'trader',
    features: ['100 Monthly Credits', 'Daily Credits Included', 'Detailed AI Reports', 'Priority Analysis', 'Unlimited SIP', 'All Starter benefits'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '₹499',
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
        boxShadow: '0 18px 48px hsl(0 0% 0% / 0.28), inset 0 1px 0 hsl(0 0% 100% / 0.06)',
      }}
    >
      {children}
    </section>
  );
}

export default function CreditsPage() {
  const { credits, balance, loading, addCredits, fetchCredits } = useCredits();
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

  const streakDay = getRewardDayIndex(canClaimDaily, subscription?.last_daily_claim);
  const displayStreak = Math.min(7, Math.max(1, streakDay + 1));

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

  const handleClaimDaily = async () => {
    if (claiming || !canClaimDaily) return;
    setClaiming(true);
    try {
      const { data, error } = await supabase.functions.invoke('claim-daily-credits');
      if (data?.claimed || error?.context?.status === 429) {
        toast.info('Already claimed today. Come back tomorrow.');
        setClaimedDay(streakDay);
        refetch();
      } else if (error || data?.error) {
        toast.error(data?.error || 'Could not claim credits. Try again later.');
      } else {
        toast.success(`Claimed ${data.added} credits!`);
        setClaimedDay(streakDay);
        fetchCredits();
        refetch();
      }
    } catch {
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
    const productId = PLAY_PRODUCT_IDS.subscriptions[planId as keyof typeof PLAY_PRODUCT_IDS.subscriptions];
    if (!productId) return;
    setBillingLoading(productId);
    try {
      const result = await purchaseSubscription(productId);
      if (result) {
        await verifyGooglePlayPurchase(result, 'subs');
        toast.success('Plan verified and credits added.');
        fetchCredits();
        refetch();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not verify Google Play billing.');
    } finally {
      setBillingLoading(null);
    }
  };

  const handleTopUp = async (pack: (typeof CREDIT_PACKS)[number]) => {
    if (billingLoading) return;
    setBillingLoading(pack.productId);
    try {
      const ownedPurchases = await fetchInAppPurchases();
      const pendingPurchase = ownedPurchases.find((purchase) => purchase.productId === pack.productId);
      const result = pendingPurchase ?? await purchaseInApp(pack.productId);
      if (!result) return;

      await verifyGooglePlayPurchase(result, 'inapp');
      const consumed = await consumePurchase(result.purchaseToken);
      await fetchCredits();
      await refetch();
      if (consumed) {
        toast.success(`${pack.credits} credits purchased!`);
      } else {
        toast.warning('Credits added, but Google Play consumption failed. Tap this pack again to recover before repurchasing.');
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

  const segments = [
    { key: 'daily', label: 'Daily', value: dailyCreditsRemaining, max: dailyMax, text: `${dailyCreditsRemaining}/${dailyMax}` },
    { key: 'monthly', label: 'Monthly', value: monthlyCreditsRemaining, max: monthlyMax, text: monthlyMax > 0 ? `${monthlyCreditsRemaining}/${monthlyMax}` : `${monthlyCreditsRemaining}` },
    { key: 'bonus', label: 'Extra', value: bonusCreditsRemaining, max: Math.max(planLimits.bonusCredits, bonusCreditsRemaining), text: `${bonusCreditsRemaining}` },
    { key: 'purchased', label: 'Top up', value: purchasedCredits, max: Math.max(purchasedCredits, 1), text: `${purchasedCredits}` },
  ] as const;

  return (
    <DesktopLayout>
      <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
        <div
          className="sticky top-0 z-40 border-b backdrop-blur-xl md:hidden"
          style={{
            background: 'linear-gradient(180deg, hsl(var(--background) / 0.90), hsl(var(--background) / 0.68))',
            borderColor: 'hsl(var(--border) / 0.45)',
          }}
        >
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

          <div className="space-y-5 overflow-x-hidden">
            <GlassSection className="p-5">
              <div
                className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full blur-3xl"
                style={{ background: 'radial-gradient(circle, hsl(var(--primary) / 0.34), transparent 68%)' }}
              />
              <div
                className="pointer-events-none absolute -bottom-20 left-8 h-40 w-40 rounded-full blur-3xl"
                style={{ background: 'radial-gradient(circle, hsl(204 90% 58% / 0.22), transparent 68%)' }}
              />

              <div className="relative z-10 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary" style={{ background: 'hsl(var(--primary) / 0.10)', borderColor: 'hsl(var(--primary) / 0.22)' }}>
                    <Sparkles className="h-3 w-3" />
                    {currentPlanLabel}
                  </div>
                  <div className="font-mono text-6xl font-extrabold leading-none tracking-tight text-foreground">
                    {credits === null || subLoading ? '—' : totalCredits}
                  </div>
                  <p className="mt-2 text-sm font-semibold text-muted-foreground">Total Credits</p>
                </div>
                <Link
                  to="/pricing"
                  className="shrink-0 rounded-2xl border px-3 py-2 text-[10px] font-bold text-primary transition-all active:scale-95"
                  style={{ background: 'hsl(var(--card) / 0.58)', borderColor: 'hsl(var(--primary) / 0.20)' }}
                >
                  Plans
                </Link>
              </div>

              {isLowCredits && credits !== null && (
                <div className="relative z-10 mt-4 flex items-center gap-2 rounded-2xl border px-3 py-2 text-[11px] text-warning" style={{ background: 'hsl(var(--warning) / 0.08)', borderColor: 'hsl(var(--warning) / 0.20)' }}>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Low balance — claim or earn more credits.
                </div>
              )}
            </GlassSection>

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
                          boxShadow: segment.value > 0 ? `0 0 16px ${segmentStyles[segment.key]}` : undefined,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </GlassSection>

            <GlassSection className="p-0">
              <div className="relative overflow-hidden p-4" style={{ background: 'linear-gradient(135deg, hsl(var(--primary) / 0.16), hsl(var(--gain) / 0.10), transparent 74%)' }}>
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                      <span className="grid h-8 w-8 place-items-center rounded-2xl" style={{ background: 'hsl(var(--gain) / 0.14)', boxShadow: '0 12px 26px hsl(var(--gain) / 0.18)' }}>
                        <Gift className="h-4 w-4 text-gain" />
                      </span>
                      Daily Login Rewards
                    </h2>
                    <p className="mt-1 text-[11px] font-semibold text-muted-foreground">Day {displayStreak} streak · next reward +{DAILY_REWARDS[streakDay]}</p>
                  </div>
                  <div className="shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold text-foreground" style={{ background: 'hsl(var(--card) / 0.62)', borderColor: 'hsl(var(--border) / 0.46)' }}>
                    {canClaimDaily ? 'Ready' : countdown}
                  </div>
                </div>

              <div className="grid grid-cols-7 gap-1.5">
                {DAILY_REWARDS.map((reward, i) => {
                  const isCurrent = i === streakDay && canClaimDaily;
                  const isClaimed = (!canClaimDaily && i === streakDay) || claimedDay === i || i < streakDay;
                  const isLocked = i > streakDay;
                  const isFinal = i === 6;

                  return (
                    <button
                      key={i}
                      disabled={!isCurrent || claiming}
                      onClick={isCurrent ? handleClaimDaily : undefined}
                      className={cn(
                        'relative flex min-w-0 flex-col items-center justify-center rounded-full border py-2 transition-all duration-300 active:scale-95',
                        isCurrent && 'animate-pulse-slow',
                        isLocked && 'blur-[0.2px]'
                      )}
                      style={{
                        minHeight: isFinal ? '68px' : '58px',
                        background: isCurrent
                          ? 'linear-gradient(180deg, hsl(var(--gain) / 0.20), hsl(var(--primary) / 0.08))'
                          : isClaimed
                            ? 'hsl(var(--gain) / 0.08)'
                            : 'hsl(var(--background) / 0.42)',
                        borderColor: isCurrent
                          ? 'hsl(var(--gain) / 0.45)'
                          : isFinal
                            ? 'hsl(var(--warning) / 0.35)'
                            : 'hsl(var(--border) / 0.55)',
                        boxShadow: isCurrent
                          ? '0 0 24px hsl(var(--gain) / 0.25)'
                          : isFinal
                            ? '0 0 18px hsl(var(--warning) / 0.14)'
                            : undefined,
                        opacity: isLocked ? 0.52 : 1,
                      }}
                    >
                      <span className="text-[8px] font-bold text-muted-foreground">D{i + 1}</span>
                      {isClaimed && !isCurrent ? (
                        <Check className="mt-1 h-4 w-4 text-gain" />
                      ) : isLocked ? (
                        <Lock className="mt-1 h-3.5 w-3.5 text-muted-foreground" />
                      ) : (
                        <span className={cn('mt-1 font-mono text-xs font-extrabold text-foreground', isFinal && 'text-sm text-warning')}>+{reward}</span>
                      )}
                      {isCurrent && claiming && <Loader2 className="absolute -right-1 -top-1 h-3.5 w-3.5 animate-spin text-gain" />}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={handleClaimDaily}
                disabled={!canClaimDaily || claiming}
                className="btn-gradient-primary mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-extrabold text-primary-foreground shadow-lg transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4" />}
                {canClaimDaily ? "Claim Today’s Reward" : 'Reward Claimed'}
              </button>
              </div>
            </GlassSection>

            <section className="overflow-x-hidden">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Subscription Plans</h2>
                  <p className="text-[10px] text-muted-foreground">Three plans, no sideways scrolling.</p>
                </div>
              </div>

              <div className="grid min-w-0 grid-cols-3 gap-2 overflow-visible">
                {PLAN_CARDS.map((p) => {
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
                        boxShadow: isPopular ? '0 18px 38px hsl(var(--primary) / 0.14)' : '0 12px 28px hsl(0 0% 0% / 0.18)',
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
                          {p.price}<span className="text-[8px] font-semibold text-muted-foreground">/mo</span>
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
                        {billingLoading === PLAY_PRODUCT_IDS.subscriptions[p.id as keyof typeof PLAY_PRODUCT_IDS.subscriptions] ? 'Opening…' : isCurrent ? 'Current' : 'Upgrade'}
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
                    <span className="block text-[10px] text-muted-foreground">Watch ad · max {planLimits.maxAdsPerDay} per day</span>
                  </span>
                  <span className="font-mono text-xl font-black text-gain">+1</span>
                </button>
              </GlassSection>
            )}

            <GlassSection className="p-3.5">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
                <ShoppingCart className="h-4 w-4 text-primary" />
                Credit Packs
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
