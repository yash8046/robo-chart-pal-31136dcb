/**
 * Subscription-aware cloud sync policy (local-first from this app version on).
 *
 * Free accounts keep trading progress (XP, streaks, missions, achievements,
 * usage counters) on the device. Paid accounts also sync it to the cloud.
 * Credits always use the cloud for everyone.
 *
 * The client marks every database request with SYNC_POLICY_HEADER so the
 * database applies the same rule server-side (public.can_cloud_sync). Older
 * app versions never send it and keep the previous cloud behaviour.
 */
export const SYNC_POLICY_HEADER = 'x-sync-policy';
export const SYNC_POLICY_VALUE = 'local-first-v1';
export const APP_SUPPORTS_LOCAL_FIRST = true;
export const canSyncCreditBalance = true;

/** Any paid plan (including Basic ₹99). `starter` is the free plan. */
export function isPaidPlan(plan: string | null | undefined): boolean {
  return !!plan && plan !== 'starter';
}

/** Plan must come from the server-verified subscription, never a local flag. */
export function canSyncToCloud(plan: string | null | undefined, planLoading = false): boolean {
  return APP_SUPPORTS_LOCAL_FIRST && !planLoading && isPaidPlan(plan);
}

// Module-level state for non-React writers (usage counters). Defaults to
// "no cloud" until the verified plan is known, so nothing uploads early.
let current: { userId: string | null; cloud: boolean } = { userId: null, cloud: false };
const listeners = new Set<(cloud: boolean, userId: string | null) => void>();

export function publishCloudSync(userId: string | null, cloud: boolean): void {
  if (current.userId === userId && current.cloud === cloud) return;
  current = { userId, cloud };
  listeners.forEach((l) => l(cloud, userId));
}

export function cloudSyncAllowedFor(userId: string): boolean {
  return current.userId === userId && current.cloud;
}

export function onCloudSyncChange(fn: (cloud: boolean, userId: string | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Only database (PostgREST) calls get the marker; edge functions keep their CORS lists. */
export function needsSyncPolicyHeader(url: string): boolean {
  return url.includes('/rest/v1/');
}
