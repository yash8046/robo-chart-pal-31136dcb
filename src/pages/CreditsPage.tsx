import { useState, useEffect, useMemo } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { ArrowLeft, Crown, ChevronRight, Sparkles, Zap, Star, Play, ShoppingCart, Gift, Clock, Loader2, Check, Lock, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useCredits } from '@/hooks/useCredits';
import { useSubscription, PLAN_LIMITS, type PlanType } from '@/hooks/useSubscription';
import { showRewardedAd } from '@/lib/adService';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

/* ── 7-day reward schedule ── */
const DAILY_REWARDS = [1, 1, 2, 2, 2, 3, 5];

/* ── Plan cards data ── */
const PLAN_CARDS: { id: PlanType; name: string; price: string; icon: typeof Zap; tag?: string; features: string[] }[] = [
  { id: 'starter_plus', name: 'Starter', price: '₹99', icon: Zap, features: ['20 monthly credits', 'Unlimited SIPs', 'Full history'] },
  { id: 'trader', name: 'Trader', price: '₹299', icon: Star, features: ['100 monthly credits', 'US markets', 'Detailed reports'] },
  { id: 'pro', name: 'Pro', price: '₹499', icon: Crown, tag: 'NO ADS', features: ['250 monthly credits', 'Ad-free', 'Priority AI'] },
];

