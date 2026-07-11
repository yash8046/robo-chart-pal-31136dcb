/**
 * useRewardState — THE ONLY hook any UI should use to display daily-reward
 * state. Every field is derived once from the shared `useSubscription`
 * singleton store so Profile, Sidebar, Credits page, and the Reward popup can
 * never disagree.
 *
 * DO NOT read `subscription.daily_reward_streak`, `last_daily_claim`, or call
 * the day-index helpers directly in components. Consume this hook instead.
 */
import { useMemo } from 'react';
import { useSubscription } from '@/hooks/useSubscription';

export const DAILY_REWARD_AMOUNTS = [1, 1, 2, 2, 2, 3, 5] as const;

export interface RewardState {
  /** Loading state from the shared subscription store. */
  loading: boolean;
  /** Consecutive daily CLAIMS. Same value everywhere. */
  streak: number;
  /** 0-based index into the 7-day cycle for the card that represents "today". */
  dayIndex: number;
  /** 1-based day number for display ("Day 3"). */
  dayNumber: number;
  /** Credits the user will receive for today's claim slot. */
  rewardAmount: number;
  /** True when today's reward is still unclaimed. */
  canClaim: boolean;
  /** True when today's reward has been claimed. */
  isClaimedToday: boolean;
  /** ISO date string (IST) of the last successful claim. */
  lastClaimDate: string | null;
  /** ISO date string (IST) of the next claim window (tomorrow when claimed today). */
  nextClaimDate: string;
}

function istTodayISO(): string {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function istYesterdayISO(): string {
  const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function istTomorrowISO(): string {
  const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function useRewardState(): RewardState {
  const { subscription, loading, canClaimDaily } = useSubscription();

  return useMemo<RewardState>(() => {
    const rawStreak = Math.max(0, Number(subscription?.daily_reward_streak ?? 0));
    const lastClaimDate = (subscription?.last_daily_claim as string | null | undefined) ?? null;
    const today = istTodayISO();
    const yesterday = istYesterdayISO();
    const isClaimedToday = !!lastClaimDate && lastClaimDate >= today;
    // If the user missed a day (last claim is older than yesterday), the streak
    // is effectively broken. The server resets it on the next claim, but the UI
    // must reflect the broken streak immediately so we don't mislead users
    // with e.g. "4 Day Streak" when they actually skipped day 4.
    const streakBroken = !!lastClaimDate && !isClaimedToday && lastClaimDate < yesterday;
    const streak = streakBroken ? 0 : rawStreak;
    // Derivation is IDENTICAL to the legacy getRewardDayIndexFromStreak helper
    // and lives in exactly one place from now on.
    const dayIndex = canClaimDaily
      ? streak % 7                       // next slot to claim
      : (streak === 0 ? 0 : (streak - 1) % 7); // slot just claimed
    const dayNumber = dayIndex + 1;
    const rewardAmount = DAILY_REWARD_AMOUNTS[dayIndex];
    const nextClaimDate = isClaimedToday ? istTomorrowISO() : today;

    return {
      loading,
      streak,
      dayIndex,
      dayNumber,
      rewardAmount,
      canClaim: canClaimDaily,
      isClaimedToday,
      lastClaimDate,
      nextClaimDate,
    };
  }, [subscription, loading, canClaimDaily]);
}
