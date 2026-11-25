import { isPaidPlan } from '@/lib/cloudSyncPolicy';
/**
 * Free-plan achievements live only on this device (per account). Paid plans
 * sync through the server-verified claim; on upgrade, device achievements are
 * claimed on the server and removed from here once the server holds them.
 */
const key = (userId: string) => `algo_device_achievements_v1:${userId}`;

export function readDeviceAchievements(userId: string): string[] {
  try {
    const raw = localStorage.getItem(key(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function write(userId: string, ids: string[]) {
  try {
    if (ids.length) localStorage.setItem(key(userId), JSON.stringify(ids));
    else localStorage.removeItem(key(userId));
  } catch { /* storage unavailable */ }
}

export function addDeviceAchievement(userId: string, id: string): void {
  const ids = readDeviceAchievements(userId);
  if (!ids.includes(id)) write(userId, [...ids, id]);
}

export function removeDeviceAchievements(userId: string, synced: string[]): void {
  if (!synced.length) return;
  write(userId, readDeviceAchievements(userId).filter((id) => !synced.includes(id)));
}

/** Plans that sync achievements to the server (any paid plan, including Basic ₹99). */
export function syncsAchievements(plan: string | null | undefined): boolean {
  return isPaidPlan(plan);
}
