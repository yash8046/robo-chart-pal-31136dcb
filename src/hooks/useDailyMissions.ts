import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { MISSION_POOL, pickDailyMissions, type MissionTemplate } from '@/lib/gamificationEngine';

function getLocalDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPreviousLocalDateString() {
  const previous = new Date();
  previous.setDate(previous.getDate() - 1);
  const year = previous.getFullYear();
  const month = String(previous.getMonth() + 1).padStart(2, '0');
  const day = String(previous.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

  const fetchOrCreate = useCallback(async () => {
    if (!user) return;
    const today = getLocalDateString();

    // Check existing missions for today
    const { data: existing } = await supabase
      .from('daily_missions')
      .select('*')
      .eq('user_id', user.id)
      .eq('mission_date', today);

    if (existing && existing.length > 0) {
      setMissions(existing.map(m => ({
        id: m.id,
        missionId: m.mission_id,
        title: m.title,
        description: m.description,
        target: m.target,
        progress: m.progress,
        xpReward: m.xp_reward,
        completed: m.completed,
      })));
      setLoading(false);
      return;
    }

    const previousDay = getPreviousLocalDateString();
    const { data: previousMissions } = await supabase
      .from('daily_missions')
      .select('mission_id')
      .eq('user_id', user.id)
      .eq('mission_date', previousDay);

    const previousMissionIds = (previousMissions || []).map((mission) => mission.mission_id);

    // Generate new missions for today
    const templates = pickDailyMissions(today + user.id, 3, previousMissionIds);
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

    const { data: created } = await supabase
      .from('daily_missions')
      .insert(inserts)
      .select();

    if (created) {
      setMissions(created.map(m => ({
        id: m.id,
        missionId: m.mission_id,
        title: m.title,
        description: m.description,
        target: m.target,
        progress: m.progress,
        xpReward: m.xp_reward,
        completed: m.completed,
      })));
    }
    setLoading(false);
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

    const newProgress = Math.min(dbMission.progress + 1, dbMission.target);
    const justCompleted = newProgress >= dbMission.target && !dbMission.completed;

    await supabase
      .from('daily_missions')
      .update({
        progress: newProgress,
        completed: justCompleted || dbMission.completed,
        completed_at: justCompleted ? new Date().toISOString() : dbMission.completed_at,
      })
      .eq('id', dbMission.id);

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

  return { missions, loading, trackAction, refetch: fetchOrCreate };
}
