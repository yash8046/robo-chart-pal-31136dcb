import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarCheck, Check, Coins, Flame, Gift, Gem, Loader2, Sparkles, Timer, Trophy, X, Zap } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import { useSubscription } from '@/hooks/useSubscription';
import { useRewardState, DAILY_REWARD_AMOUNTS } from '@/hooks/useRewardState';

import { useOnboardingStatus } from '@/hooks/useOnboardingStatus';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import AnimatedNumber from '@/components/AnimatedNumber';

const IS_NATIVE_APP = Capacitor.isNativePlatform();

export { DAILY_REWARD_AMOUNTS };

function formatLedgerDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(new Date(value));
}

/** Weekly progress timeline — 1─2─3─4─5─6─🏆, with the completed prefix glowing. */
export function WeeklyProgressTimeline({
  currentDayIndex,
  canClaimDaily,
  claimedDay,
}: {
  currentDayIndex: number;
  canClaimDaily: boolean;
  claimedDay?: number | null;
}) {
  return (
    <div className="flex items-center justify-between gap-1 px-0.5">
      {Array.from({ length: 7 }, (_, i) => {
        const isBonus = i === 6;
        const isCurrent = i === currentDayIndex && canClaimDaily && claimedDay !== i;
        const isDone = i < currentDayIndex || claimedDay === i || (i === currentDayIndex && !canClaimDaily);
        return (
          <div key={i} className="flex flex-1 items-center last:flex-initial">
            <div
              className={cn(
                'relative grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[9px] font-black transition-all',
                isBonus && 'h-7 w-7 text-[10px]',
                isCurrent && 'scale-110 text-primary-foreground',
                isDone && !isCurrent && 'text-primary-foreground reward-timeline-node-done',
                !isDone && !isCurrent && 'text-muted-foreground',
              )}
              style={{
                background: isCurrent
                  ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(190 84% 62%))'
                  : isDone
                    ? 'linear-gradient(135deg, hsl(var(--gain)), hsl(var(--primary) / 0.7))'
                    : 'hsl(var(--background) / 0.5)',
                borderColor: isCurrent
                  ? 'hsl(var(--primary) / 0.65)'
                  : isDone
                    ? 'hsl(var(--gain) / 0.5)'
                    : 'hsl(var(--border) / 0.5)',
              }}
            >
              {isBonus ? <Trophy className="h-3 w-3" /> : isDone && !isCurrent ? <Check className="h-3 w-3" /> : i + 1}
            </div>
            {i < 6 && (
              <div
                className="mx-0.5 h-[2px] flex-1 rounded-full transition-all"
                style={{
                  background: i < currentDayIndex
                    ? 'linear-gradient(90deg, hsl(var(--gain)), hsl(var(--primary) / 0.6))'
                    : 'hsl(var(--border) / 0.45)',
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function RewardStreakCards({
  currentDayIndex,
  canClaimDaily,
  claimedDay,
  compact = false,
  layout = 'scroll',
  onClaim,
  claiming = false,
}: {
  currentDayIndex: number;
  canClaimDaily: boolean;
  claimedDay?: number | null;
  compact?: boolean;
  layout?: 'scroll' | 'popup';
  onClaim?: () => void;
  claiming?: boolean;
}) {
  return (
    <div className={cn(
      layout === 'popup'
        ? 'grid grid-cols-4 gap-2.5'
        : 'flex gap-2 overflow-x-auto pb-1 scrollbar-none snap-x snap-mandatory',
      compact && layout !== 'popup' && 'gap-2'
    )}>
      {DAILY_REWARD_AMOUNTS.map((reward, i) => {
        const isToday = i === currentDayIndex;
        const isCurrent = isToday && canClaimDaily && claimedDay !== i;
        const isClaimed = i < currentDayIndex || claimedDay === i || (isToday && !canClaimDaily);
        const isLocked = i > currentDayIndex;
        const isBonus = i === 6;
        const Icon = isBonus ? Trophy : isLocked ? Gift : isClaimed && !isCurrent ? Check : i % 2 === 0 ? Zap : Gem;

        return (
          <button
            key={i}
            type="button"
            disabled={!isCurrent || claiming}
            onClick={isCurrent ? onClaim : undefined}
            className={cn(
              'reward-card relative isolate flex flex-col items-center justify-between overflow-hidden rounded-[20px] border transition-all duration-300 active:scale-95 snap-start',
              layout === 'popup'
                ? cn('min-h-[112px] px-2.5 py-3', isBonus && 'col-span-2 min-h-[116px]')
                : compact
                  ? 'min-h-[92px] min-w-[78px] px-2.5 py-3'
                  : 'min-h-[112px] min-w-[92px] px-2.5 py-3',
              isCurrent && 'reward-card-today',
              isClaimed && !isCurrent && 'reward-card-claimed',
              isLocked && 'reward-card-locked',
              isBonus && 'reward-card-bonus'
            )}
          >
            {isCurrent && <span className="absolute inset-0 -z-10 animate-reward-shimmer" />}
            {isCurrent && (
              <span
                className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 rounded-full border px-2 py-0.5 text-[8px] font-black uppercase tracking-wider text-primary-foreground reward-halo-float"
                style={{
                  background: 'linear-gradient(135deg, hsl(var(--gain)), hsl(var(--primary)))',
                  borderColor: 'hsl(var(--gain) / 0.6)',
                  boxShadow: '0 0 18px hsl(var(--gain) / 0.6)',
                }}
              >
                Today
              </span>
            )}
            {isBonus && (
              <span className="absolute right-1 top-1 rounded-full border px-1.5 py-0.5 text-[7px] font-black uppercase text-warning" style={{ background: 'hsl(var(--warning) / 0.14)', borderColor: 'hsl(var(--warning) / 0.32)' }}>
                Bonus
              </span>
            )}

            <span className={cn('font-black uppercase tracking-wide text-muted-foreground', compact ? 'text-[8px]' : 'text-[10px]')}>Day {i + 1}</span>

            <span className="relative">
              {isCurrent && (
                <span
                  className="reward-halo-ring pointer-events-none absolute inset-0 -z-10 rounded-full"
                  style={{ background: 'radial-gradient(circle, hsl(var(--gain) / 0.55), transparent 70%)' }}
                />
              )}
              <span
                className={cn('grid rounded-full place-items-center transition-transform duration-300', isCurrent && 'scale-110', compact ? 'h-8 w-8' : 'h-11 w-11')}
                style={{
                  background: isLocked
                    ? 'hsl(var(--muted) / 0.58)'
                    : isBonus
                      ? 'linear-gradient(135deg, hsl(var(--warning) / 0.34), hsl(var(--gain) / 0.20))'
                      : isCurrent
                        ? 'linear-gradient(135deg, hsl(var(--gain) / 0.32), hsl(var(--primary) / 0.22))'
                        : 'linear-gradient(135deg, hsl(var(--gain) / 0.24), hsl(var(--primary) / 0.18))',
                }}
              >
                <Icon className={cn(isClaimed && !isCurrent ? 'text-gain' : isBonus ? 'text-warning' : isLocked ? 'text-primary/60' : 'text-primary', compact ? 'h-4 w-4' : 'h-5 w-5', isCurrent && 'reward-halo-float')} />
              </span>
            </span>

            <span className={cn('flex items-center gap-0.5 font-black text-foreground', compact ? 'text-[11px]' : 'text-sm')}>
              <Zap className={cn('text-primary', compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5')} />
              {reward}
            </span>

            {layout === 'popup' && (
              <span className={cn('rounded-full px-2 py-0.5 text-[8px] font-black uppercase', isCurrent ? 'text-primary' : isClaimed ? 'text-gain' : 'text-muted-foreground')} style={{ background: 'hsl(var(--background) / 0.34)' }}>
                {isCurrent ? 'Today' : isClaimed ? 'Claimed' : 'Locked'}
              </span>
            )}

            {isCurrent && claiming && <Loader2 className="absolute -right-1 -top-1 h-4 w-4 animate-spin text-primary" />}
          </button>
        );
      })}
    </div>
  );
}


export function DailyRewardPopup() {
  const { user } = useAuth();
  const { fetchCredits, addCredits } = useCredits();
  const { loading, refetch } = useSubscription();
  // Single reward view model — same numbers as Profile, Sidebar, and Credits.
  const reward = useRewardState();
  const canClaimDaily = reward.canClaim;
  const currentDayIndex = reward.dayIndex;
  // Show the user's ACTUAL consecutive-day streak (uncapped), not the 1-7
  // reward-cycle slot. e.g. a 25-day streak reads "25 Day Streak" even though
  // the reward cards cycle every 7 days.
  const displayStreak = reward.canClaim ? reward.streak + 1 : Math.max(reward.streak, 1);

  const { needsOnboarding, loading: onboardingLoading } = useOnboardingStatus();
  const [open, setOpen] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [watchingAd, setWatchingAd] = useState(false);
  const [claimedDay, setClaimedDay] = useState<number | null>(null);
  const [spark, setSpark] = useState(false);

  const today = reward.nextClaimDate; // stable IST date key
  const seenKey = user ? `daily_reward_popup_seen:${user.id}:${today}` : '';


  useEffect(() => {
    if (!user || loading || onboardingLoading || needsOnboarding) return;
    const openRequestedReward = () => {
      try { sessionStorage.removeItem('daily_reward_open_requested'); } catch {}
      if (seenKey) localStorage.removeItem(seenKey);
      sessionStorage.removeItem('daily_reward_popup_dismissed_this_session');
      setOpen(true);
    };

    const hasRewardIntent = () => {
      const hash = window.location.hash || '';
      return sessionStorage.getItem('daily_reward_open_requested') === '1' || /dailyReward=1|daily_reward|claimDaily/i.test(hash);
    };

    const handleHashChange = () => { if (hasRewardIntent()) openRequestedReward(); };

    if (hasRewardIntent()) openRequestedReward();
    window.addEventListener('algo:open-daily-reward', openRequestedReward);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('algo:open-daily-reward', openRequestedReward);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [loading, seenKey, user, onboardingLoading, needsOnboarding]);

  useEffect(() => {
    if (!user || loading || onboardingLoading || needsOnboarding) return;
    if (!canClaimDaily) return;

    // Always show the popup on every app launch when the user can still
    // claim today's reward. We intentionally ignore previous
    // "dismissed-this-session" / "seen-today" flags so users don't forget.
    const tryOpen = () => {
      setOpen(true);
      return true;
    };
    const timer = window.setTimeout(() => {
      if (tryOpen()) return;
      const interval = window.setInterval(() => {
        if (tryOpen()) window.clearInterval(interval);
      }, 1000);
      window.setTimeout(() => window.clearInterval(interval), 5 * 60_000);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [canClaimDaily, loading, user, onboardingLoading, needsOnboarding]);

  // Block dismissing the popup while today's reward is still unclaimed.
  const canDismiss = !canClaimDaily || claimedDay === currentDayIndex;

  const close = useCallback(() => {
    if (!canDismiss) return;
    setOpen(false);
  }, [canDismiss]);

  const handleClaim = useCallback(async () => {
    if (claiming) return;
    if (!canClaimDaily || claimedDay === currentDayIndex) return;
    setClaiming(true);

    const optimisticAmount = DAILY_REWARD_AMOUNTS[currentDayIndex];

    try {
      const { data, error } = await supabase.functions.invoke('claim-daily-credits');
      if (error || (data?.error && !data?.claimed)) {
        const reason =
          (data?.error as string | undefined) ||
          (error as any)?.message ||
          'Could not claim credits. Try again later.';
        console.error('[daily-reward] claim failed', { error, data });
        toast.error(reason);
        return;
      }

      // Only NOW mark the day as claimed — after server confirms.
      setClaimedDay(currentDayIndex);
      setSpark(true);
      if (seenKey) localStorage.setItem(seenKey, '1');
      if (!data?.claimed) {
        toast.success(`Claimed ${data?.added ?? optimisticAmount} credits!`);
      }
      Promise.all([fetchCredits(), refetch()]).catch(() => {});
      window.setTimeout(() => setSpark(false), 1800);
      window.setTimeout(close, 1600);
    } catch (err) {
      console.error('[daily-reward] claim threw', err);
      toast.error('Could not claim credits. Try again later.');
    } finally {
      setClaiming(false);
    }
  }, [claiming, canClaimDaily, claimedDay, close, currentDayIndex, fetchCredits, refetch, seenKey]);


  const handleWatchAd = useCallback(async () => {
    if (watchingAd) return;
    if (!IS_NATIVE_APP) {
      toast.info('Rewarded ads are only available in the mobile app.');
      return;
    }
    setWatchingAd(true);
    try {
      const { showRewardedAd } = await import('@/lib/adService');
      const result = await showRewardedAd('Earn Credits');
      if (!result.granted || !result.adShown) {
        toast.error('Ad not ready yet. Please try again in a moment.');
        return;
      }
      const ok = await addCredits(1, 'ad_reward');
      if (ok) {
        toast.success('Earned 1 credit!');
        setSpark(true);
        window.setTimeout(() => setSpark(false), 1500);
      } else {
        toast.error('Could not add reward. Try again.');
      }
    } catch {
      toast.error('Something went wrong.');
    } finally {
      setWatchingAd(false);
    }
  }, [addCredits, watchingAd]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9000] overflow-hidden safe-area-top safe-area-bottom" style={{ pointerEvents: 'auto' }}>
      <div
        className="absolute inset-0 bg-background/95 backdrop-blur-xl"
        style={{ zIndex: 1 }}
        onClick={canDismiss ? close : undefined}
      />
      <div className="relative flex min-h-full items-center justify-center px-4 py-6" style={{ zIndex: 2, pointerEvents: 'none' }}>
        {spark && <div className="pointer-events-none absolute inset-0 reward-confetti" />}
        <section
          className="reward-popup relative w-full max-w-[430px] overflow-hidden rounded-[28px] border p-5 text-foreground"
          style={{
            background: 'linear-gradient(160deg, hsl(var(--gain) / 0.22), hsl(var(--primary) / 0.18) 38%, hsl(190 90% 72% / 0.24) 72%, hsl(var(--card) / 0.94)), hsl(var(--card))',
            borderColor: 'hsl(var(--primary) / 0.28)',
            boxShadow: '0 22px 56px hsl(var(--foreground) / 0.16), inset 0 1px 0 hsl(var(--background) / 0.55)',
            pointerEvents: 'auto',
          }}
          onClick={(event) => event.stopPropagation()}
        >
          {canDismiss && (
            <button
              type="button"
              onClick={close}
              className="absolute right-4 top-4 z-20 grid h-9 w-9 place-items-center rounded-full border text-muted-foreground active:scale-95"
              style={{ background: 'hsl(var(--card) / 0.68)', borderColor: 'hsl(var(--border) / 0.48)' }}
              aria-label="Close daily rewards"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          <div className="pointer-events-none absolute -right-24 -top-24 h-48 w-48 rounded-full blur-3xl" style={{ background: 'hsl(190 90% 70% / 0.20)' }} />

          <div className="relative z-10 pt-1 text-center">
            <h2 className="text-[22px] font-bold leading-none tracking-tight text-foreground">Daily Rewards</h2>
            <p className="mt-2 text-[12px] font-medium text-muted-foreground">
              Day {currentDayIndex + 1} of 7 · {displayStreak} day streak
            </p>
          </div>

          {/* Minimal milestone bridge — the current day hovers above the line. */}
          <div className="relative z-10 mt-7 px-1 pb-1 pt-6">
            <div className="flex items-end justify-between">
              {DAILY_REWARD_AMOUNTS.map((reward, i) => {
                const isToday = i === currentDayIndex;
                const isCurrent = isToday && canClaimDaily && claimedDay !== i;
                const isDone = i < currentDayIndex || claimedDay === i || (isToday && !canClaimDaily);
                return (
                  <div key={i} className="flex flex-1 items-center last:flex-initial">
                    <div className="relative flex flex-col items-center">
                      <div
                        className={cn(
                          'grid place-items-center rounded-full border text-[10px] font-semibold transition-all duration-300',
                          isCurrent
                            ? 'h-9 w-9 -translate-y-2 text-primary-foreground'
                            : 'h-6 w-6',
                          isDone && !isCurrent && 'text-gain',
                          !isDone && !isCurrent && 'text-muted-foreground/70',
                        )}
                        style={{
                          background: isCurrent
                            ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(190 84% 62%))'
                            : isDone
                              ? 'hsl(var(--gain) / 0.12)'
                              : 'hsl(var(--background) / 0.35)',
                          borderColor: isCurrent
                            ? 'hsl(190 84% 62% / 0.85)'
                            : isDone
                              ? 'hsl(var(--gain) / 0.35)'
                              : 'hsl(var(--border) / 0.4)',
                          boxShadow: isCurrent ? '0 8px 22px hsl(var(--primary) / 0.38)' : undefined,
                        }}
                      >
                        {isDone && !isCurrent ? <Check className="h-3 w-3" /> : i + 1}
                      </div>
                      <span
                        className={cn(
                          'mt-1.5 text-[9px] font-semibold tabular-nums transition-colors',
                          isCurrent ? '-translate-y-1 text-primary' : isDone ? 'text-gain/70' : 'text-muted-foreground/50',
                        )}
                      >
                        {reward}
                      </span>
                    </div>
                    {i < 6 && (
                      <div
                        className="mx-1 h-px flex-1 self-start rounded-full"
                        style={{
                          marginTop: '12px',
                          background: i < currentDayIndex ? 'hsl(var(--gain) / 0.45)' : 'hsl(var(--border) / 0.4)',
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="relative z-10 mt-6">
            <button
              type="button"
              onClick={handleClaim}
              disabled={!canClaimDaily || claiming || claimedDay === currentDayIndex}
              className={cn(
                'reward-claim-button relative flex min-h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-[18px] px-5 text-base font-bold text-primary-foreground transition-all active:scale-[0.98] disabled:opacity-90',
                claimedDay === currentDayIndex && 'morphed',
              )}
            >
              {/* Coin burst + fly-up on successful claim */}
              {spark && claimedDay === currentDayIndex && (
                <>
                  <span className="reward-coin-burst pointer-events-none absolute inset-0">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <span
                        key={i}
                        style={{
                          transform: `translate(-50%, -50%) rotate(${i * 45}deg) translateY(-24px)`,
                          animationDelay: `${i * 45}ms`,
                        }}
                      />
                    ))}
                  </span>
                  <span className="reward-credit-fly pointer-events-none absolute -translate-x-1/2 text-lg font-black text-gain">
                    +{DAILY_REWARD_AMOUNTS[currentDayIndex]} Credits
                  </span>
                </>
              )}

              {claiming ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : claimedDay === currentDayIndex ? (
                <Check className="h-5 w-5" />
              ) : canClaimDaily ? (
                <Zap className="h-5 w-5" />
              ) : (
                <Timer className="h-5 w-5" />
              )}
              {claiming
                ? 'Claiming…'
                : claimedDay === currentDayIndex
                  ? 'Claimed!'
                  : canClaimDaily
                    ? `Claim +${DAILY_REWARD_AMOUNTS[currentDayIndex]} Credits`
                    : 'Next reward tomorrow'}
            </button>
          </div>


          {IS_NATIVE_APP && (
            <button
              type="button"
              onClick={handleWatchAd}
              disabled={watchingAd}
              className="relative z-10 mt-3 flex min-h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-[16px] border px-5 text-sm font-black text-foreground transition-all active:scale-[0.98] disabled:opacity-60"
              style={{
                background: 'linear-gradient(135deg, hsl(var(--warning) / 0.18), hsl(var(--primary) / 0.12))',
                borderColor: 'hsl(var(--warning) / 0.32)',
              }}
            >
              {watchingAd ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-warning" />}
              {watchingAd ? 'Loading ad…' : 'Watch Ad · +1 Credit'}
            </button>
          )}
        </section>
      </div>
    </div>,
    document.body
  );
}


export function CreditsHeaderTotal({ totalCredits, loading, planLabel }: { totalCredits: number; loading: boolean; planLabel: string }) {
  return (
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
            {planLabel}
          </div>
          <div className="flex items-end gap-2">
            <span className="text-6xl font-black leading-none tracking-normal text-foreground">
              {loading ? '—' : <AnimatedNumber value={totalCredits} duration={650} format={(v) => String(Math.round(v))} />}
            </span>
            <Zap className="mb-2 h-8 w-8 text-primary" />
          </div>
          <p className="mt-2 text-sm font-black text-muted-foreground">Total Credits</p>
        </div>
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[22px]" style={{ background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(190 84% 62%))' }}>
          <Coins className="h-8 w-8 text-primary-foreground" />
        </span>
      </div>
    </div>
  );
}

export function RewardCountdownPill({ countdown, canClaimDaily }: { countdown: string; canClaimDaily: boolean }) {
  // Split the countdown into HH:MM and :SS so the seconds can subtly pulse.
  const [hhmm, ss] = (() => {
    const parts = countdown.split(':');
    if (parts.length === 3) return [`${parts[0]}:${parts[1]}`, parts[2]] as const;
    return [countdown, ''] as const;
  })();

  return (
    <div
      className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-black text-foreground"
      style={{
        background: 'linear-gradient(135deg, hsl(var(--card) / 0.72), hsl(var(--primary) / 0.10))',
        borderColor: 'hsl(var(--primary) / 0.28)',
        boxShadow: '0 0 18px hsl(var(--primary) / 0.12)',
      }}
    >
      {canClaimDaily ? <Zap className="h-3.5 w-3.5 text-primary" /> : <Timer className="h-3.5 w-3.5 text-primary" />}
      {canClaimDaily ? (
        <span>Ready now</span>
      ) : (
        <span className="flex items-baseline gap-1">
          <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Next</span>
          <span className="font-mono tabular-nums text-[12px] text-foreground">{hhmm}</span>
          {ss && (
            <span className="font-mono tabular-nums text-[12px] text-primary animate-pulse">:{ss}</span>
          )}
        </span>
      )}
    </div>
  );
}
