import { useState } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, Check, X, Star, Zap, Crown, Sparkles, ChevronRight, Shield, Infinity as InfinityIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useSubscription, PLAN_LIMITS, type PlanType } from '@/hooks/useSubscription';

const plans = [
  {
    id: 'starter' as PlanType,
    name: 'Free',
    price: '₹0',
    period: '',
    tagline: 'Get started with basic features',
    icon: Zap,
    features: [
      { text: '5 daily credits (claim)', included: true },
      { text: '5 active SIPs max', included: true },
      { text: 'Last 7 days trade history', included: true },
      { text: 'Basic AI insights', included: true },
      { text: 'Ads enabled', included: true },
      { text: 'Monthly credits', included: false },
      { text: 'Full trade history', included: false },
    ],
    buttonLabel: 'Current',
  },
  {
    id: 'starter_plus' as PlanType,
    name: 'Starter',
    price: '₹99',
    period: '/mo',
    tagline: 'Unlock full history & more credits',
    icon: Zap,
    features: [
      { text: '20 monthly + 5 daily credits', included: true, highlight: true },
      { text: 'Unlimited SIPs', included: true, highlight: true },
      { text: 'Full trade history', included: true, highlight: true },
      { text: 'AI insights', included: true },
      { text: '3 backtests per day', included: true },
      { text: 'Ads enabled', included: true },
      { text: 'Ad-free experience', included: false },
    ],
    buttonLabel: 'Upgrade',
  },
  {
    id: 'trader' as PlanType,
    name: 'Trader',
    price: '₹299',
    period: '/mo',
    tagline: 'For serious traders who want an edge',
    icon: Star,
    popular: true,
    features: [
      { text: '100 monthly + 5 daily credits', included: true, highlight: true },
      { text: 'Unlimited SIPs', included: true },
      { text: 'Full trade history', included: true },
      { text: 'Detailed reports & win rate', included: true, highlight: true },
      { text: 'Full US market access', included: true, highlight: true },
      { text: '10 backtests per day', included: true },
      { text: 'Ads enabled', included: true },
    ],
    buttonLabel: 'Upgrade Now',
  },
  {
    id: 'pro' as PlanType,
    name: 'Pro',
    price: '₹499',
    period: '/mo',
    tagline: 'Premium with zero interruptions',
    icon: Crown,
    features: [
      { text: '250 monthly + 5 daily credits', included: true, highlight: true },
      { text: 'No ads — distraction free', included: true, highlight: true },
      { text: 'Advanced multi-section AI', included: true, highlight: true },
      { text: 'Unlimited SIPs & backtests', included: true },
      { text: 'Priority AI processing', included: true },
      { text: 'Strategy comparison', included: true },
      { text: 'Export reports (PDF/CSV)', included: true },
    ],
    buttonLabel: 'Go Pro',
  },
];

