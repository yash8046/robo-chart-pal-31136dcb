import { useState, useEffect, useCallback, useMemo } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, Crown, Zap, Star, Play, ShoppingCart, Loader2, Check, X, AlertTriangle, Sparkles, CheckCircle2, Wallet, TrendingUp, History, RefreshCw, Coins } from 'lucide-react';
import AnimatedNumber from '@/components/AnimatedNumber';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { AD_CREDITS_USED_UP, adCreditsUsedUp, useCredits } from '@/hooks/useCredits';
import { useSubscription, PLAN_LIMITS, PLAY_PRODUCT_IDS, type PlanType } from '@/hooks/useSubscription';
import { showRewardedAd } from '@/lib/adService';
import { processPurchaseFailSafe, purchaseInApp, purchaseSubscription, recoverPendingPurchases, restorePurchases } from '@/lib/billingService';
import { isAppleStore, fetchAppleProducts, processAppleTransaction, purchaseAppleProduct, purchaseAppleSubscription, restoreApplePurchases, openAppleManageSubscriptions, type AppleProductInfo } from '@/lib/appleBillingService';
import { Capacitor } from '@capacitor/core';
import { cancelRazorpaySubscription, payWithRazorpay, subscribeWithRazorpay } from '@/lib/razorpayService';
import { GOOGLE_SUBSCRIPTIONS_URL } from '@/lib/storeLinks';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import GlassPopup from '@/components/ui/glass-popup';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { haptics } from '@/lib/haptics';
import { usePricing } from '@/hooks/usePricing';
import { usePlayBillingPrices } from '@/hooks/usePlayBillingPrices';
import { formatLocalPrice, PLAN_CODE_TO_SUBSCRIPTION, type PlanCode } from '@/lib/regionalPricing';
import { pickBestOffer, type OfferSelection } from '@/lib/playOffers';
import { useUserRegion } from '@/hooks/useUserRegion';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';

type PlanFeature = { label: string; ok?: boolean };

const COMPACT_FEATURES: Record<'starter_plus' | 'trader' | 'pro', PlanFeature[]> = {
  starter_plus: [
    { label: '20 Monthly Credits' },
    { label: 'Basic AI Reports' },
    { label: 'Cloud sync' },
    { label: '10 SIP Limit' },
    { label: 'Realtime market data', ok: false },
    { label: 'Limit / AMO orders', ok: false },
  ],
  trader: [
    { label: '100 Monthly Credits' },
    { label: 'Realtime data · up to 12× faster' },
    { label: 'Limit, AMO & bracket orders' },
    { label: 'SIP (scheduled investing)' },
    { label: 'Cloud sync across devices' },
    { label: 'Ad-Free' },
  ],
  pro: [
    { label: '250 Monthly Credits' },
    { label: 'Realtime data · up to 12× faster' },
    { label: 'Limit, AMO & bracket orders' },
    { label: 'SIP (scheduled investing)' },
    { label: 'Cloud sync across devices' },
    { label: 'Ad-Free' },
  ],
};

/**
 * Plan progression model for the pricing cards.
 * Every claim below maps 1:1 to an entitlement that already exists in
 * PLAN_LIMITS / COMPACT_FEATURES — no invented differentiators.
 */
type PlanDetail = {
  tagline: string;
  badge?: string;
  credits: number;
  creditDelta?: string;
  core: { label: string; sub?: string }[];
  upgradeTitle?: string;
  upgrade?: string[];
  missingTitle?: string;
  missing?: { label: string; sub: string }[];
  nextHint?: string;
};

const PLAN_DETAILS: Record<'starter_plus' | 'trader' | 'pro', PlanDetail> = {
  starter_plus: {
    tagline: 'For casual users',
    credits: 20,
    core: [
      { label: '20 Monthly Credits', sub: 'Refills on each billing cycle' },
      { label: 'Basic AI Reports' },
      { label: 'Cloud sync across devices', sub: 'Free trades stay on-device; Basic uploads to cloud' },
      { label: '10 SIP Limit', sub: 'Up to 10 active SIPs' },
    ],
    missingTitle: "You're missing",
    missing: [
      { label: 'Realtime market data', sub: 'Free + Basic get a slower refresh; Pro/Elite stream up to 12× faster' },
      { label: 'Limit / AMO / bracket orders', sub: 'Need the server scheduler — Pro only' },
      { label: 'Unlimited SIPs', sub: 'Basic is limited to 10 SIPs' },
      { label: 'Ad-Free', sub: 'Ads remain enabled on Basic' },
      { label: '80 more monthly credits vs Pro', sub: 'Pro gives 100 monthly credits' },
    ],
    nextHint: 'Upgrade to Pro →',
  },
  trader: {
    tagline: 'For regular users',
    badge: 'Best value',
    credits: 100,
    creditDelta: '+80 vs Basic',
    core: [
      { label: '100 Monthly Credits', sub: 'Refills on each billing cycle' },
      { label: 'Realtime market data · up to 12× faster', sub: 'WebSocket push, up to 12× faster than the Free HTTP poll' },
      { label: 'Limit, AMO & bracket orders', sub: 'Server-executed order types' },
      { label: 'SIP (scheduled investing)', sub: 'Unlimited SIPs, executed by our cron' },
      { label: 'Cloud sync across devices' },
      { label: 'Advance AI Analysis', sub: 'Deeper analysis than Basic AI Reports' },
      { label: 'Ad-Free', sub: 'Use the app without advertisements' },
    ],
    upgradeTitle: 'Everything in Basic, plus',
    upgrade: [
      '80 additional monthly credits',
      'Realtime data · up to 12× faster',
      'Limit, AMO & bracket orders',
      'SIP + unlimited active plans',
      'Ad-Free experience',
    ],
    missingTitle: 'Compared with Elite',
    missing: [
      { label: '150 more monthly credits', sub: 'Elite totals 250 monthly credits' },
      { label: 'Higher monthly AI usage', sub: 'Elite suits heavier AI usage' },
    ],
    nextHint: 'Upgrade to Elite →',
  },
  pro: {
    tagline: 'For power users',
    badge: 'Premium',
    credits: 250,
    creditDelta: '+150 vs Pro',
    core: [
      { label: '250 Monthly Credits', sub: 'Refills on each billing cycle' },
      { label: 'Realtime market data · up to 12× faster', sub: 'WebSocket push, up to 12× faster than the Free HTTP poll' },
      { label: 'Limit, AMO & bracket orders' },
      { label: 'SIP (scheduled investing)', sub: 'Unlimited SIPs, executed by our cron' },
      { label: 'Cloud sync across devices' },
      { label: 'Advance AI Analysis' },
      { label: 'Ad-Free' },
    ],
    upgradeTitle: 'Everything in Pro, plus',
    upgrade: [
      '150 additional monthly credits',
      '250 monthly credits in total',
      '2.5× the monthly credits of Pro',
    ],
  },
};

type PlanCard = {
  id: PlanType;
  name: string;
  price: string;
  originalPrice?: string;
  period: string;
  icon: typeof Zap;
  tone: 'starter' | 'trader' | 'pro';
  features: PlanFeature[];
  detailKey: 'starter_plus' | 'trader' | 'pro';
  ctaLabel: string;
  offerBadge?: string | null;
  offerToken?: string;
};

