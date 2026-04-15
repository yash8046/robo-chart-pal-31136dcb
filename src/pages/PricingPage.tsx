import { ArrowLeft, Check, X, Star, Zap, Crown, Shield } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useSubscription, type PlanType } from '@/hooks/useSubscription';

const plans = [
  {
    id: 'starter' as PlanType,
    name: 'Free',
    price: '₹0',
    period: '',
    tagline: 'Start Free, Unlock More Anytime',
    icon: Shield,
    gradient: 'from-emerald-500/20 to-emerald-500/5',
    border: 'border-emerald-500/20',
    buttonGradient: 'from-emerald-500 to-emerald-600',
    buttonLabel: 'Start Free',
    features: [
      { text: '10 credits (one-time)', included: true },
      { text: 'Basic AI insights', included: true },
      { text: 'Trade history (7 days)', included: true },
      { text: '1 backtest/day', included: true },
      { text: 'US market (view only)', included: true },
      { text: 'Watch ads for credits', included: true },
      { text: 'Buy top-up credits', included: true },
      { text: 'Detailed reports', included: false },
      { text: 'Advanced AI breakdown', included: false },
    ],
  },
  {
    id: 'starter_plus' as PlanType,
    name: 'Starter Plus',
    price: '₹99',
    period: '/mo',
    tagline: 'Remove Basic Frustration',
    icon: Zap,
    gradient: 'from-amber-500/20 to-amber-500/5',
    border: 'border-amber-500/20',
    buttonGradient: 'from-amber-500 to-amber-600',
    buttonLabel: 'Upgrade',
    features: [
      { text: 'Everything in Free', included: true },
      { text: 'Full trade history', included: true, highlight: true },
      { text: 'Ads + top-ups for credits', included: true },
      { text: '1 backtest/day', included: true },
      { text: 'US market (view only)', included: true },
      { text: 'Detailed reports', included: false },
      { text: 'Advanced AI breakdown', included: false },
    ],
  },
  {
    id: 'trader' as PlanType,
    name: 'Trader',
    price: '₹299',
    period: '/mo',
    tagline: 'For Serious Traders',
    icon: Star,
    popular: true,
    gradient: 'from-primary/20 to-primary/5',
    border: 'border-primary/30',
    buttonGradient: 'from-primary to-blue-600',
    buttonLabel: 'Upgrade Now',
    features: [
      { text: 'Everything in Starter Plus', included: true },
      { text: '5 daily credits (24h expiry)', included: true, highlight: true },
      { text: '100 bonus credits (30 days)', included: true, highlight: true },
      { text: 'Detailed reports', included: true, highlight: true },
      { text: 'Full US market access', included: true, highlight: true },
      { text: '10 backtests/day', included: true },
      { text: '"Why this signal?" AI', included: true },
      { text: 'Advanced AI breakdown', included: false },
      { text: 'Export reports', included: false },
    ],
  },
  {
    id: 'pro' as PlanType,
    name: 'Pro',
    price: '₹499',
    period: '/mo',
    tagline: 'Build Your Edge',
    icon: Crown,
    gradient: 'from-purple-500/20 to-purple-500/5',
    border: 'border-purple-500/20',
    buttonGradient: 'from-purple-500 to-purple-700',
    buttonLabel: 'Go Pro',
    features: [
      { text: 'Everything in Trader', included: true },
      { text: '250 monthly credits', included: true, highlight: true },
      { text: '🚫 No ads', included: true, highlight: true },
      { text: 'Advanced AI breakdown', included: true, highlight: true },
      { text: 'Faster AI processing', included: true },
      { text: 'Strategy comparison', included: true },
      { text: 'Export reports (PDF/CSV)', included: true },
      { text: 'Smart alerts', included: true },
      { text: 'Unlimited backtests', included: true },
    ],
  },
];

