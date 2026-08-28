import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Coins, Flame, Gift, Gem, Loader2, Lock as LockIcon, Sparkles, Timer, Trophy, X, Zap } from "lucide-react";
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

/**
 * RewardJourney — premium 7-day progression rail.
 * Days 1-6 render as connected milestones, Day 7 as the "Grand Reward" card.
 * Pure presentation: claim logic stays with the caller via `onClaim`.
 */
export function RewardJourney({
  currentDayIndex,
  canClaimDaily,
  claimedDay,
  streak,
  onClaim,
  claiming = false,
}: {
  currentDayIndex: number;
  canClaimDaily: boolean;
  claimedDay?: number | null;
  streak: number;
  onClaim?: () => void;
  claiming?: boolean;
}) {
  const stateOf = (i: number) => {
    const isToday = i === currentDayIndex;
    const isCurrent = isToday && canClaimDaily && claimedDay !== i;
    const isDone = i < currentDayIndex || claimedDay === i || (isToday && !canClaimDaily);
    return { isCurrent, isDone, isLocked: !isCurrent && !isDone };
  };

  const grand = stateOf(6);
  const daysToGrand = Math.max(0, 6 - currentDayIndex);
  const fillPercent = Math.min(100, (currentDayIndex / 5) * 100);

  return (
    <div className="w-full">
      {/* Streak banner */}
      <div
        className="mb-4 flex items-center gap-3 rounded-2xl border px-3 py-2.5"
        style={{
          background: 'linear-gradient(120deg, hsl(var(--warning) / 0.14), hsl(var(--primary) / 0.10), transparent)',
          borderColor: 'hsl(var(--warning) / 0.26)',
        }}
      >
        <span
          className="reward-flame-pulse grid h-9 w-9 shrink-0 place-items-center rounded-xl"
          style={{ background: 'linear-gradient(135deg, hsl(var(--warning) / 0.30), hsl(var(--gain) / 0.16))' }}
        >
          <Flame className="h-4.5 w-4.5 text-warning" />
        </span>
        <div className="min-w-0 text-left">
          <p className="text-[13px] font-black leading-tight text-foreground">
            {Math.max(streak, 1)} Day Streak
          </p>
          <p className="truncate text-[10px] font-semibold text-muted-foreground">
            {daysToGrand > 0
              ? `${daysToGrand} ${daysToGrand === 1 ? 'reward' : 'rewards'} away from the Grand Reward`
              : 'Grand Reward unlocked — claim it!'}
          </p>
        </div>
      </div>

      {/* Days 1-6 rail */}
      <div className="relative">
        <div className="absolute left-[8%] right-[8%] top-[19px] h-[3px] rounded-full" style={{ background: 'hsl(var(--border) / 0.5)' }}>
          <div
            className="reward-rail-fill h-full rounded-full"
            style={{
              width: `${fillPercent}%`,
              background: 'linear-gradient(90deg, hsl(var(--gain)), hsl(var(--primary)))',
              boxShadow: '0 0 10px hsl(var(--gain) / 0.5)',
            }}
          />
        </div>

        <div className="relative flex items-start justify-between gap-1">
          {DAILY_REWARD_AMOUNTS.slice(0, 6).map((reward, i) => {
            const { isCurrent, isDone, isLocked } = stateOf(i);
            return (
              <button
                key={i}
                type="button"
                disabled={!isCurrent || claiming}
                onClick={isCurrent ? onClaim : undefined}
                className={cn(
                  'group flex min-w-0 flex-1 flex-col items-center gap-1.5 transition-transform',
                  isCurrent && 'active:scale-95',
                )}
              >
                <span className="relative grid place-items-center">
                  {isCurrent && (
                    <span
                      className="reward-halo-ring pointer-events-none absolute h-10 w-10 rounded-full"
                      style={{ background: 'radial-gradient(circle, hsl(var(--gain) / 0.55), transparent 70%)' }}
                    />
                  )}
                  <span
                    className={cn(
                      'relative grid h-10 w-10 place-items-center rounded-full border text-[11px] font-black transition-all duration-300',
                      isCurrent && 'reward-node-today scale-110',
                      isLocked && 'opacity-60',
                    )}
                    style={{
                      background: isDone
                        ? 'linear-gradient(150deg, hsl(var(--gain) / 0.34), hsl(var(--primary) / 0.18))'
                        : isCurrent
                          ? 'linear-gradient(150deg, hsl(var(--gain) / 0.42), hsl(var(--primary) / 0.28))'
                          : 'hsl(var(--muted) / 0.42)',
                      borderColor: isDone
                        ? 'hsl(var(--gain) / 0.5)'
                        : isCurrent
                          ? 'hsl(var(--gain) / 0.7)'
                          : 'hsl(var(--border) / 0.5)',
                      color: isLocked ? 'hsl(var(--muted-foreground))' : 'hsl(var(--foreground))',
                    }}
                  >
                    {claiming && isCurrent ? (
                      <Loader2 className="h-4 w-4 animate-spin text-gain" />
                    ) : isDone ? (
                      <Check className="reward-check-pop h-4 w-4 text-gain" />
                    ) : isCurrent ? (
                      <Zap className="h-4 w-4 text-gain" />
                    ) : (
                      <LockIcon className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                  </span>
                  {isCurrent && (
                    <span
                      className="absolute -top-2.5 whitespace-nowrap rounded-full border px-1.5 py-[1px] text-[7px] font-black uppercase tracking-wider text-gain"
                      style={{ background: 'hsl(var(--background))', borderColor: 'hsl(var(--gain) / 0.5)' }}
                    >
                      Today
                    </span>
                  )}
                </span>

                <span className={cn('text-[9px] font-black uppercase tracking-wide', isLocked ? 'text-muted-foreground/70' : 'text-foreground')}>
                  D{i + 1}
                </span>
                <span className={cn('flex items-center gap-0.5 text-[9px] font-bold', isLocked ? 'text-muted-foreground/60' : 'text-primary')}>
                  <Zap className="h-2.5 w-2.5" />
                  {reward}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Day 7 — Grand Reward */}
      <button
        type="button"
        disabled={!grand.isCurrent || claiming}
        onClick={grand.isCurrent ? onClaim : undefined}
        className={cn(
          'reward-grand relative mt-4 flex w-full items-center gap-3 overflow-hidden rounded-[20px] border px-3.5 py-3 text-left transition-all',
          grand.isCurrent ? 'reward-grand-active active:scale-[0.98]' : grand.isDone ? '' : 'reward-grand-locked',
        )}
      >
        <span className="reward-grand-shimmer pointer-events-none absolute inset-0" />
        <span
          className="relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl"
          style={{ background: 'linear-gradient(140deg, hsl(var(--warning) / 0.42), hsl(var(--gain) / 0.22))' }}
        >
          {grand.isDone ? <Check className="h-5 w-5 text-gain" /> : <Trophy className="h-5 w-5 text-warning" />}
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-[0.16em] text-warning">Day 7</span>
            <Sparkles className="h-3 w-3 text-warning" />
          </span>
          <span className="block text-[14px] font-black leading-tight text-foreground">Grand Reward</span>
          <span className="block text-[10px] font-semibold text-muted-foreground">
            {grand.isDone ? 'Claimed — cycle complete' : 'Keep the streak alive to unlock'}
          </span>
        </span>
        <span
          className="relative flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-black text-foreground"
          style={{ background: 'hsl(var(--background) / 0.4)', borderColor: 'hsl(var(--warning) / 0.36)' }}
        >
          <Zap className="h-3 w-3 text-warning" />
          {DAILY_REWARD_AMOUNTS[6]}
        </span>
      </button>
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
        const Icon = isBonus ? Trophy : isLocked ? Gift : isClaimed && !isCurrent ? Check : Zap;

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
          className="reward-popup relative w-full max-w-[400px] overflow-hidden rounded-[26px] border px-6 pb-6 pt-7 text-foreground backdrop-blur-xl"
          style={{
            background: 'linear-gradient(165deg, hsl(190 84% 62% / 0.10), hsl(var(--card) / 0.96)), hsl(var(--card))',
            borderColor: 'hsl(var(--primary) / 0.18)',
            boxShadow: '0 24px 60px hsl(var(--foreground) / 0.14)',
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

          {/* Full 7-day reward cards */}
          <div className="relative z-10 mt-5">
            <RewardStreakCards
              currentDayIndex={currentDayIndex}
              canClaimDaily={canClaimDaily && claimedDay !== currentDayIndex}
              claimedDay={claimedDay}
              layout="popup"
              compact
              onClaim={handleClaim}
              claiming={claiming}
            />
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
