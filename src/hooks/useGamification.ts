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
import { useSubscription } from '@/hooks/useSubscription';
import { addDeviceAchievement, readDeviceAchievements, removeDeviceAchievements, syncsAchievements } from '@/lib/deviceAchievements';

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
  const [trackingVersion, setTrackingVersion] = useState(0);
  const celebrationQueueRef = useRef<CelebrationEvent[]>([]);
  const fetchedRef = useRef(false);
  const fetchedForUserRef = useRef<string | null>(null);

  // Reset fetch state when user changes (sign-out / switch account / new device login)
  useEffect(() => {
    if (user?.id !== fetchedForUserRef.current) {
      fetchedRef.current = false;
      fetchedForUserRef.current = user?.id ?? null;
      setLoading(true);
      setTrackingVersion(0);
      setState({ xp: 0, level: 1, tag: 'Beginner', progress: 0, xpToNext: 50, xpInLevel: 0, unlockedAchievements: [] });
      // Pull tracking counters down from cloud — survives reinstall / new device.
      if (user?.id) {
        import('@/lib/userLocalStorage').then(({ hydrateUserCountersFromCloud }) =>
          hydrateUserCountersFromCloud(user.id).then(() => setTrackingVersion(v => v + 1))
        );
      }
    }
  }, [user?.id]);

  // Bump trackingVersion when cloud hydration completes so memoized stats refresh.
  useEffect(() => {
    const onHydrated = () => setTrackingVersion(v => v + 1);
    window.addEventListener('user-counters-hydrated', onHydrated);
    return () => window.removeEventListener('user-counters-hydrated', onHydrated);
  }, []);

  const { streak, streakXPEarned } = useStreak();
  const { missions, trackAction: trackMissionAction, refetch: refetchMissions, bonusAwarded } = useDailyMissions();
  const { checkAndIncrement } = useDailyXPCap();
  const { plan, loading: planLoading } = useSubscription();
  const isPaid = !planLoading && syncsAchievements(plan);
  const isPaidRef = useRef(isPaid);
  isPaidRef.current = isPaid;

  const serverAchievementsRef = useRef<Set<string>>(new Set());

  // Fetch user level + achievements
  const fetchState = useCallback(async () => {
    if (!user) return false;
    try {
      const [levelRes, achieveRes] = await Promise.all([
        supabase.from('user_levels').select('*').eq('user_id', user.id).single(),
        supabase.from('user_achievements').select('achievement_id').eq('user_id', user.id),
      ]);

      // Treat real network errors as failures so we can retry. PGRST116 = "no row" is fine.
      const levelErr: any = (levelRes as any).error;
      const isNoRow = levelErr && (levelErr.code === 'PGRST116' || /no rows/i.test(levelErr.message || ''));
      if (levelErr && !isNoRow) throw levelErr;
      if ((achieveRes as any).error) throw (achieveRes as any).error;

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

      const serverIds = (achieveRes.data || []).map((a: any) => a.achievement_id as string);
      // Free-plan achievements are kept on this device only.
      const unlockedAchievements = Array.from(new Set([...serverIds, ...readDeviceAchievements(user.id)]));
      serverAchievementsRef.current = new Set(serverIds);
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
      setLoading(false);
      return true;
    } catch (e) {
      console.error('[Gamification] fetch error, will retry:', e);
      setLoading(false);
      return false;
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
    if (!user || fetchedRef.current) return;
    let cancelled = false;
    let attempt = 0;
    const run = async () => {
      while (!cancelled && !fetchedRef.current) {
        const ok = await fetchState();
        if (ok) {
          fetchedRef.current = true;
          return;
        }
        attempt += 1;
        // Exponential backoff capped at 10s — handles Android cold-start network blips.
        const delay = Math.min(10000, 500 * 2 ** Math.min(attempt, 5));
        await new Promise(r => setTimeout(r, delay));
      }
    };
    run();
    return () => { cancelled = true; };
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
  // Synchronous dedupe of in-flight + already-celebrated unlocks (prevents duplicate popups
  // when unlockAchievement is invoked twice in the same tick before setState commits).
  const inFlightUnlocksRef = useRef<Set<string>>(new Set());
  const celebratedRef = useRef<Set<string>>(new Set());

  const unlockAchievement = useCallback(async (achievementId: string) => {
    if (!user) return;
    // Wait until the initial DB load completes — otherwise unlockedRef is empty
    // and we'd re-celebrate already-earned achievements (e.g. profile_visit, streak_7).
    if (loading || !fetchedRef.current) return;
    if (unlockedRef.current.includes(achievementId)) return;
    if (inFlightUnlocksRef.current.has(achievementId)) return;
    if (celebratedRef.current.has(achievementId)) return;
    inFlightUnlocksRef.current.add(achievementId);

    const achievement = getAchievementById(achievementId);
    if (!achievement) {
      inFlightUnlocksRef.current.delete(achievementId);
      return;
    }

    // Free plans: keep the achievement on this device only (no server write,
    // no server XP). It is claimed on the server after an upgrade.
    const celebrateLocal = () => {
      addDeviceAchievement(user.id, achievementId);
      setState(prev => ({
        ...prev,
        unlockedAchievements: prev.unlockedAchievements.includes(achievementId)
          ? prev.unlockedAchievements
          : [...prev.unlockedAchievements, achievementId],
      }));
      celebratedRef.current.add(achievementId);
      inFlightUnlocksRef.current.delete(achievementId);
      setCelebration(prev => {
        const next = { type: 'achievement', achievement } as CelebrationEvent;
        if (prev) {
          celebrationQueueRef.current.push(next);
          return prev;
        }
        return next;
      });
    };
    if (!isPaidRef.current) {
      celebrateLocal();
      return;
    }

    // Server-verified claim: the database checks the achievement against
    // server-owned evidence (trades, profit watermark, streaks, levels…) and
    // inserts it only when earned. Direct inserts are not permitted.
    const { data: claimStatus, error: claimErr } = await supabase.rpc('claim_achievement', {
      _achievement_id: achievementId,
    });

    if (!claimErr && claimStatus === 'already') {
      // Mark as unlocked locally so future calls short-circuit, but DON'T celebrate or re-award XP.
      setState(prev => ({
        ...prev,
        unlockedAchievements: prev.unlockedAchievements.includes(achievementId)
          ? prev.unlockedAchievements
          : [...prev.unlockedAchievements, achievementId],
      }));
      celebratedRef.current.add(achievementId);
      inFlightUnlocksRef.current.delete(achievementId);
      return;
    }

    // Server sees a free plan (e.g. lapsed) — fall back to device storage.
    if (!claimErr && claimStatus === 'not_paid') {
      celebrateLocal();
      return;
    }

    // Network error or not (yet) eligible on the server — abort silently.
    // Do NOT celebrate, do NOT award XP, do NOT mark as unlocked locally.
    // The migration hook retries on the next session.
    if (claimErr || claimStatus !== 'unlocked') {
      inFlightUnlocksRef.current.delete(achievementId);
      return;
    }

    setState(prev => ({
      ...prev,
      unlockedAchievements: prev.unlockedAchievements.includes(achievementId)
        ? prev.unlockedAchievements
        : [...prev.unlockedAchievements, achievementId],
    }));

    await addXPDirect(achievement.xpReward);
    celebratedRef.current.add(achievementId);
    inFlightUnlocksRef.current.delete(achievementId);
    setCelebration(prev => {
      const next = { type: 'achievement', achievement } as CelebrationEvent;
      if (prev) {
        const isDup =
          (prev.type === 'achievement' && prev.achievement?.id === achievementId) ||
          celebrationQueueRef.current.some(
            e => e.type === 'achievement' && e.achievement?.id === achievementId
          );
        if (!isDup) celebrationQueueRef.current.push(next);
        return prev;
      }
      return next;
    });
  }, [user, loading, addXPDirect]);

  // Upgrade sync: once on a paid plan, claim device-only achievements on the
  // server (still verified there). Synced ones leave device storage; XP for
  // them is granted only after the server accepts the claim.
  const syncingRef = useRef(false);
  useEffect(() => {
    if (!user || !isPaid || loading || !fetchedRef.current || syncingRef.current) return;
    const pending = readDeviceAchievements(user.id).filter(id => !serverAchievementsRef.current.has(id));
    if (!pending.length) return;
    syncingRef.current = true;
    (async () => {
      const synced: string[] = [];
      for (const id of pending) {
        const { data: status, error } = await supabase.rpc('claim_achievement', { _achievement_id: id });
        if (error) break;
        if (status === 'unlocked' || status === 'already') {
          synced.push(id);
          serverAchievementsRef.current.add(id);
          if (status === 'unlocked') {
            const a = getAchievementById(id);
            if (a) await addXPDirect(a.xpReward);
          }
        }
        if (status === 'not_paid') break;
      }
      removeDeviceAchievements(user.id, synced);
      syncingRef.current = false;
    })();
  }, [user, isPaid, loading, addXPDirect]);

  const trackFeatureUse = useCallback(async (key: TrackingKey) => {
    if (!user) return 0;
    const next = incrementUserCounter(user.id, key);
    setTrackingVersion(v => v + 1);
    const unlocks: Partial<Record<TrackingKey, [string, number][]>> = {
      watchlist_count: [['watchlist_5', 5], ['watchlist_15', 15], ['watchlist_30', 30]],
      drawing_uses: [['used_drawing', 1], ['drawings_10', 10], ['drawings_50', 50]],
      indicator_uses: [['used_indicator', 1], ['indicators_5', 5], ['indicators_10', 10]],
      sip_count: [['created_sip', 1], ['sip_3', 3]],
      strategy_uses: [['used_strategy', 1], ['strategy_3', 3]],
      export_uses: [['used_export', 1], ['export_5', 5]],
      price_alert_count: [['used_price_alert', 1], ['alerts_5', 5], ['alerts_15', 15]],
      fullscreen_uses: [['used_fullscreen', 1], ['fullscreen_5', 5]],
      explain_chart_uses: [['explain_chart', 1], ['explain_chart_5', 5], ['explain_chart_25', 25]],
      missions_completed: [['mission_complete_10', 10], ['mission_complete_25', 25], ['mission_complete_50', 50]],
      profile_visits: [['profile_visit', 1]],
      avatar_changed: [['avatar_changed', 1]],
      notifications_opened: [['notifications_opened', 1]],
      magnet_uses: [['magnet_used', 1]],
      crosshair_uses: [['crosshair_used', 1]],
      timeframe_changes: [['timeframe_explorer', 10]],
      mover_taps: [['mover_tap_5', 5]],
      search_uses: [['search_pro', 10]],
      region_switched: [['region_switch', 1]],
      pattern_views: [['pattern_view_first', 1], ['pattern_view_10', 10]],
      sip_executed_count: [['sip_executed_first', 1], ['sip_executed_10', 10]],
      price_alert_triggered: [['alert_triggered', 1]],
      limit_orders_placed: [['limit_order_first', 1], ['limit_order_10', 10]],
      crypto_views: [['crypto_views_10', 10]],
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
    trackingVersion,
    celebration,
    xpGainEvent,
    streak,
    missions,
    bonusAwarded,
    awardXP,
    trackFeatureUse,
    unlockAchievement,
    dismissCelebration,
    dismissXPGain,
    allAchievements: ACHIEVEMENTS,
    refetchMissions,
  };
}