export default function PricingPage() {
  const { plan: currentPlan } = useSubscription();

  return (
    <DesktopLayout>
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <div className="md:hidden"><TopBar /></div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-2 pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
        {/* Header */}
        <div className="flex items-center gap-2 mb-1">
          <Link to="/profile" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="flex-1">
            <h1 className="text-base font-bold text-foreground tracking-tight">Plans & Pricing</h1>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground text-center mb-4">
          Choose the plan that fits your trading style
        </p>

        {/* Plan comparison table header */}
        <div className="rounded-xl border border-primary/20 bg-primary/[0.04] p-3 mb-3">
          <div className="grid grid-cols-4 gap-1 text-center">
            <div className="text-[8px] text-muted-foreground/60 font-semibold">Feature</div>
            <div className="text-[8px] text-muted-foreground font-semibold">Free</div>
            <div className="text-[8px] text-primary font-bold">₹299</div>
            <div className="text-[8px] text-muted-foreground font-semibold">₹499</div>
          </div>
          <div className="h-px bg-border/20 my-1.5" />
          {[
            { label: 'Monthly Credits', vals: ['0', '100', '250'] },
            { label: 'Daily Claim', vals: ['5', '5', '5'] },
            { label: 'SIP Limit', vals: ['5', '∞', '∞'] },
            { label: 'Trade History', vals: ['7 days', 'Full', 'Full'] },
            { label: 'Ads', vals: ['Yes', 'Yes', 'No'] },
          ].map((row, i) => (
            <div key={i} className="grid grid-cols-4 gap-1 text-center py-0.5">
              <div className="text-[8px] text-muted-foreground text-left">{row.label}</div>
              {row.vals.map((v, j) => (
                <div key={j} className={`text-[8px] font-mono font-semibold ${j === 1 ? 'text-primary' : 'text-foreground/70'}`}>{v}</div>
              ))}
            </div>
          ))}
        </div>

        {/* Plans */}
        <div className="space-y-3 mb-5">
          {plans.map((p) => {
            const isCurrent = p.id === currentPlan;
            const Icon = p.icon;
            const isPop = !!p.popular;

            return (
              <div
                key={p.id}
                className={`relative rounded-2xl border backdrop-blur-sm overflow-hidden transition-all
                  ${isPop
                    ? 'border-primary/40 bg-gradient-to-br from-primary/[0.08] via-background to-primary/[0.04] shadow-[0_0_30px_-8px_hsl(var(--primary)/0.25)]'
                    : 'border-border/60 bg-card/60'
                  }`}
              >
                {isPop && (
                  <div className="absolute top-0 right-0 bg-primary text-primary-foreground text-[8px] font-bold px-3 py-1 rounded-bl-xl flex items-center gap-1">
                    <Star className="w-2.5 h-2.5" fill="currentColor" /> MOST POPULAR
                  </div>
                )}

                <div className="p-4">
                  <div className="flex items-end justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className={`p-1.5 rounded-lg ${isPop ? 'bg-primary/15' : 'bg-muted'}`}>
                        <Icon className={`w-4 h-4 ${isPop ? 'text-primary' : 'text-muted-foreground'}`} />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-foreground leading-none">{p.name}</h3>
                        <p className="text-[9px] text-muted-foreground mt-0.5">{p.tagline}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-extrabold text-foreground tracking-tight">{p.price}</span>
                      {p.period && <span className="text-[10px] text-muted-foreground">{p.period}</span>}
                    </div>
                  </div>

                  <div className={`h-px mb-3 ${isPop ? 'bg-primary/15' : 'bg-border/40'}`} />

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mb-3">
                    {p.features.map((f, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        {f.included ? (
                          <div className={`w-3.5 h-3.5 rounded-full flex items-center justify-center flex-shrink-0 ${f.highlight ? 'bg-primary/15' : 'bg-gain/10'}`}>
                            <Check className={`w-2 h-2 ${f.highlight ? 'text-primary' : 'text-gain'}`} />
                          </div>
                        ) : (
                          <div className="w-3.5 h-3.5 rounded-full flex items-center justify-center flex-shrink-0 bg-muted/50">
                            <X className="w-2 h-2 text-muted-foreground/30" />
                          </div>
                        )}
                        <span className={`text-[9px] leading-tight ${f.included ? (f.highlight ? 'text-foreground font-medium' : 'text-muted-foreground') : 'text-muted-foreground/30'}`}>
                          {f.text}
                        </span>
                      </div>
                    ))}
                  </div>

                  {isCurrent ? (
                    <div className="w-full py-2.5 rounded-xl bg-muted/80 text-center text-[10px] font-semibold text-muted-foreground">
                      Current Plan
                    </div>
                  ) : (
                    <button
                      className={`w-full py-2.5 rounded-xl text-[11px] font-bold tracking-wide active:scale-[0.98] transition-all
                        ${isPop
                          ? 'bg-primary text-primary-foreground shadow-[0_4px_20px_-4px_hsl(var(--primary)/0.5)]'
                          : 'bg-foreground/90 text-background hover:bg-foreground'
                        }`}
                    >
                      {p.buttonLabel}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Top-up packs */}
        <div className="rounded-xl border border-border/40 bg-card/40 p-3 mb-4">
          <h3 className="text-[10px] font-bold text-foreground mb-2 uppercase tracking-wider flex items-center gap-1.5">
            <Shield className="w-3 h-3 text-primary" />
            Credit Top-Ups (Never Expire)
          </h3>
          <div className="flex gap-2">
            {[
              { credits: 25, price: '₹49', productId: 'credits_25' },
              { credits: 60, price: '₹99', best: true, productId: 'credits_60' },
              { credits: 150, price: '₹199', productId: 'credits_150' },
            ].map((pack) => (
              <div
                key={pack.credits}
                className={`flex-1 rounded-xl border p-2.5 text-center transition-colors cursor-pointer active:scale-[0.97]
                  ${pack.best ? 'border-primary/30 bg-primary/[0.06]' : 'border-border/40 bg-background/30'}`}
              >
                {pack.best && (
                  <div className="text-[7px] font-bold text-primary uppercase tracking-wider mb-0.5">Best Value</div>
                )}
                <div className="text-base font-extrabold text-foreground">{pack.credits}</div>
                <div className="text-[8px] text-muted-foreground mb-1">credits</div>
                <div className="text-[10px] font-bold text-primary">{pack.price}</div>
              </div>
            ))}
          </div>
          <p className="text-[8px] text-muted-foreground/50 mt-2 text-center">Purchased credits never expire • Available for all plans</p>
        </div>

        <p className="text-[8px] text-muted-foreground/40 text-center px-4 mb-4 leading-relaxed">
          This is for informational purposes only and does not constitute financial advice. Prices exclude applicable taxes. Subscriptions are managed via Google Play.
        </p>
      </div>
    </div>
    </DesktopLayout>
  );
}