/* ── Glassmorphic progress bar ── */
function CreditBar({ label, used, total, icon }: { label: string; used: number; total: number; icon: React.ReactNode }) {
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="shrink-0 text-muted-foreground/60">{icon}</div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between mb-1">
          <span className="text-[10px] text-muted-foreground font-medium">{label}</span>
          <span className="text-[11px] font-bold font-mono text-foreground">{used}<span className="text-muted-foreground/50">/{total === Infinity ? '∞' : total}</span></span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-white/[0.04] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{
              width: `${total === Infinity ? 0 : pct}%`,
              background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(142 71% 45%))',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export default function CreditsPage() {
  const { credits, loading, addCredits, fetchCredits } = useCredits();
  const { plan, dailyCreditsRemaining, monthlyCreditsRemaining, bonusCreditsRemaining, purchasedCredits, canClaimDaily, loading: subLoading, refetch } = useSubscription();
  const planLimits = PLAN_LIMITS[plan];
  const [adLoading, setAdLoading] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimedDay, setClaimedDay] = useState<number | null>(null);

  /* ── Streak day (simple: 0-indexed current day in cycle) ── */
  const streakDay = useMemo(() => {
    // Use day-of-week as simple cycle for visual demo; real logic ties to last_daily_claim
    return new Date().getDay(); // 0=Sun … 6=Sat
  }, []);

  /* ── Countdown to midnight IST ── */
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
      if (error || data?.error) {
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
      try { await showRewardedAd('Credits'); } catch { /* web */ }
      const success = await addCredits(1, 'ad_reward');
      if (success) toast.success('Earned 1 credit!');
      else toast.error('Could not add reward credit. Please try again.');
    } catch {
      toast.error('Something went wrong. Try again.');
    } finally {
      setAdLoading(false);
    }
  };

  const isLowCredits = (credits ?? 0) <= 2;
  const dailyMax = planLimits.dailyCredits;
  const monthlyMax = planLimits.monthlyCredits;

  return (
    <DesktopLayout>
      <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
        <TopBar />
        <div
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom,0px))]"
          style={{ scrollbarWidth: 'none' }}
        >
          {/* ── Header ── */}
          <div className="flex items-center gap-3 mb-5">
            <Link to="/profile" className="p-2 rounded-xl hover:bg-white/[0.04] text-muted-foreground transition-colors">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg font-bold text-foreground tracking-tight">Credits</h1>
          </div>

          {/* ═══════════════════════════════════════════
              1. HERO — TOTAL BALANCE
          ═══════════════════════════════════════════ */}
          <div
            className="relative rounded-2xl p-5 mb-5 overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, rgba(59,130,246,0.12) 0%, rgba(16,185,129,0.08) 100%)',
              border: '1px solid rgba(59,130,246,0.15)',
            }}
          >
            {/* Subtle glow */}
            <div className="absolute -top-20 -right-20 w-40 h-40 rounded-full opacity-20" style={{ background: 'radial-gradient(circle, hsl(var(--primary)), transparent)' }} />

            <div className="relative z-10">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground/70 font-semibold">Total Balance</span>
                <Link to="/pricing" className="flex items-center gap-1 text-[10px] text-primary font-semibold hover:text-primary/80 transition-colors">
                  <Crown className="w-3 h-3" />
                  {planLimits.label}
                  <ChevronRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="text-5xl font-extrabold text-foreground font-mono tracking-tighter leading-none mb-1">
                {credits === null ? '—' : credits}
              </div>

              {isLowCredits && credits !== null && (
                <div className="flex items-center gap-1 mt-1 text-[10px] text-warning/80">
                  <AlertTriangle className="w-3 h-3" />
                  Low balance — claim or earn below
                </div>
              )}

              <div className="text-[9px] text-muted-foreground/50 mt-2">
                AI Insight = <span className="text-foreground/70 font-semibold">1 cr</span> · Backtest = <span className="text-foreground/70 font-semibold">2 cr</span>
              </div>
            </div>
          </div>

          {/* ═══════════════════════════════════════════
              2. CREDIT BREAKDOWN — PROGRESS BARS
          ═══════════════════════════════════════════ */}
          <div
            className="rounded-2xl p-4 mb-5"
            style={{
              background: 'rgba(255,255,255,0.02)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(255,255,255,0.06)',
            }}
          >
            <h2 className="text-[10px] uppercase tracking-widest text-muted-foreground/60 font-semibold mb-2">Credit Breakdown</h2>
            <CreditBar label="Daily" used={dailyCreditsRemaining} total={dailyMax} icon={<Clock className="w-3.5 h-3.5" />} />
            <CreditBar label="Monthly" used={monthlyCreditsRemaining} total={monthlyMax} icon={<Sparkles className="w-3.5 h-3.5" />} />
            <CreditBar label="Purchased" used={purchasedCredits} total={purchasedCredits || 0} icon={<ShoppingCart className="w-3.5 h-3.5" />} />
            <CreditBar label="Bonus" used={bonusCreditsRemaining} total={bonusCreditsRemaining || 0} icon={<Gift className="w-3.5 h-3.5" />} />
          </div>

          {/* ═══════════════════════════════════════════
              3. 7-DAY LOGIN REWARDS
          ═══════════════════════════════════════════ */}
          <div
            className="rounded-2xl p-4 mb-5"
            style={{
              background: 'rgba(255,255,255,0.02)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(16,185,129,0.12)',
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-gain" />
                Daily Login Rewards
              </h2>
              {!canClaimDaily && (
                <span className="text-[9px] text-muted-foreground/50 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {countdown}
                </span>
              )}
            </div>

            {/* 7 day boxes */}
            <div className="flex gap-1.5 mb-3">
              {DAILY_REWARDS.map((reward, i) => {
                const isCurrent = i === streakDay && canClaimDaily;
                const isClaimed = (!canClaimDaily && i === streakDay) || claimedDay === i || i < streakDay;
                const isLocked = i > streakDay;

                return (
                  <button
                    key={i}
                    disabled={!isCurrent || claiming}
                    onClick={isCurrent ? handleClaimDaily : undefined}
                    className={`flex-1 rounded-xl py-2 flex flex-col items-center gap-0.5 transition-all duration-300 relative
                      ${isCurrent
                        ? 'scale-105 ring-1 ring-gain/50'
                        : 'active:scale-95'
                      }
                    `}
                    style={{
                      background: isCurrent
                        ? 'linear-gradient(180deg, rgba(16,185,129,0.15) 0%, rgba(16,185,129,0.04) 100%)'
                        : isClaimed
                          ? 'rgba(16,185,129,0.06)'
                          : 'rgba(255,255,255,0.02)',
                      border: `1px solid ${isCurrent ? 'rgba(16,185,129,0.3)' : isClaimed ? 'rgba(16,185,129,0.1)' : 'rgba(255,255,255,0.04)'}`,
                      opacity: isLocked ? 0.35 : 1,
                      boxShadow: isCurrent ? '0 0 20px rgba(16,185,129,0.15)' : 'none',
                    }}
                  >
                    <span className="text-[8px] text-muted-foreground/60 font-medium">D{i + 1}</span>
                    {isClaimed && !isCurrent ? (
                      <Check className="w-3.5 h-3.5 text-gain" />
                    ) : isLocked ? (
                      <Lock className="w-3 h-3 text-muted-foreground/30" />
                    ) : (
                      <span className="text-sm font-bold text-foreground">+{reward}</span>
                    )}
                    {isCurrent && claiming && <Loader2 className="w-3 h-3 animate-spin text-gain absolute -top-1 -right-1" />}
                  </button>
                );
              })}
            </div>

            {canClaimDaily ? (
              <p className="text-[9px] text-gain/70 text-center">Tap today's reward to claim</p>
            ) : (
              <p className="text-[9px] text-muted-foreground/40 text-center">Already claimed today ✓</p>
            )}
          </div>

          {/* ═══════════════════════════════════════════
              4. PLANS — HORIZONTAL SCROLL
          ═══════════════════════════════════════════ */}
          <div className="mb-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-bold text-foreground">Upgrade Plan</h2>
              <Link to="/pricing" className="text-[10px] text-primary font-semibold flex items-center gap-0.5">
                Compare <ChevronRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2" style={{ scrollbarWidth: 'none' }}>
              {PLAN_CARDS.map((p) => {
                const isCurrent = p.id === plan;
                const isPro = p.id === 'pro';
                const Icon = p.icon;
                return (
                  <div
                    key={p.id}
                    className={`shrink-0 rounded-2xl p-4 transition-all duration-300 active:scale-[0.97] hover:scale-[1.02]
                      ${isPro ? 'w-[155px]' : 'w-[140px]'}
                    `}
                    style={{
                      background: isPro
                        ? 'linear-gradient(160deg, rgba(59,130,246,0.12) 0%, rgba(168,85,247,0.08) 100%)'
                        : 'rgba(255,255,255,0.025)',
                      backdropFilter: 'blur(12px)',
                      border: `1px solid ${isPro ? 'rgba(59,130,246,0.25)' : 'rgba(255,255,255,0.06)'}`,
                      boxShadow: isPro ? '0 0 30px rgba(59,130,246,0.1)' : 'none',
                    }}
                  >
                    {p.tag && (
                      <div className="mb-2">
                        <span
                          className="text-[7px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                          style={{ background: 'rgba(59,130,246,0.2)', color: 'hsl(var(--primary))' }}
                        >
                          {p.tag}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 mb-2">
                      <div className={`p-1 rounded-lg ${isPro ? 'bg-primary/15' : 'bg-white/[0.04]'}`}>
                        <Icon className={`w-3.5 h-3.5 ${isPro ? 'text-primary' : 'text-muted-foreground'}`} />
                      </div>
                      <span className="text-xs font-bold text-foreground">{p.name}</span>
                    </div>
                    <div className="text-xl font-extrabold text-foreground tracking-tight mb-3">{p.price}<span className="text-[9px] text-muted-foreground font-normal">/mo</span></div>
                    <div className="space-y-1 mb-3">
                      {p.features.map((f, i) => (
                        <div key={i} className="flex items-center gap-1">
                          <Check className="w-2.5 h-2.5 text-gain/70 shrink-0" />
                          <span className="text-[8px] text-muted-foreground leading-tight">{f}</span>
                        </div>
                      ))}
                    </div>
                    {isCurrent ? (
                      <div className="w-full py-1.5 rounded-lg bg-white/[0.04] text-center text-[9px] font-semibold text-muted-foreground/60">
                        Current
                      </div>
                    ) : (
                      <button
                        className={`w-full py-1.5 rounded-lg text-[9px] font-bold transition-all active:scale-95
                          ${isPro
                            ? 'bg-primary text-primary-foreground shadow-[0_2px_12px_rgba(59,130,246,0.3)]'
                            : 'bg-white/[0.06] text-foreground hover:bg-white/[0.1]'
                          }`}
                      >
                        Upgrade
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ═══════════════════════════════════════════
              5. EARN CREDITS — WATCH AD
          ═══════════════════════════════════════════ */}
          {!planLimits.noAds && (
            <div className="mb-5">
              <h2 className="text-xs font-bold text-foreground mb-3 flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-primary" />
                Earn Credits
              </h2>
              <button
                onClick={handleWatchAd}
                disabled={adLoading || loading}
                className="w-full rounded-2xl p-4 flex items-center gap-3 transition-all duration-300 active:scale-[0.97] disabled:opacity-50"
                style={{
                  background: 'rgba(255,255,255,0.025)',
                  backdropFilter: 'blur(12px)',
                  border: '1px solid rgba(16,185,129,0.12)',
                }}
              >
                <div className="p-2.5 rounded-xl" style={{ background: 'rgba(16,185,129,0.1)' }}>
                  <Play className="w-5 h-5 text-gain" />
                </div>
                <div className="flex-1 text-left">
                  <div className="text-sm font-semibold text-foreground">Watch Ad</div>
                  <div className="text-[9px] text-muted-foreground/60">Max {planLimits.maxAdsPerDay} per day</div>
                </div>
                <div className="text-lg font-extrabold text-gain font-mono">+1</div>
              </button>
            </div>
          )}

          {/* ═══════════════════════════════════════════
              6. TOP-UP PACKS
          ═══════════════════════════════════════════ */}
          <div className="mb-6">
            <h2 className="text-xs font-bold text-foreground mb-3 flex items-center gap-1.5">
              <ShoppingCart className="w-4 h-4 text-primary" />
              Credit Packs
            </h2>
            <div className="flex gap-2.5">
              {[
                { credits: 25, price: '₹49' },
                { credits: 60, price: '₹99', best: true },
                { credits: 150, price: '₹199' },
              ].map((pack) => (
                <button
                  key={pack.credits}
                  className="flex-1 rounded-2xl p-3 flex flex-col items-center transition-all duration-300 active:scale-[0.95] hover:scale-[1.02] relative"
                  style={{
                    background: pack.best
                      ? 'linear-gradient(160deg, rgba(59,130,246,0.1) 0%, rgba(16,185,129,0.06) 100%)'
                      : 'rgba(255,255,255,0.025)',
                    backdropFilter: 'blur(12px)',
                    border: `1px solid ${pack.best ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.05)'}`,
                    boxShadow: pack.best ? '0 0 24px rgba(59,130,246,0.08)' : 'none',
                  }}
                >
                  {pack.best && (
                    <span className="absolute -top-2 text-[7px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'rgba(59,130,246,0.2)', color: 'hsl(var(--primary))' }}>
                      Best
                    </span>
                  )}
                  <span className="text-xl font-extrabold text-foreground mt-1">{pack.credits}</span>
                  <span className="text-[8px] text-muted-foreground/50 mb-1.5">credits</span>
                  <span className="text-[11px] font-bold text-primary">{pack.price}</span>
                </button>
              ))}
            </div>
            <p className="text-[8px] text-muted-foreground/30 text-center mt-2">Purchased credits never expire</p>
          </div>

          {/* ── Footer ── */}
          <p className="text-[8px] text-muted-foreground/25 text-center pb-4">
            Priority: Daily → Monthly → Purchased → Bonus
          </p>
        </div>
      </div>
    </DesktopLayout>
  );
}
