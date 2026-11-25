/**
 * One-time, read-only copy of an account's existing cloud progress onto the
 * device the first time it runs in local mode. Nothing is written to the
 * cloud and the cloud copy stays in place for older app versions.
 */
import { supabase } from '@/integrations/supabase/client';
import { readProgress, updateProgress, type DeviceMission } from '@/lib/deviceProgress';
import { addDeviceAchievement } from '@/lib/deviceAchievements';

const inflight = new Map<string, Promise<void>>();

export function seedProgressFromCloud(userId: string): Promise<void> {
  if (readProgress(userId).seeded) return Promise.resolve();
  const existing = inflight.get(userId);
  if (existing) return existing;
  const run = (async () => {
    try {
      const [lv, st, ms, ach] = await Promise.all([
        supabase.from('user_levels').select('xp').eq('user_id', userId).maybeSingle(),
        supabase.from('user_streaks').select('current_streak, longest_streak, last_login_date').eq('user_id', userId).maybeSingle(),
        supabase.from('daily_missions').select('*').eq('user_id', userId).order('mission_date', { ascending: false }).limit(9),
        supabase.from('user_achievements').select('achievement_id').eq('user_id', userId),
      ]);
      if (lv.error || st.error || ms.error || ach.error) return; // retry next time
      for (const a of ach.data ?? []) addDeviceAchievement(userId, a.achievement_id as string);
      const rows = (ms.data ?? []) as any[];
      const latest = rows[0]?.mission_date as string | undefined;
      const toMission = (m: any): DeviceMission => ({
        id: m.id, missionId: m.mission_id, title: m.title, description: m.description,
        target: m.target, progress: m.progress, xpReward: m.xp_reward, completed: m.completed,
      });
      const byDate = new Map<string, string[]>();
      for (const r of rows) byDate.set(r.mission_date, [...(byDate.get(r.mission_date) ?? []), r.mission_id]);
      updateProgress(userId, (p) => {
        const cloudXp = Number(lv.data?.xp ?? 0);
        const s = st.data;
        const cloudLast = (s?.last_login_date as string | null) ?? '';
        return {
          ...p,
          seeded: true,
          xp: Math.max(p.xp, cloudXp),
          streak: s && cloudLast >= p.streak.last
            ? { current: s.current_streak ?? 0, longest: Math.max(s.longest_streak ?? 0, p.streak.longest), last: cloudLast }
            : p.streak,
          missions: !p.missions.items.length && latest
            ? { date: latest, items: rows.filter((r) => r.mission_date === latest).map(toMission) }
            : p.missions,
          history: p.history.length ? p.history : [...byDate.entries()].map(([date, ids]) => ({ date, ids })),
        };
      });
    } finally {
      inflight.delete(userId);
    }
  })();
  inflight.set(userId, run);
  return run;
}
