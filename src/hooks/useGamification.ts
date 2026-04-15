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

export interface CelebrationEvent {
  type: 'level_up' | 'achievement';
  level?: number;
  milestone?: string | null;
  achievement?: Achievement;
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
  const fetchedRef = useRef(false);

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
        // Create if missing (existing users)
        await supabase.from('user_levels').insert({ user_id: user.id, xp: 0, level: 1, tag: 'Beginner' });
      }

      const unlockedAchievements = (achieveRes.data || []).map((a: any) => a.achievement_id);

      setState({
        xp,
        level,
        tag,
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

  useEffect(() => {
    if (user && !fetchedRef.current) {
      fetchedRef.current = true;
      fetchState();
    }
  }, [user, fetchState]);

  // Award XP and check level-up
  const awardXP = useCallback(async (action: XPAction) => {
    if (!user) return;
    const reward = XP_REWARDS[action];
    const newXP = state.xp + reward;
    const newLevel = getLevelFromXP(newXP);
    const newTag = getTagForLevel(newLevel);

    // Optimistic update
    setState(prev => ({
      ...prev,
      xp: newXP,
      level: newLevel,
      tag: newTag,
      progress: getXPProgress(newXP, newLevel),
      xpToNext: getXPForNextLevel(newLevel),
    }));

    // Save to DB
    await supabase.from('user_levels')
      .update({ xp: newXP, level: newLevel, tag: newTag, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    // Check level-up
    if (newLevel > state.level) {
      const milestone = getLevelMilestoneMessage(newLevel);
      setCelebration({ type: 'level_up', level: newLevel, milestone });
    }
  }, [user, state.xp, state.level]);

  // Unlock achievement
  const unlockAchievement = useCallback(async (achievementId: string) => {
    if (!user) return;
    if (state.unlockedAchievements.includes(achievementId)) return;

    const achievement = getAchievementById(achievementId);
    if (!achievement) return;

    // Optimistic update
    setState(prev => ({
      ...prev,
      unlockedAchievements: [...prev.unlockedAchievements, achievementId],
    }));

    // Save to DB
    await supabase.from('user_achievements')
      .insert({ user_id: user.id, achievement_id: achievementId });

    // Award achievement XP
    const newXP = state.xp + achievement.xpReward;
    const newLevel = getLevelFromXP(newXP);
    const newTag = getTagForLevel(newLevel);
    setState(prev => ({
      ...prev,
      xp: newXP,
      level: newLevel,
      tag: newTag,
      progress: getXPProgress(newXP, newLevel),
      xpToNext: getXPForNextLevel(newLevel),
    }));
    await supabase.from('user_levels')
      .update({ xp: newXP, level: newLevel, tag: newTag, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    setCelebration({ type: 'achievement', achievement });
  }, [user, state.unlockedAchievements, state.xp]);

  const dismissCelebration = useCallback(() => setCelebration(null), []);

  return {
    ...state,
    loading,
    celebration,
    awardXP,
    unlockAchievement,
    dismissCelebration,
    allAchievements: ACHIEVEMENTS,
  };
}
