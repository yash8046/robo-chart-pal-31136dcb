import { useState, useEffect } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { Wallet, Play, ShoppingCart, ArrowLeft, AlertTriangle, Gift, Crown, Clock, ChevronRight, Sparkles, Zap, CalendarCheck, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useCredits } from '@/hooks/useCredits';
import { useSubscription, PLAN_LIMITS } from '@/hooks/useSubscription';
import { showRewardedAd } from '@/lib/adService';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export default function CreditsPage() {
  const { credits, loading, addCredits, fetchCredits } = useCredits();
  const { plan, dailyCreditsRemaining, monthlyCreditsRemaining, bonusCreditsRemaining, purchasedCredits, hoursUntilReset, canClaimDaily, loading: subLoading, refetch } = useSubscription();
  const planLimits = PLAN_LIMITS[plan];
  const [adLoading, setAdLoading] = useState(false);
  const [claiming, setClaiming] = useState(false);

  // Countdown to next daily claim (midnight IST)
  const [countdown, setCountdown] = useState('');
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      // IST offset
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
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleClaimDaily = async () => {
    if (claiming || !canClaimDaily) return;
    setClaiming(true);
    try {
      const { data, error } = await supabase.functions.invoke('claim-daily-credits');
      if (error || data?.error) {
        toast.error(data?.error || 'Could not claim credits. Try again later.');
      } else {
        toast.success(`Claimed ${data.added} credits!`);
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
        await showRewardedAd('Credits');
      } catch { /* Ad not available on web */ }
      const success = await addCredits(1, 'ad_reward');
      if (success) {
        toast.success('Earned 1 credit!');
      } else {
        toast.error('Please wait before watching another ad.');
      }
    } catch {
      toast.error('Something went wrong. Try again.');
    } finally {
      setAdLoading(false);
    }
  };

  const isLowCredits = (credits ?? 0) <= 2;

  return (
    <DesktopLayout>
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] sm:p-4">
        {/* Header */}
        <div className="flex items-center gap-2 mb-4">
          <Link to="/profile" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <Wallet className="w-5 h-5 text-primary" />
          <h1 className="text-base font-bold text-foreground">Credits</h1>
        </div>

        {/* Credit Balance Card */}
        <div className="p-4 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 mb-3">
          <div className="flex items-center justify-between mb-2">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Available Credits</div>
            <Link to="/pricing" className="flex items-center gap-1 text-[10px] text-primary hover:text-primary/80">
              <Crown className="w-3 h-3" />
              <span className="font-semibold capitalize">{planLimits.label}</span>
              <ChevronRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="text-center">
            <div className="text-4xl font-bold text-primary font-mono">
              {credits === null ? '...' : credits}
            </div>
            {isLowCredits && credits !== null && (
              <div className="flex items-center justify-center gap-1 mt-1.5 text-warning text-[11px]">
                <AlertTriangle className="w-3 h-3" />
                <span>Low credits — claim or earn more below</span>
              </div>
            )}
          </div>

          {/* Credit breakdown */}
          {!subLoading && (
            <div className="mt-3 pt-3 border-t border-primary/10 grid grid-cols-4 gap-1 text-center">
              <div>
                <div className="text-lg font-bold font-mono text-foreground">{dailyCreditsRemaining}</div>
                <div className="text-[8px] text-muted-foreground">Daily</div>
              </div>
              <div>
                <div className="text-lg font-bold font-mono text-foreground">{monthlyCreditsRemaining}</div>
                <div className="text-[8px] text-muted-foreground">Monthly</div>
              </div>
              <div>
                <div className="text-lg font-bold font-mono text-foreground">{purchasedCredits}</div>
                <div className="text-[8px] text-muted-foreground">Purchased</div>
              </div>
              <div>
                <div className="text-lg font-bold font-mono text-foreground">{bonusCreditsRemaining}</div>
                <div className="text-[8px] text-muted-foreground">Bonus</div>
              </div>
            </div>
          )}

          <div className="mt-2 pt-2 border-t border-primary/10 text-center text-[10px] text-muted-foreground">
            AI Insight = <span className="font-bold text-foreground">1 credit</span> • Backtest = <span className="font-bold text-foreground">2 credits</span>
          </div>
          <div className="mt-1 text-center text-[9px] text-muted-foreground/60">
            Priority: Daily → Monthly → Purchased → Bonus
          </div>
        </div>

        {/* Daily Claim Card */}
        <div className="p-3 rounded-xl border border-gain/20 bg-gain/5 mb-3">
          <div className="flex items-center gap-2 mb-2">
            <CalendarCheck className="w-4 h-4 text-gain" />
            <span className="text-xs font-semibold text-foreground">Daily Login Reward</span>
          </div>
          <p className="text-[10px] text-muted-foreground mb-3">Claim 5 free credits every day. Must be claimed manually — credits don't auto-add.</p>
          
          {canClaimDaily ? (
            <button
              onClick={handleClaimDaily}
              disabled={claiming}
              className="w-full py-3 rounded-xl text-sm font-bold text-primary-foreground active:scale-[0.97] transition-all disabled:opacity-50"
              style={{
                background: 'linear-gradient(135deg, hsl(var(--gain)), hsl(142 71% 35%))',
                boxShadow: '0 4px 16px hsl(142 71% 45% / 0.3)',
              }}
            >
              {claiming ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Claiming...
                </span>
              ) : (
                'Claim 5 Credits'
              )}
            </button>
          ) : (
            <div className="w-full py-3 rounded-xl bg-muted/50 text-center">
              <div className="text-[11px] font-semibold text-muted-foreground">Already claimed today ✓</div>
              <div className="text-[9px] text-muted-foreground/60 mt-0.5 flex items-center justify-center gap-1">
                <Clock className="w-3 h-3" />
                Next claim in {countdown}
              </div>
            </div>
          )}
        </div>

        {/* Zero credits CTA */}
        {credits !== null && credits === 0 && (
          <div className="p-3 rounded-xl border border-warning/30 bg-warning/5 mb-3">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4 text-warning" />
              <span className="text-xs font-semibold text-foreground">No credits remaining</span>
            </div>
            <p className="text-[10px] text-muted-foreground mb-2">Claim daily reward, watch an ad, or buy a top-up pack.</p>
          </div>
        )}

        {/* Upgrade CTA */}
        {(plan === 'starter' || plan === 'starter_plus') && (
          <Link to="/pricing" className="block mb-3 p-3 rounded-xl bg-gradient-to-r from-primary/15 to-accent border border-primary/20 hover:border-primary/40 transition-colors">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <div>
                  <div className="text-xs font-semibold text-foreground">Upgrade for more credits</div>
                  <div className="text-[9px] text-muted-foreground">₹299/mo → 100 monthly credits + unlimited SIPs</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-primary" />
            </div>
          </Link>
        )}

        {/* Earn Credits */}
        {!planLimits.noAds && (
          <div className="space-y-2 mb-4">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-primary" />
              Earn Credits
            </h2>

            <button
              onClick={handleWatchAd}
              disabled={adLoading || loading}
              className="w-full flex items-center gap-3 p-3 rounded-lg border border-gain/20 bg-gain/5 hover:bg-gain/10 transition-colors disabled:opacity-50 active:scale-[0.98]"
              style={{ minHeight: 56 }}
            >
              <div className="p-2 rounded-lg bg-gain/20">
                <Play className="w-5 h-5 text-gain" />
              </div>
              <div className="flex-1 text-left">
                <div className="text-sm font-semibold text-foreground">Watch Ad</div>
                <div className="text-[10px] text-muted-foreground">Watch a short ad to earn 1 credit</div>
              </div>
              <div className="text-sm font-bold text-gain">+1</div>
            </button>
            <p className="text-[9px] text-muted-foreground/60 text-center">Up to {planLimits.maxAdsPerDay} ads per day</p>
          </div>
        )}

        {/* Buy Credits (Top-Up Packs) */}
        <div className="space-y-2 mb-4">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <ShoppingCart className="w-4 h-4 text-primary" />
            Buy Credits (Never Expire)
          </h2>

          {[
            { credits: 25, label: 'Starter Pack', price: '₹49', perCredit: '₹1.96', productId: 'credits_25' },
            { credits: 60, label: 'Value Pack', price: '₹99', perCredit: '₹1.65', popular: true, productId: 'credits_60' },
            { credits: 150, label: 'Power Pack', price: '₹199', perCredit: '₹1.33', productId: 'credits_150' },
          ].map((pack) => (
            <button
              key={pack.credits}
              className={`w-full flex items-center gap-3 p-3 rounded-lg border ${pack.popular ? 'border-primary/30 bg-primary/5' : 'border-border bg-secondary/30'} hover:bg-secondary/50 transition-colors active:scale-[0.98] relative`}
              style={{ minHeight: 56 }}
            >
              {pack.popular && (
                <div className="absolute -top-1.5 right-3 bg-primary text-primary-foreground text-[7px] font-bold px-1.5 py-0.5 rounded-full">
                  BEST VALUE
                </div>
              )}
              <div className="p-2 rounded-lg bg-primary/10">
                <Zap className="w-5 h-5 text-primary" />
              </div>
              <div className="flex-1 text-left">
                <div className="text-sm font-semibold text-foreground">{pack.label}</div>
                <div className="text-[10px] text-muted-foreground">{pack.credits} credits • {pack.perCredit}/credit</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-foreground">{pack.price}</div>
                <div className="text-[9px] text-primary font-semibold">Buy</div>
              </div>
            </button>
          ))}
          <p className="text-[9px] text-muted-foreground/60 text-center">Purchased credits never expire • Available for all plans</p>
        </div>

        <div className="text-center mt-6 pb-4">
          <p className="text-[10px] text-muted-foreground/50 font-mono">AlgoInsight v2.0 • Credit System</p>
        </div>
      </div>
    </div>
    </DesktopLayout>
  );
}
