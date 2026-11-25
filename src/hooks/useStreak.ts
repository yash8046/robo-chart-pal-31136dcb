import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { getStreakXP } from '@/lib/gamificationEngine';
import { istDate, nextStreak, updateProgress } from '@/lib/deviceProgress';
import { seedProgressFromCloud } from '@/lib/deviceProgressSeed';

export type SyncMode = 'loading' | 'local' | 'cloud';

export interface StreakState {
  currentStreak: number;
  longestStreak: number;
  lastLoginDate: string;
  todayCheckedIn: boolean;
}

export function useStreak(mode: SyncMode = 'cloud') {
  const { user } = useAuth();
  const [streak, setStreak] = useState<StreakState>({
    currentStreak: 0,
    longestStreak: 0,
    lastLoginDate: '',
    todayCheckedIn: false,
  });
  const [streakXPEarned, setStreakXPEarned] = useState(0);

  const checkIn = useCallback(async (): Promise<number> => {
    if (!user || mode === 'loading') return 0;
    const today = istDate();

    if (mode === 'local') {
      // Free plan: streak is kept on this device only.
      await seedProgressFromCloud(user.id);
      let already = false;
      const p = updateProgress(user.id, (prev) => {
        const r = nextStreak(prev.streak, today);
        already = r.alreadyCheckedIn;
        return { ...prev, streak: r.streak };
      });
      setStreak({ currentStreak: p.streak.current, longestStreak: p.streak.longest, lastLoginDate: today, todayCheckedIn: true });
      if (already) return 0;
      const xp = getStreakXP(p.streak.current);
      setStreakXPEarned(xp);
      return xp;
    }

    const { data: rawData, error } = await supabase.rpc('check_in_streak', {
      _user_id: user.id,
    });

    if (error) {
      console.error('[Streak] check_in_streak RPC failed:', error);
      return 0;
    }

    const result = rawData as Record<string, unknown> | null;
    if (!result || result.error) {
      console.error('[Streak] check_in_streak error:', result?.error);
      return 0;
    }

    const currentStreak = Number(result.current_streak);
    const longestStreak = Number(result.longest_streak);
    const alreadyCheckedIn = Boolean(result.already_checked_in);

    // Mirror on the device so a lapsed plan continues from here.
    updateProgress(user.id, (prev) => ({
      ...prev,
      streak: { current: currentStreak, longest: Math.max(longestStreak, prev.streak.longest), last: today },
    }));
    setStreak({ currentStreak, longestStreak, lastLoginDate: today, todayCheckedIn: true });

    if (alreadyCheckedIn) return 0;

    const xp = getStreakXP(currentStreak);
    setStreakXPEarned(xp);
    return xp;
  }, [user, mode]);

  useEffect(() => {
    if (user && mode !== 'loading') checkIn();
  }, [user, mode, checkIn]);

  return { streak, streakXPEarned };
}