export default function PricingPage() {
  const { plan: currentPlan } = useSubscription();

  return (
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
        {/* Header */}
        <div className="flex items-center gap-2 mb-3">
          <Link to="/more" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-base font-bold text-foreground">Choose Your Plan</h1>
            <p className="text-[10px] text-muted-foreground">Unlock deeper AI insights & more credits</p>
          </div>
        </div>

        {/* Plans Grid — 2x2 */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          {plans.map((p) => {
            const isCurrent = p.id === currentPlan;
            const Icon = p.icon;
            return (
              <div
                key={p.id}
                className={`relative rounded-xl border bg-gradient-to-b ${p.gradient} ${p.border} p-2.5 flex flex-col ${p.popular ? 'ring-1 ring-primary/40' : ''}`}
              >
                {p.popular && (
                  <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-[8px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap flex items-center gap-0.5">
                    <Star className="w-2.5 h-2.5" fill="currentColor" /> MOST POPULAR
                  </div>
                )}

                <div className="flex items-center gap-1.5 mb-1.5">
                  <Icon className="w-3.5 h-3.5 text-foreground/70" />
                  <span className="text-[11px] font-bold text-foreground">{p.name}</span>
                </div>

                <div className="mb-1">
                  <span className="text-lg font-extrabold text-foreground">{p.price}</span>
                  {p.period && <span className="text-[9px] text-muted-foreground">{p.period}</span>}
                </div>
                <p className="text-[8px] text-muted-foreground mb-2 leading-tight">{p.tagline}</p>

                <div className="flex-1 space-y-1 mb-2">
                  {p.features.map((f, i) => (
                    <div key={i} className="flex items-start gap-1">
                      {f.included ? (
                        <Check className={`w-2.5 h-2.5 mt-0.5 flex-shrink-0 ${f.highlight ? 'text-primary' : 'text-gain'}`} />
                      ) : (
                        <X className="w-2.5 h-2.5 mt-0.5 flex-shrink-0 text-muted-foreground/40" />
                      )}
                      <span className={`text-[8px] leading-tight ${f.included ? (f.highlight ? 'text-foreground font-medium' : 'text-muted-foreground') : 'text-muted-foreground/40 line-through'}`}>
                        {f.text}
                      </span>
                    </div>
                  ))}
                </div>

                {isCurrent ? (
                  <div className="w-full py-1.5 rounded-lg bg-muted text-center text-[9px] font-semibold text-muted-foreground">
                    Current Plan
                  </div>
                ) : (
                  <button
                    className={`w-full py-2 rounded-lg bg-gradient-to-r ${p.buttonGradient} text-white text-[10px] font-bold active:scale-[0.97] transition-transform shadow-lg`}
                  >
                    {p.buttonLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Credit costs */}
        <div className="rounded-xl border border-border bg-secondary/20 p-3 mb-3">
          <h3 className="text-[11px] font-bold text-foreground mb-1.5">Credit Costs</h3>
          <div className="grid grid-cols-2 gap-2 text-[9px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">AI Insight</span>
              <span className="font-bold text-foreground">1 credit</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Backtest</span>
              <span className="font-bold text-foreground">2 credits</span>
            </div>
          </div>
        </div>

        {/* Top-up packs */}
        <div className="rounded-xl border border-primary/10 bg-primary/5 p-3 mb-3">
          <h3 className="text-[11px] font-bold text-foreground mb-1">Need More Credits?</h3>
          <p className="text-[9px] text-muted-foreground mb-2">All users (including Free) can buy top-up packs anytime.</p>
          <div className="flex gap-2">
            {[
              { credits: 25, price: '₹49' },
              { credits: 60, price: '₹99' },
              { credits: 150, price: '₹199' },
            ].map((pack) => (
              <div key={pack.credits} className="flex-1 rounded-lg border border-border bg-background/50 p-2 text-center">
                <div className="text-sm font-bold text-primary">{pack.credits}</div>
                <div className="text-[8px] text-muted-foreground">credits</div>
                <div className="text-[10px] font-bold text-foreground mt-0.5">{pack.price}</div>
              </div>
            ))}
          </div>
          <p className="text-[8px] text-muted-foreground/60 mt-1.5 text-center">Top-up credits valid for 30 days</p>
        </div>

        <p className="text-[8px] text-muted-foreground/50 text-center px-4 mb-4">
          This analysis is for informational purposes only and does not constitute financial advice. Prices exclude applicable taxes.
        </p>

        <div className="text-center pb-4">
          <p className="text-[9px] text-muted-foreground/40 font-mono">AlgoInsight v1.1 • Premium Plans</p>
        </div>
      </div>
    </div>
  );
}
