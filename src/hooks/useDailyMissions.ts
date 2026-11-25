import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { MISSION_POOL, pickDailyMissions, type MissionTemplate } from '@/lib/gamificationEngine';
import { recoverBadSession } from '@/lib/sessionRecovery';
import { toast } from 'sonner';
import { refreshCredits } from '@/hooks/useCredits';
import { bumpMission, progressStepsToUpload, readProgress, updateProgress, type DeviceMission } from '@/lib/deviceProgress';
import { seedProgressFromCloud } from '@/lib/deviceProgressSeed';
import type { SyncMode } from '@/hooks/useStreak';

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

export type DailyMission = DeviceMission;

const mapDbMission = (m: any): DailyMission => ({
  id: m.id,
  missionId: m.mission_id,
  title: m.title,
  description: m.description,
  target: m.target,
  progress: m.progress,
  xpReward: m.xp_reward,
  completed: m.completed,
});

/** Mirror the latest missions on the device so a lapsed plan continues from them. */
function mirror(userId: string, date: string, items: DailyMission[]) {
  updateProgress(userId, (p) => ({
    ...p,
    missions: { date, items },
    history: [{ date, ids: items.map((m) => m.missionId) }, ...p.history.filter((h) => h.date !== date)].slice(0, 5),
  }));
}

