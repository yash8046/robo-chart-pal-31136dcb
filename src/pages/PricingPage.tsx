import { useState } from 'react';
import { Crown, Zap, TrendingUp, Check, X, ArrowLeft, Sparkles, Shield, Clock, Star, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useSubscription, PLAN_LIMITS, type PlanType } from '@/hooks/useSubscription';
import { toast } from 'sonner';

const PLANS: { id: PlanType; icon: typeof Zap; color: string; tagline: string; popular?: boolean; features: { text: string; included: boolean }[]; limits: string[] }[] = [
  {
    id: 'starter',
    icon: Zap,
    color: 'hsl(var(--gain))',
    tagline: 'Explore AI Trading',
    features: [
      { text: '3 AI insights per day', included: true },
      { text: '5 daily credits (expire every 24h)', included: true },
      { text: '20 bonus credits (one-time, 30 days)', included: true },
      { text: '1 backtest per day', included: true },
      { text: 'Basic AI insights', included: true },
      { text: 'Trade history (last 7 days)', included: true },
      { text: 'US market preview (2 insights/day)', included: true },
      { text: 'Detailed reports', included: false },
      { text: 'US market backtesting', included: false },
      { text: 'Advanced AI breakdown', included: false },
    ],
    limits: ['Daily insight cap', 'Daily credits expire if unused', 'No detailed reports'],
  },
  {
    id: 'trader',
    icon: TrendingUp,
    color: 'hsl(var(--primary))',
    tagline: 'For Serious Traders',
    popular: true,
    features: [
      { text: 'Unlimited AI insights (within credits)', included: true },
      { text: '5 daily + 100 monthly credits', included: true },
      { text: 'Full trade history', included: true },
      { text: 'Up to 10 backtests per day', included: true },
      { text: 'Full US market access', included: true },
      { text: 'Detailed reports (PnL, Win rate, Drawdown)', included: true },
      { text: '"Why this signal?" explanations', included: true },
      { text: 'US market backtesting', included: true },
      { text: 'Deep AI breakdown', included: false },
      { text: 'Priority processing', included: false },
    ],
    limits: ['No deep breakdown', 'No priority processing', 'No export reports'],
  },
  {
    id: 'pro',
    icon: Crown,
    color: 'hsl(270, 70%, 60%)',
    tagline: 'Build Your Edge',
    features: [
      { text: 'Everything in Trader', included: true },
      { text: '250 monthly credits', included: true },
      { text: 'Advanced AI breakdown (multi-section)', included: true },
      { text: 'Faster AI processing (priority)', included: true },
      { text: 'Strategy comparison', included: true },
      { text: 'Export reports (PDF / CSV)', included: true },
      { text: 'Smart alerts & notifications', included: true },
      { text: 'Full US market + deeper analysis', included: true },
      { text: 'All future features', included: true },
    ],
    limits: ['No financial advice (strict compliance)'],
  },
];

function PlanCard({ planDef, currentPlan, onSelect }: { planDef: typeof PLANS[0]; currentPlan: PlanType; onSelect: (id: PlanType) => void }) {
  const limits = PLAN_LIMITS[planDef.id];
  const isCurrentPlan = currentPlan === planDef.id;
  const Icon = planDef.icon;

  return (
    <div className={`relative rounded-2xl border-2 p-4 transition-all ${
      planDef.popular
        ? 'border-primary bg-gradient-to-b from-primary/10 to-primary/5 shadow-[0_0_30px_-5px_hsl(var(--primary)/0.3)]'
        : 'border-border bg-card hover:border-muted-foreground/30'
    }`}>
      {planDef.popular && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
          <Star className="w-3 h-3" /> Most Popular
        </div>
      )}

      <div className="flex items-center gap-2 mb-2">
        <div className="p-1.5 rounded-lg" style={{ backgroundColor: `${planDef.color}20` }}>
          <Icon className="w-5 h-5" style={{ color: planDef.color }} />
        </div>
        <div>
          <h3 className="text-sm font-bold text-foreground">{limits.label}</h3>
          <p className="text-[10px] text-muted-foreground">{planDef.tagline}</p>
        </div>
      </div>

      <div className="mb-3">
        <span className="text-2xl font-bold text-foreground">{limits.price === 'Free' ? 'Free' : limits.price.split('/')[0]}</span>
        {limits.priceNum > 0 && <span className="text-xs text-muted-foreground">/month</span>}
      </div>

      {/* Credit summary */}
      <div className="mb-3 p-2 rounded-lg bg-secondary/50 border border-border">
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mb-1">
          <Clock className="w-3 h-3" />
          <span>Credit allocation</span>
        </div>
        <div className="space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Daily credits</span>
            <span className="font-mono font-semibold text-foreground">{limits.dailyCredits}</span>
          </div>
          {limits.monthlyCredits > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Monthly credits</span>
              <span className="font-mono font-semibold text-foreground">{limits.monthlyCredits}</span>
            </div>
          )}
          {limits.bonusCredits > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Bonus credits</span>
              <span className="font-mono font-semibold text-foreground">{limits.bonusCredits}</span>
            </div>
          )}
        </div>
        <p className="text-[9px] text-warning/80 mt-1 flex items-center gap-1">
          <Clock className="w-2.5 h-2.5" /> Daily credits expire if unused
        </p>
      </div>

      {/* Features */}
      <div className="space-y-1.5 mb-3">
        {planDef.features.map((f, i) => (
          <div key={i} className="flex items-start gap-1.5 text-[10px]">
            {f.included ? (
              <Check className="w-3.5 h-3.5 text-gain shrink-0 mt-0.5" />
            ) : (
              <X className="w-3.5 h-3.5 text-muted-foreground/40 shrink-0 mt-0.5" />
            )}
            <span className={f.included ? 'text-foreground' : 'text-muted-foreground/40'}>{f.text}</span>
          </div>
        ))}
      </div>

      {/* Limits */}
      {planDef.limits.length > 0 && (
        <div className="mb-3 p-2 rounded-lg bg-loss/5 border border-loss/10">
          <div className="text-[9px] text-loss/80 font-semibold mb-1">Limits</div>
          {planDef.limits.map((l, i) => (
            <div key={i} className="text-[9px] text-muted-foreground flex items-center gap-1">
              <span className="w-1 h-1 rounded-full bg-loss/40" /> {l}
            </div>
          ))}
        </div>
      )}

      {/* CTA */}
      <button
        onClick={() => onSelect(planDef.id)}
        disabled={isCurrentPlan}
        className={`w-full py-2.5 rounded-xl text-xs font-bold transition-all min-h-[44px] ${
          isCurrentPlan
            ? 'bg-secondary text-muted-foreground cursor-default'
            : planDef.popular
            ? 'bg-primary text-primary-foreground hover:opacity-90 active:scale-[0.98] shadow-lg shadow-primary/20'
            : planDef.id === 'pro'
            ? 'bg-gradient-to-r from-purple-600 to-purple-500 text-white hover:opacity-90 active:scale-[0.98] shadow-lg shadow-purple-500/20'
            : 'bg-secondary text-foreground hover:bg-accent active:scale-[0.98]'
        }`}
      >
        {isCurrentPlan ? 'Current Plan' : planDef.id === 'starter' ? 'Get Started' : planDef.id === 'trader' ? 'Upgrade Now' : 'Go Pro'}
      </button>
    </div>
  );
}

