import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import {
  XP_REWARDS,
  XPAction,
  getLevelFromXP,
  getTagForLevel,
  getXPProgress,
  getXPForNextLevel,
  getAchievementById,
  getLevelMilestoneMessage,
  Achievement,
  ACHIEVEMENTS,
} from '@/lib/gamificationEngine';
import { useStreak } from '@/hooks/useStreak';
import { useDailyMissions } from '@/hooks/useDailyMissions';
import { useDailyXPCap } from '@/hooks/useDailyXPCap';

export interface CelebrationEvent {
  type: 'level_up' | 'achievement' | 'mission_complete';
  level?: number;
  milestone?: string | null;
  achievement?: Achievement;
  missionTitle?: string;
  xpGained?: number;
}

export interface XPGainEvent {
  amount: number;
  timestamp: number;
}

export interface GamificationState {
  xp: number;
  level: number;
  tag: string;
  progress: number;
  xpToNext: number;
  unlockedAchievements: string[];
}

export function useGamification() {
  const { user } = useAuth();
  const [state, setState] = useState<GamificationState>({
    xp: 0, level: 1, tag: 'Beginner', progress: 0, xpToNext: 50, unlockedAchievements: [],
  });
  const [loading, setLoading] = useState(true);
  const [celebration, setCelebration] = useState<CelebrationEvent | null>(null);
  const [xpGainEvent, setXPGainEvent] = useState<XPGainEvent | null>(null);
  const fetchedRef = useRef(false);
  const fetchedForUserRef = useRef<string | null>(null);

  // Reset fetch state when user changes (sign-out / switch account / new device login)
  useEffect(() => {
    if (user?.id !== fetchedForUserRef.current) {
      fetchedRef.current = false;
      fetchedForUserRef.current = user?.id ?? null;
      setLoading(true);
      setState({ xp: 0, level: 1, tag: 'Beginner', progress: 0, xpToNext: 50, unlockedAchievements: [] });
    }
  }, [user?.id]);

  const { streak, streakXPEarned } = useStreak();
  const { missions, trackAction: trackMissionAction, refetch: refetchMissions } = useDailyMissions();
  const { checkAndIncrement } = useDailyXPCap();

  // Fetch user level + achievements
  const fetchState = useCallback(async () => {
    if (!user) return;
    try {
      const [levelRes, achieveRes] = await Promise.all([
        supabase.from('user_levels').select('*').eq('user_id', user.id).single(),
        supabase.from('user_achievements').select('achievement_id').eq('user_id', user.id),
      ]);

      let xp = 0, level = 1, tag = 'Beginner';

      if (levelRes.data) {
        xp = levelRes.data.xp;
        level = levelRes.data.level;
        tag = levelRes.data.tag;
      } else {
        await supabase.from('user_levels').insert({ user_id: user.id, xp: 0, level: 1, tag: 'Beginner' });
      }

      const unlockedAchievements = (achieveRes.data || []).map((a: any) => a.achievement_id);

      setState({
        xp, level, tag,
        progress: getXPProgress(xp, level),
        xpToNext: getXPForNextLevel(level),
        unlockedAchievements,
      });
    } catch (e) {
      console.error('[Gamification] fetch error:', e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Award streak XP once on login — only AFTER initial fetch completes
  const streakXPAwardedRef = useRef(false);
  useEffect(() => {
    if (
      streakXPEarned > 0 &&
      user &&
      !loading &&
      fetchedRef.current &&
      !streakXPAwardedRef.current
    ) {
      streakXPAwardedRef.current = true;
      addXPDirect(streakXPEarned);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streakXPEarned, loading]);

  useEffect(() => {
    if (user && !fetchedRef.current) {
      fetchedRef.current = true;
      fetchState();
    }
  }, [user, fetchState]);

  // Internal XP adder (no cap check) — reads latest XP from DB to avoid races/overwrites across devices
  const addXPDirect = useCallback(async (amount: number) => {
    if (!user || amount <= 0) return;

    // ATOMIC: Re-fetch the latest XP from DB right before writing.
    // Prevents stale-state overwrites when multiple effects fire in parallel
    // (e.g. streak XP firing before fetchState resolves on a new device).
    const { data: latest } = await supabase
      .from('user_levels')
      .select('xp, level')
      .eq('user_id', user.id)
      .single();

    const currentXP = latest?.xp ?? 0;
    const prevLevel = latest?.level ?? 1;
    const newXP = currentXP + amount;
    const newLevel = getLevelFromXP(newXP);
    const newTag = getTagForLevel(newLevel);

    const { error: updErr } = await supabase.from('user_levels')
      .update({ xp: newXP, level: newLevel, tag: newTag, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    if (updErr) {
      console.error('[Gamification] XP update failed:', updErr);
      return;
    }

    setState(prev => ({
      ...prev,
      xp: newXP, level: newLevel, tag: newTag,
      progress: getXPProgress(newXP, newLevel),
      xpToNext: getXPForNextLevel(newLevel),
    }));

    setXPGainEvent({ amount, timestamp: Date.now() });

    if (newLevel > prevLevel) {
      const milestone = getLevelMilestoneMessage(newLevel);
      setCelebration({ type: 'level_up', level: newLevel, milestone });
    }
  }, [user]);

  // Award XP with cap check
  const awardXP = useCallback(async (action: XPAction) => {
    if (!user) return;

    const allowed = await checkAndIncrement(action);
    if (allowed) {
      const reward = XP_REWARDS[action];
      await addXPDirect(reward);
    }

    const result = await trackMissionAction(action);
    if (result.completedMission) {
      await addXPDirect(result.xp);
      setCelebration({
        type: 'mission_complete',
        missionTitle: result.completedMission.title,
        xpGained: result.xp,
      });
    }
  }, [user, checkAndIncrement, addXPDirect, trackMissionAction]);

  // Unlock achievement
  const unlockAchievement = useCallback(async (achievementId: string) => {
    if (!user) return;
    if (state.unlockedAchievements.includes(achievementId)) return;

    const achievement = getAchievementById(achievementId);
    if (!achievement) return;

    setState(prev => ({
      ...prev,
      unlockedAchievements: [...prev.unlockedAchievements, achievementId],
    }));

    await supabase.from('user_achievements')
      .insert({ user_id: user.id, achievement_id: achievementId });

    await addXPDirect(achievement.xpReward);
    setCelebration({ type: 'achievement', achievement });
  }, [user, state.unlockedAchievements, addXPDirect]);

  const dismissCelebration = useCallback(() => setCelebration(null), []);
  const dismissXPGain = useCallback(() => setXPGainEvent(null), []);

  return {
    ...state,
    loading,
    celebration,
    xpGainEvent,
    streak,
    missions,
    awardXP,
    unlockAchievement,
    dismissCelebration,
    dismissXPGain,
    allAchievements: ACHIEVEMENTS,
    refetchMissions,
  };
}