export function useDailyMissions(mode: SyncMode = 'cloud') {
  const { user } = useAuth();
  const [missions, setMissions] = useState<DailyMission[]>([]);
  const [loading, setLoading] = useState(true);
  const fetchingRef = useRef(false);
  const bonusRef = useRef<string | null>(null);
  const [bonusAwarded, setBonusAwarded] = useState(false);

  useEffect(() => {
    bonusRef.current = null;
    setBonusAwarded(false);
  }, [user?.id]);

  // All three missions done → 2 AI credits, once per day. Credits always use
  // the cloud (for every plan); the grant is idempotent server-side.
  useEffect(() => {
    if (!user || mode === 'loading') return;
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
  }, [user, missions, mode]);

  const buildTemplates = (userId: string, today: string, history: { date: string; ids: string[] }[]) => {
    const recentDates = [...new Set(history.map((h) => h.date).filter((d) => d < today))].sort().reverse().slice(0, 2);
    const previousMissionIds = history.find((h) => h.date === recentDates[0])?.ids ?? [];
    const recentMissionIds = history.filter((h) => recentDates.includes(h.date)).flatMap((h) => h.ids);
    const previousTrackActions = previousMissionIds
      .map((missionId) => MISSION_POOL.find((mission) => mission.id === missionId)?.trackAction)
      .filter((trackAction): trackAction is string => Boolean(trackAction));
    return {
      previousMissionIds,
      templates: pickDailyMissions(`${today}:${userId}`, 3, recentMissionIds, previousTrackActions),
    };
  };

  const fetchLocal = useCallback(async (userId: string, today: string) => {
    await seedProgressFromCloud(userId);
    const p = readProgress(userId);
    if (p.missions.date === today && p.missions.items.length) {
      setMissions(p.missions.items);
      return;
    }
    const { templates } = buildTemplates(userId, today, p.history);
    const items: DailyMission[] = templates.map((t: MissionTemplate) => ({
      id: crypto.randomUUID(), missionId: t.id, title: t.title, description: t.description,
      target: t.target, progress: 0, xpReward: t.xpReward, completed: false,
    }));
    mirror(userId, today, items);
    setMissions(items);
  }, []);

  /** After an upgrade, bring today's device progress up to the cloud (never past target, never twice). */
  const uploadDeviceProgress = async (userId: string, today: string, cloud: any[]): Promise<any[]> => {
    const device = readProgress(userId).missions;
    if (device.date !== today || !device.items.some((m) => m.progress > 0)) return cloud;
    let rows = cloud;
    if (!rows.length) {
      const { data, error } = await supabase.from('daily_missions').insert(device.items.map((m) => ({
        user_id: userId, mission_date: today, mission_id: m.missionId, title: m.title,
        description: m.description, target: m.target, progress: 0, xp_reward: m.xpReward, completed: false,
      }))).select();
      if (error || !data) return cloud;
      rows = data;
    }
    let changed = false;
    for (const row of rows) {
      const local = device.items.find((m) => m.missionId === row.mission_id);
      if (!local) continue;
      const steps = progressStepsToUpload(local.progress, row.progress, row.target);
      for (let i = 0; i < steps; i++) {
        const { error } = await supabase.rpc('update_mission_progress', { _user_id: userId, _mission_id: row.id });
        if (error) break;
        changed = true;
      }
    }
    if (!changed) return rows;
    const { data } = await supabase.from('daily_missions').select('*').eq('user_id', userId).eq('mission_date', today);
    return data ?? rows;
  };

  const fetchOrCreate = useCallback(async () => {
    if (!user || fetchingRef.current || mode === 'loading') return;
    fetchingRef.current = true;
    try {
    const today = getLocalDateString();

    if (mode === 'local') {
      await fetchLocal(user.id, today);
      setLoading(false);
      return;
    }

    const { data: recentRows } = await supabase
      .from('daily_missions')
      .select('mission_id, mission_date')
      .eq('user_id', user.id)
      .lt('mission_date', today)
      .order('mission_date', { ascending: false });

    const history = Object.entries(
      (recentRows || []).reduce<Record<string, string[]>>((acc, r) => {
        (acc[r.mission_date] ||= []).push(r.mission_id);
        return acc;
      }, {}),
    ).map(([date, ids]) => ({ date, ids }));
    const { templates: built, previousMissionIds } = buildTemplates(user.id, today, history);

    const { data: fetched } = await supabase
      .from('daily_missions')
      .select('*')
      .eq('user_id', user.id)
      .eq('mission_date', today);
    const existing = await uploadDeviceProgress(user.id, today, fetched ?? []);

    if (existing && existing.length > 0) {
      const existingMissionIds = existing.map((mission) => mission.mission_id);
      const canRerollToday = existing.every((mission) => !mission.completed && mission.progress === 0);
      const repeatedFromYesterday = previousMissionIds.length > 0 && missionIdsEqual(existingMissionIds, previousMissionIds);

      if (!canRerollToday || !repeatedFromYesterday) {
        const items = existing.map(mapDbMission);
        mirror(user.id, today, items);
        setMissions(items);
        setLoading(false);
        return;
      }

      await Promise.all(
        existing.map((mission, index) =>
          supabase.rpc('reroll_daily_mission', {
            _user_id: user.id,
            _mission_db_id: mission.id,
            _new_mission_id: built[index].id,
            _new_title: built[index].title,
            _new_description: built[index].description,
            _new_target: built[index].target,
            _new_xp_reward: built[index].xpReward,
          })
        )
      );

      const { data: refreshed } = await supabase
        .from('daily_missions')
        .select('*')
        .eq('user_id', user.id)
        .eq('mission_date', today);

      if (refreshed) {
        const items = refreshed.map(mapDbMission);
        mirror(user.id, today, items);
        setMissions(items);
      }
      setLoading(false);
      return;
    }

    const inserts = built.map((t: MissionTemplate) => ({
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
      const items = created.map(mapDbMission);
      mirror(user.id, today, items);
      setMissions(items);
    }
    setLoading(false);
    } finally {
      fetchingRef.current = false;
    }
  }, [user, mode, fetchLocal]);

  useEffect(() => {
    fetchOrCreate();
  }, [fetchOrCreate]);

  const trackAction = useCallback(async (actionType: string): Promise<{ completedMission: DailyMission | null; xp: number }> => {
    if (!user || mode === 'loading') return { completedMission: null, xp: 0 };
    const today = getLocalDateString();

    const matchingMissionIds = MISSION_POOL
      .filter((mission) => mission.trackAction === actionType)
      .map((mission) => mission.id);

    if (matchingMissionIds.length === 0) return { completedMission: null, xp: 0 };

    if (mode === 'local') {
      const p = readProgress(user.id);
      if (p.missions.date !== today) return { completedMission: null, xp: 0 };
      const r = bumpMission(p.missions.items, matchingMissionIds);
      if (!r.mission) return { completedMission: null, xp: 0 };
      mirror(user.id, today, r.items);
      setMissions(r.items);
      return r.justCompleted ? { completedMission: r.mission, xp: r.mission.xpReward } : { completedMission: null, xp: 0 };
    }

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

    setMissions(prev => {
      const next = prev.map(m =>
        m.id === dbMission.id
          ? { ...m, progress: newProgress, completed: justCompleted || m.completed }
          : m
      );
      mirror(user.id, today, next);
      return next;
    });

    if (justCompleted) {
      return { completedMission: { ...mapDbMission(dbMission), progress: newProgress, completed: true }, xp: dbMission.xp_reward };
    }

    return { completedMission: null, xp: 0 };
  }, [user, mode]);

  return { missions, loading, trackAction, refetch: fetchOrCreate, bonusAwarded };
}
