import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { incrementUserCounter, type TrackingKey } from '@/lib/userLocalStorage';
import { useAuth } from '@/contexts/AuthContext';
import {
  XP_REWARDS,
  XPAction,
  getLevelFromXP,
  getTagForLevel,
  getXPProgress,
  getXPForNextLevel,
  getThresholdForLevel,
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
  xpInLevel: number;
  unlockedAchievements: string[];
}

export function useGamification() {
  const { user } = useAuth();
  const [state, setState] = useState<GamificationState>({
    xp: 0, level: 1, tag: 'Beginner', progress: 0, xpToNext: 50, xpInLevel: 0, unlockedAchievements: [],
  });
  const [loading, setLoading] = useState(true);
  const [celebration, setCelebration] = useState<CelebrationEvent | null>(null);
  const [xpGainEvent, setXPGainEvent] = useState<XPGainEvent | null>(null);
  const celebrationQueueRef = useRef<CelebrationEvent[]>([]);
  const fetchedRef = useRef(false);
  const fetchedForUserRef = useRef<string | null>(null);

  // Reset fetch state when user changes (sign-out / switch account / new device login)
  useEffect(() => {
    if (user?.id !== fetchedForUserRef.current) {
      fetchedRef.current = false;
      fetchedForUserRef.current = user?.id ?? null;
      setLoading(true);
      setState({ xp: 0, level: 1, tag: 'Beginner', progress: 0, xpToNext: 50, xpInLevel: 0, unlockedAchievements: [] });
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

      let xp = 0;
      let storedLevel = 1;
      let tag = 'Beginner';

      if (levelRes.data) {
        xp = levelRes.data.xp;
        storedLevel = levelRes.data.level;
        tag = levelRes.data.tag;
      } else {
        await supabase.from('user_levels').insert({ user_id: user.id, xp: 0, level: 1, tag: 'Beginner' });
      }

      const unlockedAchievements = (achieveRes.data || []).map((a: any) => a.achievement_id);
      const derivedLevel = getLevelFromXP(xp);
      const safeLevel = Math.max(1, Math.min(storedLevel, derivedLevel));
      const currentFloor = safeLevel <= 1 ? 0 : getThresholdForLevel(safeLevel - 1);
      const xpNeededThisLevel = getXPForNextLevel(safeLevel);
      const safeXpInLevel = Math.max(0, xp - currentFloor);

      setState({
        xp,
        level: safeLevel,
        tag: getTagForLevel(safeLevel),
        progress: getXPProgress(xp, safeLevel),
        xpToNext: xpNeededThisLevel,
        xpInLevel: Math.min(safeXpInLevel, xpNeededThisLevel),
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

  // Internal XP adder — uses server-side RPC for atomic, tamper-proof XP updates
  const addXPDirect = useCallback(async (amount: number) => {
    if (!user || amount <= 0) return;

    const { data: rawData, error } = await supabase.rpc('award_xp', {
      _user_id: user.id,
      _amount: amount,
    });

    const result = rawData as Record<string, unknown> | null;
    if (error || !result || result.error) {
      console.error('[Gamification] XP update failed:', error || result?.error);
      return;
    }

    const newXP = Number(result.xp);
    const newLevel = Number(result.level);
    const safeLevel = getLevelFromXP(newXP);
    const newTag = getTagForLevel(safeLevel);
    const prevLevel = Number(result.prev_level);

    const currentFloor = safeLevel <= 1 ? 0 : getThresholdForLevel(safeLevel - 1);
    const xpNeededThisLevel = getXPForNextLevel(safeLevel);
    const safeXpInLevel = Math.max(0, newXP - currentFloor);

    setState(prev => ({
      ...prev,
      xp: newXP, level: safeLevel, tag: newTag,
      progress: getXPProgress(newXP, safeLevel),
      xpToNext: xpNeededThisLevel,
      xpInLevel: Math.min(safeXpInLevel, xpNeededThisLevel),
    }));

    setXPGainEvent({ amount, timestamp: Date.now() });

    if (newLevel > prevLevel) {
      const milestone = getLevelMilestoneMessage(newLevel);
      setCelebration(prev => {
        const next = { type: 'level_up', level: newLevel, milestone } as CelebrationEvent;
        if (prev) {
          celebrationQueueRef.current.push(next);
          return prev;
        }
        return next;
      });
    }
  }, [user]);

  // Unlock achievement — use a ref for the unlocked list to avoid re-creating this callback on every unlock
  const unlockedRef = useRef(state.unlockedAchievements);
  unlockedRef.current = state.unlockedAchievements;

  const unlockAchievement = useCallback(async (achievementId: string) => {
    if (!user) return;
    if (unlockedRef.current.includes(achievementId)) return;

    const achievement = getAchievementById(achievementId);
    if (!achievement) return;

    setState(prev => ({
      ...prev,
      unlockedAchievements: [...prev.unlockedAchievements, achievementId],
    }));

    await supabase.from('user_achievements')
      .insert({ user_id: user.id, achievement_id: achievementId });

    await addXPDirect(achievement.xpReward);
    setCelebration(prev => {
      const next = { type: 'achievement', achievement } as CelebrationEvent;
      if (prev) {
        celebrationQueueRef.current.push(next);
        return prev;
      }
      return next;
    });
  }, [user, addXPDirect]);

  const trackFeatureUse = useCallback(async (key: TrackingKey) => {
    if (!user) return 0;
    const next = incrementUserCounter(user.id, key);
    const unlocks: Partial<Record<TrackingKey, [string, number][]>> = {
      watchlist_count: [['watchlist_5', 5], ['watchlist_15', 15]],
      drawing_uses: [['used_drawing', 1], ['drawings_10', 10]],
      indicator_uses: [['used_indicator', 1], ['indicators_5', 5]],
      sip_count: [['created_sip', 1], ['sip_3', 3]],
      strategy_uses: [['used_strategy', 1]],
      export_uses: [['used_export', 1]],
      price_alert_count: [['used_price_alert', 1], ['alerts_5', 5]],
      fullscreen_uses: [['used_fullscreen', 1]],
      explain_chart_uses: [['explain_chart', 1]],
      missions_completed: [['mission_complete_10', 10]],
    };
    for (const [achievementId, target] of unlocks[key] ?? []) {
      if (next >= target) await unlockAchievement(achievementId);
    }
    return next;
  }, [user, unlockAchievement]);

  // Map XP actions to localStorage tracking keys
  const ACTION_TO_TRACKING: Partial<Record<XPAction, TrackingKey>> = {
    AI_INSIGHT_USED: 'ai_insight_uses',
    BACKTEST_USED: 'backtest_uses',
    WATCHLIST_ADD: 'watchlist_count',
    USE_INDICATOR: 'indicator_uses',
    SAVE_STRATEGY: 'strategy_uses',
    VIEW_STOCK_DETAIL: 'stocks_viewed_count',
  };

  // Award XP with cap check
  const awardXP = useCallback(async (action: XPAction) => {
    if (!user) return;

    // Increment user-scoped tracking counter
    const trackingKey = ACTION_TO_TRACKING[action];
    if (trackingKey) {
      trackFeatureUse(trackingKey).catch(() => {});
    }

    const allowed = await checkAndIncrement(action);
    if (allowed) {
      const reward = XP_REWARDS[action];
      await addXPDirect(reward);
    }

    const result = await trackMissionAction(action);
    if (result.completedMission) {
      trackFeatureUse('missions_completed').catch(() => {});
      await addXPDirect(result.xp);
      setCelebration(prev => {
        const next = {
          type: 'mission_complete',
          missionTitle: result.completedMission.title,
          xpGained: result.xp,
        } as CelebrationEvent;
        if (prev) {
          celebrationQueueRef.current.push(next);
          return prev;
        }
        return next;
      });
    }
  }, [user, checkAndIncrement, addXPDirect, trackMissionAction, trackFeatureUse]);

  const dismissCelebration = useCallback(() => {
    setCelebration(celebrationQueueRef.current.shift() ?? null);
  }, []);
  const dismissXPGain = useCallback(() => setXPGainEvent(null), []);

  return {
    ...state,
    loading,
    celebration,
    xpGainEvent,
    streak,
    missions,
    awardXP,
    trackFeatureUse,
    unlockAchievement,
    dismissCelebration,
    dismissXPGain,
    allAchievements: ACHIEVEMENTS,
    refetchMissions,
  };
}
