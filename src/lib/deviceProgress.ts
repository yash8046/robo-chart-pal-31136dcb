/**
 * Device-held progress for free accounts: XP, streak, daily missions and
 * daily XP caps, stored per account. Paid accounts mirror cloud results here,
 * so a lapsed plan continues from the latest values without resetting.
 */
import { getLevelFromXP } from '@/lib/gamificationEngine';

export interface DeviceMission {
  id: string; missionId: string; title: string; description: string;
  target: number; progress: number; xpReward: number; completed: boolean;
}

export interface DeviceProgress {
  v: 1;
  seeded: boolean;
  xp: number;
  streak: { current: number; longest: number; last: string };
  missions: { date: string; items: DeviceMission[] };
  history: { date: string; ids: string[] }[];
  caps: { date: string; counts: Record<string, number> };
  bonusClaimed: string | null;
}

export const emptyProgress = (): DeviceProgress => ({
  v: 1, seeded: false, xp: 0,
  streak: { current: 0, longest: 0, last: '' },
  missions: { date: '', items: [] }, history: [],
  caps: { date: '', counts: {} }, bonusClaimed: null,
});

const key = (userId: string) => `algo_device_progress_v1:${userId}`;

export function readProgress(userId: string): DeviceProgress {
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return emptyProgress();
    const p = JSON.parse(raw);
    return p?.v === 1 ? { ...emptyProgress(), ...p } : emptyProgress();
  } catch { return emptyProgress(); }
}

export function writeProgress(userId: string, p: DeviceProgress): void {
  try { localStorage.setItem(key(userId), JSON.stringify(p)); } catch { /* storage full/unavailable */ }
}

export function updateProgress(userId: string, fn: (p: DeviceProgress) => DeviceProgress): DeviceProgress {
  const next = fn(readProgress(userId));
  writeProgress(userId, next);
  return next;
}

/** India date (YYYY-MM-DD), matching the server's streak day. */
export function istDate(ts = Date.now()): string {
  return new Date(ts + 5.5 * 3600_000).toISOString().slice(0, 10);
}

function prevDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Same rules as check_in_streak: +1 after yesterday, reset otherwise, once per day. */
export function nextStreak(s: DeviceProgress['streak'], today: string) {
  if (s.last === today) return { streak: s, alreadyCheckedIn: true };
  const current = s.last === prevDay(today) ? s.current + 1 : 1;
  return { streak: { current, longest: Math.max(s.longest, current), last: today }, alreadyCheckedIn: false };
}

export function addXp(p: DeviceProgress, amount: number) {
  const prevLevel = getLevelFromXP(p.xp);
  const xp = p.xp + Math.max(0, Math.floor(amount));
  return { progress: { ...p, xp }, xp, level: getLevelFromXP(xp), prevLevel };
}

/** Advance the first unfinished mission tracking this action by one (capped at target). */
export function bumpMission(items: DeviceMission[], missionIds: string[]) {
  const idx = items.findIndex((m) => !m.completed && missionIds.includes(m.missionId));
  if (idx < 0) return { items, mission: null as DeviceMission | null, justCompleted: false };
  const m = items[idx];
  const progress = Math.min(m.progress + 1, m.target);
  const updated = { ...m, progress, completed: progress >= m.target };
  const next = items.slice(); next[idx] = updated;
  return { items: next, mission: updated, justCompleted: updated.completed };
}

/** Daily XP cap counted on the device (same caps as the server). */
export function checkCap(p: DeviceProgress, action: string, cap: number, today: string) {
  const counts = p.caps.date === today ? { ...p.caps.counts } : {};
  const used = counts[action] ?? 0;
  if (used >= cap) return { allowed: false, progress: { ...p, caps: { date: today, counts } } };
  counts[action] = used + 1;
  return { allowed: true, progress: { ...p, caps: { date: today, counts } } };
}

/** XP earned on the device that the cloud does not have yet (never negative). */
export function xpToUpload(deviceXp: number, cloudXp: number): number {
  return Math.max(0, Math.floor(deviceXp) - Math.floor(cloudXp));
}

/** Missions on the cloud must reach device progress without passing target. */
export function progressStepsToUpload(device: number, cloud: number, target: number): number {
  return Math.max(0, Math.min(device, target) - cloud);
}