export default function PricingPage() {
  const { plan: currentPlan, dailyCreditsRemaining, monthlyCreditsRemaining, bonusCreditsRemaining, totalCreditsAvailable, hoursUntilReset, loading } = useSubscription();

  const handleSelectPlan = (planId: PlanType) => {
    if (planId === currentPlan) return;
    if (planId === 'starter') {
      toast.info('You are already on the Starter plan');
      return;
    }
    toast.info('Plan upgrades coming soon!', { description: 'We\'re working on payment integration.' });
  };

  return (
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] sm:p-4">
        {/* Header */}
        <div className="flex items-center gap-2 mb-2">
          <Link to="/credits" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <Sparkles className="w-5 h-5 text-primary" />
          <h1 className="text-base font-bold text-foreground">Choose Your Plan</h1>
        </div>

        {/* Credit summary bar */}
        {!loading && (
          <div className="mb-4 p-3 rounded-xl bg-gradient-to-r from-primary/10 to-transparent border border-primary/15">
            <div className="flex items-center justify-between text-[10px]">
              <div className="flex items-center gap-4">
                <div>
                  <span className="text-muted-foreground">Daily</span>
                  <span className="ml-1 font-mono font-bold text-foreground">{dailyCreditsRemaining}</span>
                </div>
                {monthlyCreditsRemaining > 0 && (
                  <div>
                    <span className="text-muted-foreground">Monthly</span>
                    <span className="ml-1 font-mono font-bold text-foreground">{monthlyCreditsRemaining}</span>
                  </div>
                )}
                {bonusCreditsRemaining > 0 && (
                  <div>
                    <span className="text-muted-foreground">Bonus</span>
                    <span className="ml-1 font-mono font-bold text-foreground">{bonusCreditsRemaining}</span>
                  </div>
                )}
              </div>
              <div className="text-warning/80 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>Resets in {Math.ceil(hoursUntilReset)}h</span>
              </div>
            </div>
          </div>
        )}

        <p className="text-[10px] text-muted-foreground text-center mb-4">
          Credits refresh every 24 hours • Unused daily credits expire
        </p>

        {/* Pricing cards */}
        <div className="space-y-4 mb-6">
          {PLANS.map(p => (
            <PlanCard key={p.id} planDef={p} currentPlan={currentPlan} onSelect={handleSelectPlan} />
          ))}
        </div>

        {/* Disclaimer */}
        <div className="p-3 rounded-xl bg-secondary/30 border border-border mb-4">
          <div className="flex items-start gap-2">
            <Shield className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
            <p className="text-[9px] text-muted-foreground leading-relaxed">
              This analysis is for informational purposes only and does not constitute financial advice. 
              All AI insights are observational and non-advisory. No entry/exit targets or direct trading instructions are provided.
            </p>
          </div>
        </div>

        <div className="text-center pb-4">
          <p className="text-[9px] text-muted-foreground/40 font-mono">AlgoInsight v1.1 • Pricing</p>
        </div>
      </div>
    </div>
  );
}