const PLAN_META: Record<PlanCode, { name: string; icon: typeof Zap; tone: 'starter' | 'trader' | 'pro'; ctaLabel: string; featuresKey: 'starter_plus' | 'trader' | 'pro' }> = {
  basic: { name: 'Basic', icon: Zap,   tone: 'starter', ctaLabel: 'Get Started', featuresKey: 'starter_plus' },
  pro:   { name: 'Pro',   icon: Star,  tone: 'trader',  ctaLabel: 'Go Pro',      featuresKey: 'trader' },
  elite: { name: 'Elite', icon: Crown, tone: 'pro',     ctaLabel: 'Go Elite',    featuresKey: 'pro' },
};
const PLAN_ORDER: PlanCode[] = ['basic', 'pro', 'elite'];

const CURRENT_PLAN_ICON: Record<PlanType, { icon: typeof Zap; bg: string; color: string }> = {
  starter: { icon: Sparkles, bg: 'hsl(var(--primary) / 0.10)', color: 'hsl(var(--primary))' },
  starter_plus: { icon: Zap, bg: 'hsl(var(--warning) / 0.12)', color: 'hsl(var(--warning))' },
  trader: { icon: Star, bg: 'hsl(var(--primary) / 0.12)', color: 'hsl(var(--primary))' },
  pro: { icon: Crown, bg: 'hsl(var(--gain) / 0.12)', color: 'hsl(var(--gain))' },
};

const CREDIT_PACK_DEFS = [
  { credits: 25,  planCode: 'credits_25'  as const, productId: PLAY_PRODUCT_IDS.topups.credits_25,  best: false },
  { credits: 60,  planCode: 'credits_60'  as const, productId: PLAY_PRODUCT_IDS.topups.credits_60,  best: true  },
  { credits: 150, planCode: 'credits_150' as const, productId: PLAY_PRODUCT_IDS.topups.credits_150, best: false },
];

const segmentStyles = {
  monthly: 'hsl(var(--primary))',
  purchased: 'hsl(var(--accent-foreground))',
  bonus: 'hsl(var(--warning))',
};

const clampPercent = (value: number, max: number) => {
  if (max <= 0) return value > 0 ? 100 : 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
};

function getYearlyProductId(
  planId: keyof typeof PLAY_PRODUCT_IDS.yearly,
  isNative: boolean,
): string {
  return isNative
    ? PLAY_PRODUCT_IDS.androidYearly[planId]
    : PLAY_PRODUCT_IDS.yearly[planId];
}

