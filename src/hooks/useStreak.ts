import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { getStreakXP } from '@/lib/gamificationEngine';

export interface StreakState {
  currentStreak: number;
  longestStreak: number;
  lastLoginDate: string;
  todayCheckedIn: boolean;
}

export function useStreak() {
  const { user } = useAuth();
  const [streak, setStreak] = useState<StreakState>({
    currentStreak: 0,
    longestStreak: 0,
    lastLoginDate: '',
    todayCheckedIn: false,
  });
  const [streakXPEarned, setStreakXPEarned] = useState(0);

  const checkIn = useCallback(async (): Promise<number> => {
    if (!user) return 0;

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

    const today = new Date().toISOString().split('T')[0];
    setStreak({ currentStreak, longestStreak, lastLoginDate: today, todayCheckedIn: true });

    if (alreadyCheckedIn) return 0;

    const xp = getStreakXP(currentStreak);
    setStreakXPEarned(xp);
    return xp;
  }, [user]);

  useEffect(() => {
    if (user) checkIn();
  }, [user, checkIn]);

  return { streak, streakXPEarned };
}
