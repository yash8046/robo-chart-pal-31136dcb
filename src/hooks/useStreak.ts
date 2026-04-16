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

    const today = new Date().toISOString().split('T')[0];

    // Fetch current streak
    const { data } = await supabase
      .from('user_streaks')
      .select('*')
      .eq('user_id', user.id)
      .single();

    if (!data) {
      // First ever login — create streak
      await supabase.from('user_streaks').insert({
        user_id: user.id,
        current_streak: 1,
        longest_streak: 1,
        last_login_date: today,
      });
      const xp = getStreakXP(1);
      setStreak({ currentStreak: 1, longestStreak: 1, lastLoginDate: today, todayCheckedIn: true });
      setStreakXPEarned(xp);
      return xp;
    }

    const lastDate = data.last_login_date;
    if (lastDate === today) {
      // Already checked in today
      setStreak({
        currentStreak: data.current_streak,
        longestStreak: data.longest_streak,
        lastLoginDate: lastDate,
        todayCheckedIn: true,
      });
      return 0;
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split('T')[0];

    let newStreak: number;
    if (lastDate === yesterdayStr) {
      newStreak = data.current_streak + 1;
    } else {
      newStreak = 1; // Reset
    }

    const newLongest = Math.max(data.longest_streak, newStreak);
    const xp = getStreakXP(newStreak);

    await supabase.from('user_streaks')
      .update({
        current_streak: newStreak,
        longest_streak: newLongest,
        last_login_date: today,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    setStreak({ currentStreak: newStreak, longestStreak: newLongest, lastLoginDate: today, todayCheckedIn: true });
    setStreakXPEarned(xp);
    return xp;
  }, [user]);

  useEffect(() => {
    if (user) checkIn();
  }, [user, checkIn]);

  return { streak, streakXPEarned };
}