function GlassSection({ children, className = '', ...rest }: { children: React.ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...rest}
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
  monthlyCreditsAdded,
  topupCreditsAdded,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  creditsAdded?: number;
  monthlyCreditsAdded?: number;
  topupCreditsAdded?: number;
}) {
  const monthly = Math.max(0, monthlyCreditsAdded ?? 0);
  const topup = Math.max(0, topupCreditsAdded ?? 0);
  const hasBreakdown = monthly + topup > 0;
  const totalFallback = Math.max(0, creditsAdded ?? 0);
  return (
    <GlassPopup
      open={open}
      onClose={onClose}
      centered
      maxWidth={340}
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

        {hasBreakdown ? (
          <div className="mx-auto mt-4 space-y-2">
            {monthly > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5" style={{ background: 'hsl(var(--primary) / 0.10)', borderColor: 'hsl(var(--primary) / 0.22)' }}>
                <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  <Zap className="h-4 w-4 text-primary" /> Monthly Credits
                </span>
                <span className="font-mono text-base font-black text-foreground">+{monthly}</span>
              </div>
            )}
            {topup > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5" style={{ background: 'hsl(var(--warning) / 0.10)', borderColor: 'hsl(var(--warning) / 0.22)' }}>
                <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  <Zap className="h-4 w-4 text-warning" /> Top-up Credits
                </span>
                <span className="font-mono text-base font-black text-foreground">+{topup}</span>
              </div>
            )}
          </div>
        ) : totalFallback > 0 ? (
          <div className="mx-auto mt-4 inline-flex items-center gap-2 rounded-2xl border px-4 py-2" style={{ background: 'hsl(var(--primary) / 0.10)', borderColor: 'hsl(var(--primary) / 0.22)' }}>
            <Zap className="h-4 w-4 text-primary" />
            <span className="font-mono text-lg font-black text-foreground">+{totalFallback}</span>
            <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Credits</span>
          </div>
        ) : null}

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
  const { credits, balance, loading, claimAdCredit, addLocalCredits, fetchCredits } = useCredits();
  const {
    plan,
    subscription,
    loading: subLoading,
    refetch,
  } = useSubscription();
  const planLimits = PLAN_LIMITS[plan];
  const [adLoading, setAdLoading] = useState(false);
  const [cashAdLoading, setCashAdLoading] = useState(false);
  const [cashConfirmOpen, setCashConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [billingLoading, setBillingLoading] = useState<string | null>(null);
  const [forceUpdate, setForceUpdate] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [purchaseCelebration, setPurchaseCelebration] = useState<{ title: string; subtitle: string; creditsAdded?: number; monthlyCreditsAdded?: number; topupCreditsAdded?: number } | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const { payload: pricingPayload, priceOf: priceOfPlan, creditPackOf } = usePricing();
  const { user_region } = useUserRegion();
  const { user } = useAuth();
  const isGlobalRegion = user_region === 'GLOBAL';
  // India: +₹25,000 cash. Global: +$2,500 cash (stored as INR via fixed peg
  // so the displayed USD amount is exact, never drifts with live FX).
  const cashRewardLabel = isGlobalRegion ? '$2,500' : '₹25,000';
  const CASH_REWARD_INR = isGlobalRegion ? 2500 * VIRTUAL_USD_INR_RATE : 25_000;

  // "native" here means the Google Play billing surface. iOS uses StoreKit and
  // must NOT be treated as Play (no Play SKUs, no Play price lookups).
  const isNative = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const isApple = isAppleStore();

  // Native Android: fetch localized prices from Google Play Billing so what we
  // show in the UI always matches what Google charges at checkout (which is
  // configured per-country in the Play Console). On web this returns an empty
  // map and we fall back to the database/`usePricing()` payload.
  const playProductsToPrice = useMemo(() => [
    ...CREDIT_PACK_DEFS.map((d) => ({ productId: d.productId, type: 'inapp' as const })),
    ...Object.values(PLAY_PRODUCT_IDS.subscriptions).map((id) => ({ productId: id, type: 'subs' as const })),
    ...Object.values(isNative ? PLAY_PRODUCT_IDS.androidYearly : PLAY_PRODUCT_IDS.yearly).map((id) => ({ productId: id, type: 'subs' as const })),
  ], [isNative]);
  const { prices: playPrices, status: playStatus } = usePlayBillingPrices(playProductsToPrice);

  // iOS: App Store Connect is the source of truth for what Apple charges, so
  // pull StoreKit `displayPrice` for every product we can sell.
  const [applePrices, setApplePrices] = useState<Map<string, AppleProductInfo>>(new Map());
  useEffect(() => {
    if (!isApple) return;
    const ids = [
      ...CREDIT_PACK_DEFS.map((d) => d.productId),
      ...Object.values(PLAY_PRODUCT_IDS.subscriptions),
      ...Object.values(PLAY_PRODUCT_IDS.yearly),
    ];
    let cancelled = false;
    fetchAppleProducts(ids)
      .then((map) => { if (!cancelled) setApplePrices(map); })
      .catch(() => { /* fall back to DB pricing */ });
    return () => { cancelled = true; };
  }, [isApple]);

  // On native, the store is the source of truth — never show DB/hardcoded
  // numbers. While the store is loading or failed, show a skeleton placeholder.
  const PRICE_SKELETON = '…';
  // Show Google Play's formatted price exactly as returned (never trim
  // trailing decimals). If Play returns "₹399.00" we keep it as "₹399.00".
  const cleanPlayPrice = (s?: string) => s;



  const CREDIT_PACKS = useMemo(() => {
    const symbol = pricingPayload?.country.currency_symbol || '₹';
    const currency = pricingPayload?.country.currency_code || 'INR';
    return CREDIT_PACK_DEFS.map((def) => {
      const play = playPrices.get(def.productId);
      const apple = applePrices.get(def.productId);
      const row = creditPackOf(def.planCode);
      let price: string;
      let priceReady: boolean;
      let amountMajor = 0; // major-unit amount (e.g. 49.00) for backend
      if (isNative) {
        if (play?.formattedPrice && play.priceAmountMicros) {
          price = cleanPlayPrice(play.formattedPrice)!;
          priceReady = true;
          amountMajor = Number(play.priceAmountMicros) / 1_000_000;
        } else {
          price = PRICE_SKELETON;
          priceReady = false;
        }
      } else if (isApple) {
        // iOS — App Store storefront price is what Apple actually charges.
        // If StoreKit metadata is unavailable, fall back to the DB row for the
        // label but never block the purchase: StoreKit shows the real price in
        // its own confirmation sheet.
        if (apple?.displayPrice) {
          price = apple.displayPrice;
          amountMajor = Number(apple.price) || 0;
        } else if (row) {
          price = formatLocalPrice(row.amount, symbol, currency);
          amountMajor = row.amount;
        } else {
          price = PRICE_SKELETON;
        }
        priceReady = true;
      } else {
        // Web (Razorpay) — use DB row; never a hardcoded literal.
        if (row) {
          price = formatLocalPrice(row.amount, symbol, currency);
          priceReady = true;
          amountMajor = row.amount;
        } else {
          price = PRICE_SKELETON;
          priceReady = false;
        }
      }
      return { ...def, price, priceReady, amountMajor };
    });
  }, [pricingPayload, creditPackOf, playPrices, applePrices, isNative, isApple]);


  const buildCards = useCallback((period: 'monthly' | 'yearly'): PlanCard[] => {
    return PLAN_ORDER.map((code) => {
      const meta = PLAN_META[code];
      const row = priceOfPlan(code, period);
      const monthlyRow = period === 'yearly' ? priceOfPlan(code, 'monthly') : null;
      const symbol = pricingPayload?.country.currency_symbol || '₹';
      const currency = pricingPayload?.country.currency_code || 'INR';
      const subKey = PLAN_CODE_TO_SUBSCRIPTION[code];
      const productId = period === 'yearly'
        ? getYearlyProductId(subKey, isNative)
        : PLAY_PRODUCT_IDS.subscriptions[subKey];
      const monthlyProductId = PLAY_PRODUCT_IDS.subscriptions[subKey];
      const play = playPrices.get(productId);
      const playMonthly = period === 'yearly' ? playPrices.get(monthlyProductId) : null;
      const apple = applePrices.get(productId);
      const appleMonthly = period === 'yearly' ? applePrices.get(monthlyProductId) : null;
      let priceLabel: string;
      if (isNative) {
        priceLabel = cleanPlayPrice(play?.formattedPrice) || PRICE_SKELETON;
      } else if (isApple) {
        priceLabel = apple?.displayPrice
          || (row ? formatLocalPrice(row.amount, symbol, currency) : PRICE_SKELETON);
      } else {
        priceLabel = row ? formatLocalPrice(row.amount, symbol, currency) : PRICE_SKELETON;
      }
      let original: string | undefined;
      if (period === 'yearly') {
        if (playMonthly?.priceAmountMicros) {
          const micros = Number(playMonthly.priceAmountMicros);
          const yearAmount = (micros * 12) / 1_000_000;
          const curr = playMonthly.priceCurrencyCode || currency;
          // Reuse Play's currency code with a best-effort symbol fallback.
          original = formatLocalPrice(yearAmount, symbol, curr);
        } else if (isApple && appleMonthly?.price) {
          original = formatLocalPrice(appleMonthly.price * 12, symbol, appleMonthly.currencyCode || currency);
        } else if (!isNative && !isApple && monthlyRow) {
          original = formatLocalPrice(monthlyRow.amount * 12, symbol, currency);
        }
      }

      const bestOffer: OfferSelection | null = isNative ? pickBestOffer(play) : null;
      return {
        id: subKey as PlanType,
        name: meta.name,
        price: priceLabel,
        originalPrice: original,
        period: period === 'yearly' ? '/year' : '/month',
        icon: meta.icon,
        tone: meta.tone,
        features: COMPACT_FEATURES[meta.featuresKey],
        detailKey: meta.featuresKey,
        ctaLabel: bestOffer?.hasFreeTrial ? 'Start Free Trial' : meta.ctaLabel,
        offerBadge: bestOffer?.badge ?? null,
        offerToken: bestOffer?.offer.offerToken,
      };
    });
  }, [pricingPayload, priceOfPlan, playPrices, applePrices, isNative, isApple]);

  const PLAN_CARDS = useMemo(() => buildCards('monthly'), [buildCards]);
  const YEARLY_PLAN_CARDS = useMemo(() => buildCards('yearly'), [buildCards]);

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
    // Do not auto-dismiss — user must tap "Done" to close the success popup.
  }, [purchaseCelebration]);

  const handleWatchAd = async () => {
    if (adLoading || loading) return;
    if (adCreditsUsedUp()) {
      toast.info(AD_CREDITS_USED_UP);
      return;
    }
    setAdLoading(true);
    try {
      try {
        const adResult = await showRewardedAd('Credits');
        if (!adResult.granted || !adResult.adShown) {
          toast.error(adResult.message === 'closed-early' ? 'Watch the full ad to earn the reward.' : 'Rewarded ad is not ready. Please try again in a moment.');
          return;
        }
      } catch {
        toast.error('Rewarded ad failed to show. Please try again.');
        return;
      }
      const reward = await claimAdCredit();
      if (reward.ok) toast.success('Earned 1 credit!');
      else toast.error(reward.message ?? 'Could not add reward credit. Please try again.');
    } catch {
      toast.error('Something went wrong. Try again.');
    } finally {
      setAdLoading(false);
    }
  };

  // Watch a rewarded ad to top up VIRTUAL paper-trading cash. Credits BOTH the
  // stock and crypto cash pools by the same INR amount, and bumps
  // initial_balance by the exact same delta so the top-up never inflates
  // realised/unrealised P&L on the dashboards.
  const handleWatchAdForCash = async () => {
    if (cashAdLoading || !Capacitor.isNativePlatform()) return;
    if (!user) {
      toast.error('Sign in to claim this reward.');
      return;
    }
    setCashAdLoading(true);
    try {
      try {
        const adResult = await showRewardedAd('CashBoost');
        if (!adResult.granted || !adResult.adShown) {
          toast.error(adResult.message === 'closed-early' ? 'Watch the full ad to earn the reward.' : 'Rewarded ad is not ready. Please try again in a moment.');
          return;
        }
      } catch {
        toast.error('Rewarded ad failed to show. Please try again.');
        return;
      }

      const delta = CASH_REWARD_INR;
      // portfolio_balance has a single shared cash pool keyed by market='stock'
      // (a DB trigger rejects market='crypto'). Crypto trading reads the same
      // row, so topping up 'stock' tops up both surfaces.
      // Server credits the fixed reward amount (daily-limited) atomically.
      const { data: claim, error: upErr } = await (supabase as any).rpc('pt_claim_cash_reward', { _amount: delta });
      if (upErr) throw upErr;
      if (claim?.error) {
        toast.error(claim.error === 'daily_limit_reached' ? 'Daily cash reward limit reached.' : 'Could not add reward cash.');
        return;
      }

      // Refresh in-memory stores so dashboards reflect the new cash immediately.
      await Promise.all([
        useTradingStore.getState().loadFromDB(),
        useCryptoStore.getState().loadFromDB(),
      ]).catch(() => {});

      haptics.success();
      toast.success(`${cashRewardLabel} added to your trading cash!`);
      setPurchaseCelebration({
        title: 'Cash Topped Up',
        subtitle: `${cashRewardLabel} added to your virtual trading balance.`,
      });
    } catch (e: any) {
      toast.error(e?.message || 'Could not credit cash. Try again.');
    } finally {
      setCashAdLoading(false);
    }
  };

  const handleUpgrade = async (planId: PlanType, offerToken?: string) => {
    if (planId === 'starter' || planId === plan || billingLoading) return;
    const productId = billingCycle === 'yearly'
      ? getYearlyProductId(planId as keyof typeof PLAY_PRODUCT_IDS.yearly, isNative)
      : PLAY_PRODUCT_IDS.subscriptions[planId as keyof typeof PLAY_PRODUCT_IDS.subscriptions];
    if (!productId) return;
    setBillingLoading(productId);
    try {
      // Web users → Razorpay (recurring subscription); native Android → Google Play Billing
      if (!Capacitor.isNativePlatform()) {
        const res = await subscribeWithRazorpay(productId);
        if (res.cancelled) return;
        await fetchCredits();
        await refetch();
        if (res.pending) {
          toast.info('Payment received. Your plan will activate shortly.');
          return;
        }
        if (!res.success) {
          toast.error(res.error || 'Payment failed');
          return;
        }
        toast.success('Subscription activated.');
        setPurchaseCelebration({
          title: 'Subscription Activated',
          subtitle: 'Your plan is active.',
        });
        return;
      }
      // iOS → Apple in-app subscription (Apple requires StoreKit for digital goods)
      if (isAppleStore()) {
        const appleResult = await purchaseAppleSubscription(productId);
        if (!appleResult) return;
        const { verified } = await processAppleTransaction(appleResult);
        await fetchCredits();
        await refetch();
        if (verified.status === 'transaction_owned_by_other_user') {
          toast.error(verified.error || 'This purchase is linked to a different account.');
        } else if (verified.success || verified.alreadyProcessed) {
          toast.success('Subscription activated.');
          setPurchaseCelebration({ title: 'Subscription Activated', subtitle: 'Your plan is active.' });
        } else if (verified.retryable) {
          toast.info('Payment received. Your plan will activate shortly.');
        } else {
          toast.error(verified.error || 'Could not verify your App Store purchase.');
        }
        return;
      }
      const result = await purchaseSubscription(productId, offerToken);
      if (result?.state === 2) {
        toast.info('Payment pending. Your plan starts once Google confirms it.');
      } else if (result) {
        const { verified } = await processPurchaseFailSafe(result, 'subs');
        await fetchCredits();
        await refetch();
        if (verified.pending || verified.pendingVerification) {
          toast.info('Payment received. Your plan will activate shortly.');
        } else if (verified.success) {
          toast.success(verified.duplicate ? 'Subscription already active.' : 'Subscription activated.');
          setPurchaseCelebration({ title: 'Subscription Activated', subtitle: 'Your plan is active.' });
        } else {
          toast.error(verified.error || 'Could not verify your Google Play purchase.');
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not verify Google Play billing.');
    } finally {
      setBillingLoading(null);
    }
  };

  // Google Play and the App Store have their own cancel screens; a plan bought
  // on the website can only be cancelled here.
  const websitePlanRenews = !Capacitor.isNativePlatform() && plan !== 'starter'
    && ['active', 'pending'].includes(subscription?.razorpay_subscription_status ?? '')
    && !subscription?.subscription_cancel_at_cycle_end;

  const handleCancelWebsitePlan = async () => {
    setCancelling(true);
    try {
      const res = await cancelRazorpaySubscription();
      if (res.success) toast.success('Renewal cancelled. Your plan stays active until the period ends.');
      else toast.error(res.error || 'Could not cancel the subscription.');
      await refetch();
    } catch {
      toast.error('Could not cancel the subscription. Check your connection and try again.');
    } finally {
      setCancelling(false);
      setCancelOpen(false);
    }
  };

  const handleTopUp = async (pack: (typeof CREDIT_PACKS)[number]) => {
    if (billingLoading) return;
    if (!pack.priceReady) {
      toast.info('Loading price… please try again in a moment.');
      return;
    }
    setBillingLoading(pack.productId);
    try {
      // Web users → Razorpay; native Android → Google Play Billing
      if (!Capacitor.isNativePlatform()) {
        const res = await payWithRazorpay(pack.productId);
        if (res.cancelled) return;
        if (res.pending) {
          toast.info('Payment received. Credits will appear shortly.');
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
        setPurchaseCelebration({ title: 'Credits Added', subtitle: `${pack.price} purchase complete`, creditsAdded: added, topupCreditsAdded: added });
        setForceUpdate((p) => !p);
        return;
      }
      // iOS → Apple consumable purchase
      if (isAppleStore()) {
        const appleResult = await purchaseAppleProduct(pack.productId, 1);
        if (!appleResult) return;
        const { verified } = await processAppleTransaction(appleResult);
        const appleCredited = Number(verified.creditsAdded ?? verified.credits_added ?? 0);
        if (appleCredited > 0) addLocalCredits(appleCredited);
        await fetchCredits();
        await refetch();
        setForceUpdate((p) => !p);
        if (verified.status === 'transaction_owned_by_other_user') {
          toast.error(verified.error || 'This purchase is linked to a different account.');
        } else if (verified.success || verified.alreadyProcessed) {
          const shown = appleCredited > 0 ? appleCredited : pack.credits;
          toast.success(`${pack.price} purchase successful! +${shown} credits added`);
          setPurchaseCelebration({ title: 'Credits Added', subtitle: `${pack.price} purchase complete`, creditsAdded: shown, topupCreditsAdded: shown });
        } else if (verified.retryable) {
          toast.info('Payment received. Credits will appear shortly.');
        } else {
          toast.error(verified.error || 'Could not verify your App Store purchase.');
        }
        return;
      }
      const result = await purchaseInApp(pack.productId);
      if (!result) return;
      // Cash and other delayed payments: Google has not taken the money yet.
      if (result.state === 2) {
        toast.info('Payment pending. Your credits arrive once Google confirms it.');
        return;
      }

      const { verified } = await processPurchaseFailSafe(result, 'inapp');
      const creditedAmount = Number(verified.creditsAdded ?? verified.credits_added ?? 0);
      const displayedCreditAmount = creditedAmount > 0 ? creditedAmount : pack.credits;
      const hasSuccessfulCredit = verified.success && (creditedAmount > 0 || verified.fallbackCredited || verified.alreadyProcessed || verified.duplicate);

      if (hasSuccessfulCredit && creditedAmount > 0) {
        addLocalCredits(displayedCreditAmount);
      }

      if (hasSuccessfulCredit) {
        const purchasedAmount = displayedCreditAmount;
        // Always echo Google Play's formatted, localized price — never a
        // hand-rolled "₹{n}" string. pack.price came from play.formattedPrice.
        const displayPrice = pack.price;
        toast.success(`${displayPrice} purchase successful! +${purchasedAmount} credits added`);
        setPurchaseCelebration({ title: 'Credits Added', subtitle: `${displayPrice} purchase complete`, creditsAdded: purchasedAmount, topupCreditsAdded: purchasedAmount });
      } else if (verified.pending || verified.pendingVerification) {
        toast.info('Payment received. Credits will appear shortly.');
      } else {
        toast.error(verified.error || 'Purchase failed. Please contact support.');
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

  const monthlyMax = Math.max(planLimits.monthlyCredits, 0);
  const totalCredits = Math.max(0, balance?.total ?? credits ?? 0);
  const monthlyCreditsRemaining = balance?.monthly ?? 0;
  const purchasedCredits = balance?.purchased ?? 0;
  const bonusCreditsRemaining = balance?.bonus ?? 0;
  const isLowCredits = totalCredits <= 2;
  const currentPlanLabel = planLimits.label === 'Free' ? 'Free Plan' : `${planLimits.label} Plan`;
  const isPaidPlan = plan !== 'starter';

  // Unified plan feature list — every feature shown for every plan,
  // with ✓ if included and ✗ if not, sourced from PLAN_LIMITS so it always
  // matches the actual subscription capabilities.
  const planFeatureList = useMemo(() => {
    const l = planLimits;
    return [
      {
        label: l.monthlyCredits > 0 ? `${l.monthlyCredits} Monthly Credits` : 'No Monthly Credits',
        ok: l.monthlyCredits > 0,
      },
      {
        label: l.noAds ? 'Ad-Free Experience' : 'No Ad-Free Experience',
        ok: l.noAds,
      },
      {
        label: l.maxSips === Infinity ? 'Unlimited SIPs' : `${l.maxSips} SIPs Max`,
        ok: true,
      },
      {
        label: l.fullHistory ? 'Full Trade History' : '7-Day Trade History',
        ok: true,
      },
      {
        label: l.detailedReports ? 'Advance AI Analysis' : 'No Advance AI Analysis',
        ok: l.detailedReports,
      },
      {
        label: l.priorityProcessing ? 'Priority Processing' : 'No Priority Processing',
        ok: l.priorityProcessing,
      },
    ];
  }, [planLimits]);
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

  // Bonus credits (rewarded ads, promotions) show only while there are some, so the
  // parts always add up to the total above. The server spends them in this order.
  const segments = [
    { key: 'monthly' as const, label: 'Monthly', value: monthlyCreditsRemaining, max: monthlyMax, text: monthlyMax > 0 ? `${monthlyCreditsRemaining}/${monthlyMax}` : `${monthlyCreditsRemaining}` },
    ...(bonusCreditsRemaining > 0 ? [{ key: 'bonus' as const, label: 'Bonus', value: bonusCreditsRemaining, max: bonusCreditsRemaining, text: `${bonusCreditsRemaining}` }] : []),
    { key: 'purchased' as const, label: 'Purchased', value: purchasedCredits, max: Math.max(purchasedCredits, 1), text: `${purchasedCredits}` },
  ];

  return (
    <DesktopLayout>
      <PurchaseCelebrationPopup
        open={Boolean(purchaseCelebration)}
        onClose={() => setPurchaseCelebration(null)}
        title={purchaseCelebration?.title ?? ''}
        subtitle={purchaseCelebration?.subtitle ?? ''}
        creditsAdded={purchaseCelebration?.creditsAdded}
        monthlyCreditsAdded={purchaseCelebration?.monthlyCreditsAdded}
        topupCreditsAdded={purchaseCelebration?.topupCreditsAdded}
      />
      <ConfirmDialog
        open={cashConfirmOpen}
        onClose={() => setCashConfirmOpen(false)}
        onConfirm={async () => { setCashConfirmOpen(false); await handleWatchAdForCash(); }}
        title="Top up trading cash?"
        description={<>Watch a short rewarded ad to add <span className="font-semibold text-foreground">{cashRewardLabel}</span> of virtual paper-trading cash. This does <span className="font-semibold text-foreground">not</span> count as profit.</>}
        highlight={`+ ${cashRewardLabel}`}
        confirmLabel="Watch Ad"
        cancelLabel="Not now"
        tone="success"
        loading={cashAdLoading}
        icon={<Wallet className="h-7 w-7" strokeWidth={2.25} />}
      />

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={handleCancelWebsitePlan}
        title="Cancel renewal?"
        description="You will not be charged again. Your plan and its credits stay available until the current period ends."
        confirmLabel="Cancel renewal"
        cancelLabel="Keep plan"
        tone="danger"
        loading={cancelling}
      />

      <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
        <div className="sticky top-0 z-40 md:hidden">
          <TopBar />
        </div>

        <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))]" style={{ scrollbarWidth: 'none' }}>
          <div className="mb-4 flex min-w-0 items-center gap-3">
            <Link aria-label="Back to profile"
              to="/profile"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border text-muted-foreground transition-all active:scale-95"
              style={{ background: 'hsl(var(--card) / 0.55)', borderColor: 'hsl(var(--border) / 0.55)' }}
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-foreground">Credits</h1>
              <p className="text-[11px] text-muted-foreground">Buy credits or subscribe to unlock more AI analysis</p>
            </div>
          </div>

            <div key={String(forceUpdate)} className="credits-page space-y-5 overflow-x-hidden">
            <div className="relative">
              {/* Total credits header — inlined after the daily-rewards sunset.
                  Monthly grant + top-up packs + extras (ad rewards) make up the
                  balance; no daily segment. */}
              <div
                className="relative overflow-hidden rounded-[28px] border p-5"
                style={{
                  background: 'linear-gradient(145deg, hsl(var(--primary) / 0.18), hsl(var(--gain) / 0.13), hsl(190 90% 72% / 0.18), hsl(var(--card) / 0.78))',
                  borderColor: 'hsl(var(--primary) / 0.24)',
                }}
              >
                <div className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full blur-3xl" style={{ background: 'hsl(190 90% 70% / 0.36)' }} />
                <div className="relative z-10 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-primary" style={{ background: 'hsl(var(--card) / 0.58)', borderColor: 'hsl(var(--primary) / 0.22)' }}>
                      <Sparkles className="h-3 w-3" />
                      {currentPlanLabel}
                    </div>
                    <div className="flex items-end gap-2">
                      <span className="text-6xl font-black leading-none tracking-normal text-foreground">
                        {(credits === null || subLoading) ? '—' : <AnimatedNumber value={totalCredits} duration={650} format={(v) => String(Math.round(v))} />}
                      </span>
                      <Zap className="mb-2 h-8 w-8 text-primary" />
                    </div>
                    <p className="mt-2 text-sm font-black text-muted-foreground">Total Credits</p>
                  </div>
                  <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[22px]" style={{ background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(190 84% 62%))' }}>
                    <Coins className="h-8 w-8 text-primary-foreground" />
                  </span>
                </div>
                <div className="relative z-10">
                <div className="mt-4 mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Credit Usage</span>
                  <span className="truncate text-[10px] text-muted-foreground/80">{segments.map((s) => s.label).join(' → ')}</span>
                </div>
              <div className={`grid gap-2 text-[10px] ${segments.length > 2 ? 'grid-cols-3' : 'grid-cols-2'}`}>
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
                </div>
              </div>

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
                  Low balance — buy a pack or subscribe for more credits.
                </div>
              )}
              {(isNative || isAppleStore()) && (
                <button
                  onClick={async () => {
                    if (restoring) return;
                    setRestoring(true);
                    try {
                      const res = isAppleStore() ? await restoreApplePurchases() : await restorePurchases();
                      await Promise.all([fetchCredits(), refetch()]);
                      if (res.conflicts > 0) {
                        toast.error('A purchase is linked to a different account. Sign in with that account to restore it.');
                      } else if (res.restored > 0) {
                        toast.success(`Restored ${res.restored} purchase${res.restored === 1 ? '' : 's'}.`);
                      } else if (res.alreadyActive > 0) {
                        toast.success('Your purchases are already active on this account.');
                      } else if (res.errors.length > 0) {
                        toast.error('Could not restore purchases. Please try again.');
                      } else {
                        toast('No purchases found to restore.');
                      }
                    } finally {
                      setRestoring(false);
                    }
                  }}
                  disabled={restoring}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-[12px] font-semibold text-foreground transition-all active:scale-[0.98] disabled:opacity-70"
                  style={{ background: 'hsl(var(--card) / 0.55)', borderColor: 'hsl(var(--border) / 0.55)' }}
                >
                  {restoring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  {restoring ? 'Restoring purchases…' : 'Restore Purchases'}
                </button>
              )}
            </div>


            {/* Current-tier banner — explicit "what you have right now"
                so the upgrade pitch below reads as a comparison, not a
                blind feature dump. Guest + free users get the device-
                only label; paid plans get cloud. */}
            <div
              className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-3"
              style={{
                background: isPaidPlan
                  ? 'linear-gradient(135deg, hsl(var(--primary) / 0.12), hsl(var(--gain) / 0.08))'
                  : 'hsl(var(--card) / 0.55)',
                borderColor: isPaidPlan ? 'hsl(var(--primary) / 0.28)' : 'hsl(var(--border) / 0.55)',
              }}
            >
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Your plan</p>
                <p className="mt-0.5 text-sm font-black text-foreground">
                  {isPaidPlan ? `${planLimits.label} · cloud-synced` : 'Free · on-device'}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {isPaidPlan
                    ? 'Trades sync across devices · realtime market data · monthly credits'
                    : 'Trades saved on this device · 5 s market data refresh · AI needs credits'}
                </p>
              </div>
              {!isPaidPlan && (
                <Sparkles className="h-5 w-5 shrink-0 text-primary/60" />
              )}
            </div>

            {/* Section 1 — Credit Packs (one-time purchases, shown first) */}
            <section aria-labelledby="credit-packs-title">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h2 id="credit-packs-title" className="flex items-center gap-2 text-base font-black text-foreground">
                    <ShoppingCart className="h-4 w-4 text-primary" /> Credit Packs
                  </h2>
                  <p className="text-[11px] text-muted-foreground">One-time purchase · never expires</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {CREDIT_PACKS.map((pack) => {
                  const perCredit = pack.priceReady && pack.amountMajor > 0
                    ? (pack.amountMajor / pack.credits).toFixed(2)
                    : null;
                  const symbol = pricingPayload?.country.currency_symbol || '₹';
                  const busy = billingLoading === pack.productId;
                  return (
                    <button
                      key={pack.credits}
                      onClick={() => handleTopUp(pack)}
                      disabled={busy}
                      className={`relative flex min-h-[9.5rem] min-w-0 flex-col items-center justify-between rounded-3xl border px-2 pb-2.5 pt-5 text-center backdrop-blur-xl transition-all active:scale-95 disabled:opacity-80 ${pack.best ? 'ring-1 ring-primary/40' : ''}`}
                      style={{
                        background: pack.best
                          ? 'linear-gradient(165deg, hsl(var(--primary) / 0.18), hsl(var(--gain) / 0.08) 70%, hsl(var(--card) / 0.6))'
                          : 'linear-gradient(165deg, hsl(var(--card) / 0.78), hsl(var(--background) / 0.45))',
                        borderColor: pack.best ? 'hsl(var(--primary) / 0.45)' : 'hsl(var(--border) / 0.55)',
                        boxShadow: pack.best ? '0 8px 28px hsl(var(--primary) / 0.18)' : 'none',
                      }}
                    >
                      {pack.best && (
                        <span className="absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary-foreground">
                          Popular
                        </span>
                      )}
                      <span className="flex flex-col items-center">
                        <span className="font-mono text-2xl font-black leading-none text-foreground">{pack.credits}</span>
                        <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">credits</span>
                      </span>
                      <span className="mt-2 block text-sm font-extrabold text-foreground">{pack.price}</span>
                      {perCredit && (
                        <span className="text-[10px] text-muted-foreground">{symbol}{perCredit}/credit</span>
                      )}
                      <span
                        className={`mt-2 flex h-8 w-full items-center justify-center rounded-2xl text-[11px] font-bold ${pack.best ? 'bg-primary text-primary-foreground' : 'border text-foreground'}`}
                        style={pack.best ? undefined : { borderColor: 'hsl(var(--border) / 0.7)', background: 'hsl(var(--background) / 0.4)' }}
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buy'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Section 2 — Subscription */}
            <div className="rounded-[28px] border p-4" style={{ background: 'linear-gradient(160deg, hsl(var(--primary) / 0.06), hsl(var(--card) / 0.35))', borderColor: 'hsl(var(--primary) / 0.18)' }}>
            <section>

              {/* Intro */}
              <div className="mb-6 flex flex-col items-center gap-4 text-center">
                <div className="space-y-1.5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground"
                    style={{ background: 'hsl(var(--background) / 0.5)', borderColor: 'hsl(var(--border) / 0.6)' }}
                  >
                    <Zap className="h-2.5 w-2.5 text-primary" /> Pricing
                  </span>
                  <h2 className="text-[22px] font-black leading-tight tracking-tight text-foreground">
                    Choose the plan that matches<br />your investing journey
                  </h2>
                </div>

                {/* Segmented toggle */}
                <div
                  className="relative flex h-11 w-[280px] items-center rounded-full border p-1"
                  style={{
                    background: 'hsl(var(--background) / 0.6)',
                    borderColor: 'hsl(var(--border) / 0.55)',
                    boxShadow: 'inset 0 1px 2px hsl(var(--background) / 0.7), 0 1px 0 hsl(var(--foreground) / 0.04)',
                  }}
                >
                  <span
                    aria-hidden
                    className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-material"
                    style={{
                      transform: billingCycle === 'monthly' ? 'translateX(0)' : 'translateX(100%)',
                      background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(190 90% 55%))',
                      boxShadow: '0 6px 18px -4px hsl(var(--primary) / 0.55)',
                    }}
                  />
                  <button
                    onClick={() => setBillingCycle('monthly')}
                    className={cn(
                      'relative z-10 flex-1 h-full rounded-full text-xs font-bold tracking-wide transition-colors',
                      billingCycle === 'monthly' ? 'text-primary-foreground' : 'text-muted-foreground'
                    )}
                  >
                    Monthly
                  </button>
                  <button
                    onClick={() => setBillingCycle('yearly')}
                    className={cn(
                      'relative z-10 flex-1 h-full inline-flex items-center justify-center gap-1.5 rounded-full text-xs font-bold tracking-wide transition-colors',
                      billingCycle === 'yearly' ? 'text-primary-foreground' : 'text-muted-foreground'
                    )}
                  >
                    Yearly
                    <span
                      className="rounded-full px-1.5 py-px text-[10px] font-black uppercase tracking-wider"
                      style={{
                        background: billingCycle === 'yearly' ? 'hsl(var(--primary-foreground) / 0.22)' : 'hsl(var(--gain) / 0.18)',
                        color: billingCycle === 'yearly' ? 'hsl(var(--primary-foreground))' : 'hsl(var(--gain))',
                      }}
                    >
                      −16%
                    </span>
                  </button>
                </div>
              </div>

              {/* Cards — stacked on phones so the plan progression reads top-to-bottom,
                  3-up from tablet onwards. */}
              <div className="grid grid-cols-1 gap-4 pb-20 sm:grid-cols-3 sm:gap-5 sm:pb-0">
                {(billingCycle === 'monthly' ? PLAN_CARDS : YEARLY_PLAN_CARDS).map((p) => {
                  const isCurrent = p.id === plan;
                  const isPopular = p.id === 'trader';
                  const isElite = p.id === 'pro';
                  const d = PLAN_DETAILS[p.detailKey];
                  const Icon = p.icon;
                  const productId = billingCycle === 'yearly'
                    ? getYearlyProductId(p.id as keyof typeof PLAY_PRODUCT_IDS.yearly, isNative)
                    : PLAY_PRODUCT_IDS.subscriptions[p.id as keyof typeof PLAY_PRODUCT_IDS.subscriptions];
                  const loadingThis = billingLoading === productId;
                  const tierBadge = isPopular ? 'Best Value' : isElite ? 'Premium' : null;

                  return (
                    <article
                      key={p.id}
                      id={`plan-card-${p.id}`}
                      className={cn(
                        'relative flex min-w-0 scroll-mt-24 flex-col rounded-2xl border p-4 backdrop-blur-xl transition-all duration-300 ease-material sm:p-5',
                        // Mobile: surface the Best Value (₹299) plan first.
                        isPopular && 'order-first sm:order-none'
                      )}
                      style={{
                        background: 'hsl(var(--card) / 0.72)',
                        borderColor: isCurrent || isPopular ? 'hsl(var(--primary) / 0.45)' : 'hsl(var(--border) / 0.55)',
                        boxShadow: isPopular
                          ? '0 8px 28px -14px hsl(var(--primary) / 0.55)'
                          : '0 4px 18px -12px hsl(var(--foreground) / 0.30)',
                      }}
                    >
                      {/* Header row: icon + name + badge */}
                      <div className="flex items-start gap-3">
                        <div
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                          style={{ background: 'hsl(var(--muted) / 0.45)' }}
                        >
                          <Icon className="h-5 w-5 text-foreground/80" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[16px] font-bold leading-none tracking-tight text-foreground">{p.name}</h3>
                            {tierBadge && (
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.1em]',
                                  isPopular ? 'text-primary' : 'text-muted-foreground'
                                )}
                                style={{
                                  background: isPopular
                                    ? 'hsl(var(--primary) / 0.14)'
                                    : 'hsl(var(--muted) / 0.5)',
                                  border: isPopular ? '1px solid hsl(var(--primary) / 0.35)' : undefined,
                                }}
                              >
                                {tierBadge}
                              </span>
                            )}
                            {p.offerBadge && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.1em] text-muted-foreground"
                                style={{ background: 'hsl(var(--muted) / 0.5)' }}
                              >
                                {p.offerBadge}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                            {d.tagline}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-[20px] font-black leading-none tracking-tight text-foreground">{p.price}</div>
                          <div className="mt-1 text-[10.5px] font-medium leading-none text-muted-foreground">{p.period}</div>
                        </div>
                      </div>

                      {/* Credits box — identical style across plans */}
                      <div
                        className="mt-4 flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                        style={{
                          background: 'hsl(var(--muted) / 0.35)',
                          border: '1px solid hsl(var(--border) / 0.5)',
                        }}
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="text-[22px] font-black leading-none tracking-tight text-foreground">{d.credits}</span>
                          <span className="text-[11px] font-semibold text-foreground/70">Monthly Credits</span>
                        </div>
                        {d.creditDelta && (
                          <span className="text-[10.5px] font-bold text-muted-foreground">{d.creditDelta}</span>
                        )}
                      </div>

                      {/* Concise feature list */}
                      <ul className="mt-3.5 flex flex-col gap-1.5">
                        {d.core.map((f) => (
                          <li key={f.label} className="flex items-center gap-2">
                            <Check className="h-3 w-3 shrink-0 text-foreground/55" strokeWidth={3.5} />
                            <span className="min-w-0 text-[12.5px] font-medium leading-[1.3] text-foreground/85">{f.label}</span>
                          </li>
                        ))}
                      </ul>

                      {/* Upgrade highlights (Pro / Elite) */}
                      {d.upgrade && d.upgrade.length > 0 && (
                        <div
                          className="mt-3.5 rounded-xl px-3 py-2.5"
                          style={{ background: 'hsl(var(--muted) / 0.28)', border: '1px solid hsl(var(--border) / 0.45)' }}
                        >
                          <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground">
                            {d.upgradeTitle}
                          </p>
                          <ul className="mt-2 flex flex-col gap-1.5">
                            {d.upgrade.map((u) => (
                              <li key={u} className="flex items-center gap-2">
                                {isElite ? (
                                  <Crown className="h-3 w-3 shrink-0 text-foreground/60" />
                                ) : (
                                  <Star className="h-3 w-3 shrink-0 text-foreground/60" />
                                )}
                                <span className="min-w-0 text-[12px] font-medium leading-[1.3] text-foreground/85">{u}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Missing / compared-with card */}
                      {d.missing && d.missing.length > 0 && (
                        <div
                          className="mt-3 rounded-xl px-3 py-2.5"
                          style={{ background: 'hsl(var(--muted) / 0.18)', border: '1px dashed hsl(var(--border) / 0.55)' }}
                        >
                          <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground">
                            {d.missingTitle}
                          </p>
                          <ul className="mt-2 flex flex-col gap-2">
                            {d.missing.map((m) => (
                              <li key={m.label} className="flex items-start gap-2">
                                <X className="mt-[2px] h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={3} />
                                <span className="min-w-0">
                                  <span className="block text-[12px] font-semibold leading-[1.3] text-foreground/80">{m.label}</span>
                                  <span className="block text-[10.5px] font-medium leading-[1.3] text-muted-foreground">{m.sub}</span>
                                </span>
                              </li>
                            ))}
                          </ul>
                          {d.nextHint && (
                            <button
                              type="button"
                              onClick={() => {
                                const targetId = p.id === 'trader' ? 'pro' : 'trader';
                                document
                                  .getElementById(`plan-card-${targetId}`)
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }}
                              className="mt-1.5 min-h-8 text-[11px] font-bold text-primary underline-offset-2 transition-opacity hover:underline active:opacity-70"
                            >
                              {d.nextHint}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex-1" />

                      {/* CTA — glassmorphic */}
                      <button
                        onClick={() => handleUpgrade(p.id, p.offerToken)}
                        disabled={isCurrent || loadingThis}
                        className={cn(
                          'group/cta mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border px-2 text-[13px] font-bold tracking-tight backdrop-blur-xl transition-all duration-200 ease-material hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60',
                          isCurrent ? 'text-muted-foreground' : 'text-foreground'
                        )}
                        style={
                          isCurrent
                            ? {
                                background: 'hsl(var(--muted) / 0.20)',
                                borderColor: 'hsl(var(--border) / 0.45)',
                                boxShadow: 'inset 0 1px 0 hsl(var(--background) / 0.45)',
                              }
                            : {
                                background:
                                  'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(var(--primary) / 0.10))',
                                borderColor: 'hsl(var(--primary) / 0.35)',
                                boxShadow:
                                  '0 6px 20px hsl(var(--primary) / 0.18), inset 0 1px 0 hsl(var(--background) / 0.40)',
                              }
                        }
                      >

                        {loadingThis ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isCurrent ? (
                          'Active'
                        ) : (
                          `Choose ${p.name}`
                        )}
                      </button>
                    </article>
                  );
                })}
              </div>

            </section>

              {/* Current plan status */}
              <div className="group mb-6">
                <section
                  className="relative overflow-hidden rounded-[22px] border backdrop-blur-xl transition-all duration-300"
                  style={{
                    background: 'linear-gradient(145deg, hsl(var(--card) / 0.82), hsl(var(--background) / 0.55))',
                    borderColor: 'hsl(var(--border) / 0.40)',
                    boxShadow: '0 4px 24px hsl(var(--foreground) / 0.04), inset 0 1px 0 hsl(var(--background) / 0.35)',
                  }}
                >
                  {/* Hover glow */}
                  <div
                    className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
                    style={{ boxShadow: 'inset 0 0 60px hsl(var(--primary) / 0.05), 0 0 40px hsl(var(--primary) / 0.06)' }}
                  />

                  {/* Header */}
                  <div className="relative px-5 pt-5 pb-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {(() => {
                          const meta = CURRENT_PLAN_ICON[plan] || CURRENT_PLAN_ICON.starter;
                          const PlanIcon = meta.icon;
                          return (
                            <div
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                              style={{ background: meta.bg }}
                            >
                              <PlanIcon className="h-[18px] w-[18px]" style={{ color: meta.color }} />
                            </div>
                          );
                        })()}
                        <div className="min-w-0">
                          <h3 className="text-[20px] font-bold leading-tight tracking-tight text-foreground">
                            {planLimits.label} Plan
                          </h3>
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
                        style={{
                          background: 'hsl(var(--primary) / 0.12)',
                          color: 'hsl(var(--primary))',
                        }}
                      >
                        Current Plan
                      </span>
                    </div>
                  </div>

                  {/* Plan Features — unified list with ✓ / ✗ for every plan */}
                  <div className="mx-5 h-px" style={{ background: 'hsl(var(--border) / 0.25)' }} />
                  <div className="relative px-5 py-4">
                    <p className="mb-1 text-[12px] font-bold uppercase tracking-[0.08em] text-muted-foreground/60">
                      Plan Features
                    </p>
                    <div className="flex flex-col">
                      {planFeatureList.map((feature) => (
                        <div
                          key={feature.label}
                          className="flex h-11 items-center gap-3 border-b last:border-b-0"
                          style={{ borderColor: 'hsl(var(--border) / 0.15)' }}
                        >
                          {feature.ok ? (
                            <Check className="h-4 w-4 shrink-0 text-gain" strokeWidth={2.5} />
                          ) : (
                            <X className="h-4 w-4 shrink-0 text-loss/70" strokeWidth={2.5} />
                          )}
                          <span
                            className={`text-[14px] font-medium ${
                              feature.ok ? 'text-foreground/90' : 'text-foreground/55'
                            }`}
                          >
                            {feature.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </div>


            </div>



            {Capacitor.isNativePlatform() && (
              <GlassSection data-tour="watch-ads" className="p-0">
                <button
                  onClick={handleWatchAd}
                  disabled={adLoading || loading}
                  className="flex w-full items-center gap-3 rounded-3xl p-4 text-left transition-all duration-200 ease-material active:scale-[0.98] disabled:opacity-50"
                >
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl"
                    style={{
                      background: 'linear-gradient(135deg, hsl(var(--gain) / 0.18), hsl(var(--primary) / 0.10))',
                      boxShadow: '0 0 18px hsl(var(--gain) / 0.18)',
                    }}
                  >
                    {adLoading ? <Loader2 className="h-5 w-5 animate-spin text-gain" /> : <Play className="h-5 w-5 text-gain" fill="currentColor" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-foreground">Watch Ads & Earn Credits</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">+1 credit per ad · No daily limit</span>
                  </span>
                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full border"
                    style={{ background: 'hsl(var(--background) / 0.55)', borderColor: 'hsl(var(--border) / 0.6)' }}
                  >
                    <ArrowLeft className="h-3.5 w-3.5 rotate-180 text-foreground" />
                  </span>
                </button>
              </GlassSection>
            )}

            {Capacitor.isNativePlatform() && (
              <GlassSection className="p-0">
                <button
                  onClick={() => setCashConfirmOpen(true)}
                  disabled={cashAdLoading}
                  className="flex w-full items-center gap-3 rounded-3xl p-4 text-left transition-all duration-200 ease-material active:scale-[0.98] disabled:opacity-50"
                >
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl"
                    style={{
                      background: 'linear-gradient(135deg, hsl(var(--primary) / 0.20), hsl(var(--gain) / 0.14))',
                      boxShadow: '0 0 18px hsl(var(--primary) / 0.18)',
                    }}
                  >
                    {cashAdLoading ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Wallet className="h-5 w-5 text-primary" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-foreground">Watch Ad for {cashRewardLabel} Cash</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      Adds virtual trading cash · doesn't count as profit
                    </span>
                  </span>
                  <span
                    className="grid h-8 shrink-0 items-center rounded-full border px-2.5 text-[10px] font-black text-primary"
                    style={{ background: 'hsl(var(--primary) / 0.10)', borderColor: 'hsl(var(--primary) / 0.30)' }}
                  >
                    +{cashRewardLabel}
                  </span>
                </button>
              </GlassSection>
            )}



            <div className="pt-2">
              {(isApple || isNative) && (
                <button
                  onClick={() => { if (isApple) void openAppleManageSubscriptions(); else window.open(GOOGLE_SUBSCRIPTIONS_URL, '_system'); }}
                  className="mb-3 flex min-h-11 w-full items-center justify-center rounded-2xl border px-3 text-[12px] font-semibold text-foreground active:scale-[0.98]"
                  style={{ background: 'hsl(var(--card) / 0.55)', borderColor: 'hsl(var(--border) / 0.55)' }}
                >
                  Manage or cancel subscription
                </button>
              )}
              {websitePlanRenews && (
                <button
                  onClick={() => setCancelOpen(true)}
                  className="mb-3 flex min-h-11 w-full items-center justify-center rounded-2xl border px-3 text-[12px] font-semibold text-foreground active:scale-[0.98]"
                  style={{ background: 'hsl(var(--card) / 0.55)', borderColor: 'hsl(var(--border) / 0.55)' }}
                >
                  Cancel subscription renewal
                </button>
              )}
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                Subscriptions (Monthly or Yearly) renew automatically at the price shown for each plan unless
                cancelled at least 24 hours before the end of the current period. Payment is charged to your
                {isAppleStore() ? ' Apple ID' : ' account'} at confirmation. Manage or cancel anytime in your
                {isAppleStore() ? ' App Store account settings' : ' store account settings'}.{' '}
                <Link to="/terms" className="underline text-foreground">Terms of Use (EULA)</Link>
                {' · '}
                <Link to="/privacy" className="underline text-foreground">Privacy Policy</Link>
              </p>
            </div>
          </div>
        </main>
      </div>
    </DesktopLayout>
  );
}
