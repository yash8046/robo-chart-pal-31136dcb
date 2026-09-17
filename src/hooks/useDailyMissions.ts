import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { MISSION_POOL, pickDailyMissions, type MissionTemplate } from '@/lib/gamificationEngine';
import { recoverBadSession } from '@/lib/sessionRecovery';
import { toast } from 'sonner';
import { refreshCredits } from '@/hooks/useCredits';

function getLocalDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function missionIdsEqual(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((id, index) => id === sortedB[index]);
}

export interface DailyMission {
  id: string;
  missionId: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  xpReward: number;
  completed: boolean;
}

export function useDailyMissions() {
  const { user } = useAuth();
  const [missions, setMissions] = useState<DailyMission[]>([]);
  const [loading, setLoading] = useState(true);
  const fetchingRef = useRef(false);
  const bonusRef = useRef<string | null>(null);
  const [bonusAwarded, setBonusAwarded] = useState(false);

  // Reset per-account so a new sign-in never inherits the previous state.
  useEffect(() => {
    bonusRef.current = null;
    setBonusAwarded(false);
  }, [user?.id]);

  // All three missions done → 2 AI credits, once per day. The grant itself is
  // idempotent server-side, so a retry or reload can never double-award.
  useEffect(() => {
    if (!user) return;
    if (missions.length < 3 || !missions.every((m) => m.completed)) return;
    const key = `${user.id}:${getLocalDateString()}`;
    if (bonusRef.current === key) return;
    bonusRef.current = key;
    const seenKey = `algoinsight_mission_bonus:${key}`;
    (async () => {
      const { data, error } = await supabase.rpc('claim_daily_mission_bonus');
      const result = data as { success?: boolean; replayed?: boolean } | null;
      if (error || !result?.success) {
        bonusRef.current = null;
        toast.error('Could not add your mission bonus. Please try again.');
        return;
      }
      setBonusAwarded(true);
      await refreshCredits();
      let alreadySeen = false;
      try { alreadySeen = localStorage.getItem(seenKey) === '1'; } catch {}
      if (!alreadySeen && !result.replayed) {
        try { localStorage.setItem(seenKey, '1'); } catch {}
        toast.success('All missions complete — +2 AI credits!');
      }
    })();
  }, [user, missions]);

  const fetchOrCreate = useCallback(async () => {
    if (!user || fetchingRef.current) return;
    fetchingRef.current = true;
    try {
    const today = getLocalDateString();

    const { data: recentRows } = await supabase
      .from('daily_missions')
      .select('mission_id, mission_date')
      .eq('user_id', user.id)
      .lt('mission_date', today)
      .order('mission_date', { ascending: false });

    const recentDates = [...new Set((recentRows || []).map((row) => row.mission_date))].slice(0, 2);
    const previousDate = recentDates[0];
    const previousMissionIds = (recentRows || [])
      .filter((row) => row.mission_date === previousDate)
      .map((row) => row.mission_id);
    const recentMissionIds = (recentRows || [])
      .filter((row) => recentDates.includes(row.mission_date))
      .map((row) => row.mission_id);
    const previousTrackActions = previousMissionIds
      .map((missionId) => MISSION_POOL.find((mission) => mission.id === missionId)?.trackAction)
      .filter((trackAction): trackAction is string => Boolean(trackAction));

    const buildDailyMissions = () => pickDailyMissions(
      `${today}:${user.id}`,
      3,
      recentMissionIds,
      previousTrackActions,
    );

    const mapDbMission = (m: any) => ({
      id: m.id,
      missionId: m.mission_id,
      title: m.title,
      description: m.description,
      target: m.target,
      progress: m.progress,
      xpReward: m.xp_reward,
      completed: m.completed,
    });

    const { data: existing } = await supabase
      .from('daily_missions')
      .select('*')
      .eq('user_id', user.id)
      .eq('mission_date', today);

    if (existing && existing.length > 0) {
      const existingMissionIds = existing.map((mission) => mission.mission_id);
      const canRerollToday = existing.every((mission) => !mission.completed && mission.progress === 0);
      const repeatedFromYesterday = previousMissionIds.length > 0 && missionIdsEqual(existingMissionIds, previousMissionIds);

      if (!canRerollToday || !repeatedFromYesterday) {
        setMissions(existing.map(mapDbMission));
        setLoading(false);
        return;
      }

      const templates = buildDailyMissions();
      // Use server-side RPC for rerolling (no client UPDATE policy)
      await Promise.all(
        existing.map((mission, index) =>
          supabase.rpc('reroll_daily_mission', {
            _user_id: user.id,
            _mission_db_id: mission.id,
            _new_mission_id: templates[index].id,
            _new_title: templates[index].title,
            _new_description: templates[index].description,
            _new_target: templates[index].target,
            _new_xp_reward: templates[index].xpReward,
          })
        )
      );

      // Re-fetch after reroll
      const { data: refreshed } = await supabase
        .from('daily_missions')
        .select('*')
        .eq('user_id', user.id)
        .eq('mission_date', today);

      if (refreshed) {
        setMissions(refreshed.map(mapDbMission));
      }
      setLoading(false);
      return;
    }

    const templates = buildDailyMissions();
    const inserts = templates.map((t: MissionTemplate) => ({
      user_id: user.id,
      mission_date: today,
      mission_id: t.id,
      title: t.title,
      description: t.description,
      target: t.target,
      progress: 0,
      xp_reward: t.xpReward,
      completed: false,
    }));

    const { data: created, error: insertError } = await supabase
      .from('daily_missions')
      .insert(inserts)
      .select();

    if (insertError) await recoverBadSession(insertError);

    if (created) {
      setMissions(created.map(mapDbMission));
    }
    setLoading(false);
    } finally {
      fetchingRef.current = false;
    }
  }, [user]);

  useEffect(() => {
    fetchOrCreate();
  }, [fetchOrCreate]);

  // Increment progress for a mission action
  const trackAction = useCallback(async (actionType: string): Promise<{ completedMission: DailyMission | null; xp: number }> => {
    if (!user) return { completedMission: null, xp: 0 };
    const today = getLocalDateString();

    const matchingMissionIds = MISSION_POOL
      .filter((mission) => mission.trackAction === actionType)
      .map((mission) => mission.id);

    if (matchingMissionIds.length === 0) return { completedMission: null, xp: 0 };

    const { data: todayMissions } = await supabase
      .from('daily_missions')
      .select('*')
      .eq('user_id', user.id)
      .eq('mission_date', today)
      .eq('completed', false)
      .in('mission_id', matchingMissionIds);

    if (!todayMissions) return { completedMission: null, xp: 0 };

    const dbMission = todayMissions[0];
    if (!dbMission) return { completedMission: null, xp: 0 };

    // Use server-side RPC for progress updates
    const { data: rawResult, error: rpcErr } = await supabase.rpc('update_mission_progress', {
      _user_id: user.id,
      _mission_id: dbMission.id,
    });

    if (rpcErr) {
      console.error('[Missions] progress update failed:', rpcErr);
      return { completedMission: null, xp: 0 };
    }

    const result = rawResult as Record<string, unknown> | null;
    if (!result || result.error) return { completedMission: null, xp: 0 };

    const newProgress = Number(result.progress);
    const justCompleted = Boolean(result.completed);

    // Update local state
    setMissions(prev => prev.map(m =>
      m.id === dbMission.id
        ? { ...m, progress: newProgress, completed: justCompleted || m.completed }
        : m
    ));

    if (justCompleted) {
      const completed: DailyMission = {
        id: dbMission.id,
        missionId: dbMission.mission_id,
        title: dbMission.title,
        description: dbMission.description,
        target: dbMission.target,
        progress: newProgress,
        xpReward: dbMission.xp_reward,
        completed: true,
      };
      return { completedMission: completed, xp: dbMission.xp_reward };
    }

    return { completedMission: null, xp: 0 };
  }, [user]);

  return { missions, loading, trackAction, refetch: fetchOrCreate, bonusAwarded };
}
