import { ArrowLeft, Check, X, Star, Zap, Crown, Sparkles, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useSubscription, type PlanType } from '@/hooks/useSubscription';

const plans = [
  {
    id: 'starter_plus' as PlanType,
    name: 'Starter',
    price: '₹99',
    period: '/mo',
    tagline: 'Unlock full history & remove limits',
    icon: Zap,
    accent: 'hsl(var(--primary))',
    features: [
      { text: 'Full trade history', included: true },
      { text: 'Basic AI insights', included: true },
      { text: '1 backtest per day', included: true },
      { text: 'US market preview', included: true },
      { text: 'Earn credits via ads', included: true },
      { text: 'Detailed reports', included: false },
      { text: 'Full US market', included: false },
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
    accent: 'hsl(var(--primary))',
    features: [
      { text: '5 daily credits + 100 bonus', included: true, highlight: true },
      { text: 'Full trade history', included: true },
      { text: 'Detailed PnL & win rate reports', included: true, highlight: true },
      { text: 'Full US market access', included: true, highlight: true },
      { text: '10 backtests per day', included: true },
      { text: '"Why this signal?" AI depth', included: true, highlight: true },
      { text: 'Advanced AI breakdown', included: false },
      { text: 'Export & alerts', included: false },
    ],
    buttonLabel: 'Upgrade Now',
  },
  {
    id: 'pro' as PlanType,
    name: 'Pro',
    price: '₹499',
    period: '/mo',
    tagline: 'Premium analysis with zero interruptions',
    icon: Crown,
    accent: 'hsl(var(--primary))',
    features: [
      { text: '250 monthly credits', included: true, highlight: true },
      { text: 'No ads — distraction free', included: true, highlight: true },
      { text: 'Advanced multi-section AI', included: true, highlight: true },
      { text: 'Priority AI processing', included: true },
      { text: 'Strategy comparison', included: true },
      { text: 'Export reports (PDF/CSV)', included: true },
      { text: 'Smart price alerts', included: true },
      { text: 'Unlimited backtests', included: true },
    ],
    buttonLabel: 'Go Pro',
  },
];

export default function PricingPage() {
  const { plan: currentPlan } = useSubscription();

  return (
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <TopBar />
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

        {/* Subheading */}
        <p className="text-[11px] text-muted-foreground text-center mb-4">
          Choose the plan that fits your trading style
        </p>

        {/* 3 Plans — vertical stack, premium cards */}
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
                {/* Popular badge */}
                {isPop && (
                  <div className="absolute top-0 right-0 bg-primary text-primary-foreground text-[8px] font-bold px-3 py-1 rounded-bl-xl flex items-center gap-1">
                    <Star className="w-2.5 h-2.5" fill="currentColor" /> MOST POPULAR
                  </div>
                )}

                <div className="p-4">
                  {/* Plan name + price row */}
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
                      <span className="text-[10px] text-muted-foreground">{p.period}</span>
                    </div>
                  </div>

                  {/* Divider */}
                  <div className={`h-px mb-3 ${isPop ? 'bg-primary/15' : 'bg-border/40'}`} />

                  {/* Features — 2 column on wider, single on narrow */}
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

                  {/* CTA Button */}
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

        {/* Free plan note */}
        <div className="rounded-xl border border-border/40 bg-card/40 p-3 mb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary/70" />
              <div>
                <p className="text-[10px] font-semibold text-foreground">Using the Free plan?</p>
                <p className="text-[9px] text-muted-foreground">10 credits on signup • Watch ads or buy top-ups anytime</p>
              </div>
            </div>
            <Link to="/credits" className="p-1">
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </Link>
          </div>
        </div>

        {/* Top-up packs */}
        <div className="rounded-xl border border-border/40 bg-card/40 p-3 mb-4">
          <h3 className="text-[10px] font-bold text-foreground mb-2 uppercase tracking-wider">Top-Up Packs</h3>
          <div className="flex gap-2">
            {[
              { credits: 25, price: '₹49' },
              { credits: 60, price: '₹99', best: true },
              { credits: 150, price: '₹199' },
            ].map((pack) => (
              <div
                key={pack.credits}
                className={`flex-1 rounded-xl border p-2.5 text-center transition-colors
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
          <p className="text-[8px] text-muted-foreground/50 mt-2 text-center">Valid for 30 days • Available for all plans</p>
        </div>

        {/* Disclaimer */}
        <p className="text-[8px] text-muted-foreground/40 text-center px-4 mb-4 leading-relaxed">
          This analysis is for informational purposes only and does not constitute financial advice. Prices exclude applicable taxes.
        </p>
      </div>
    </div>
  );
}
