/**
 * User-scoped counter store.
 *
 * Hybrid model — sync localStorage + write-through to Supabase
 * (`user_tracking_counters`). This way:
 *   • Existing call-sites stay sync (no behavior change).
 *   • Cloud is the source of truth on login (re-install or new device hydrates).
 *   • Increments fire-and-forget upsert to the cloud so progress survives
 *     uninstalls.
 */
import { supabase } from '@/integrations/supabase/client';
import { cloudSyncAllowedFor, onCloudSyncChange } from '@/lib/cloudSyncPolicy';

const TRACKING_KEYS = [
  'ai_insight_uses',
  'backtest_uses',
  'watchlist_count',
  'drawing_uses',
  'indicator_uses',
  'sip_count',
  'strategy_uses',
  'export_uses',
  'price_alert_count',
  'fullscreen_uses',
  'explain_chart_uses',
  'stocks_viewed_count',
  'missions_completed',
  // ─── Expanded counters ───
  'strategy_info_views',
  'fundamentals_views',
  'crypto_views',
  'profile_visits',
  'avatar_changed',
  'theme_toggled',
  'notifications_opened',
  'price_alert_triggered',
  'limit_orders_placed',
  'mover_taps',
  'search_uses',
  'region_switched',
  'timeframe_changes',
  'magnet_uses',
  'crosshair_uses',
  'pattern_views',
  'ai_explain_uses',
  'sip_executed_count',
  'concept_views_unique',
  'algobot_messages',
] as const;

export type TrackingKey = typeof TRACKING_KEYS[number];

function scopedKey(userId: string, key: string): string {
  return `u:${userId}:${key}`;
}

export function getUserCounter(userId: string, key: TrackingKey): number {
  const val = localStorage.getItem(scopedKey(userId, key));
  return val !== null ? Number(val) : 0;
}

/**
 * Write-through upsert to cloud. Best-effort — never blocks UI.
 */
function pushToCloud(userId: string, key: TrackingKey, value: number) {
  // Free plans keep usage counters on the device only.
  if (!cloudSyncAllowedFor(userId)) return;
  try {
    void supabase
      .from('user_tracking_counters')
      .upsert(
        { user_id: userId, key, value, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,key' },
      )
      .then(() => {}, () => {});
  } catch {
    /* offline or auth-less — local copy is still authoritative until next hydrate */
  }
}

export function incrementUserCounter(userId: string, key: TrackingKey): number {
  const next = getUserCounter(userId, key) + 1;
  localStorage.setItem(scopedKey(userId, key), String(next));
  pushToCloud(userId, key, next);
  return next;
}

export function setUserCounterMax(userId: string, key: TrackingKey, value: number): number {
  const prev = getUserCounter(userId, key);
  if (value <= prev) return prev;
  localStorage.setItem(scopedKey(userId, key), String(value));
  pushToCloud(userId, key, value);
  return value;
}

/**
 * One-shot reconciliation between cloud and local on login.
 * Cloud value wins if it's higher; otherwise local value is pushed up.
 * Safe to call repeatedly.
 */
let lastHydratedUserId: string | null = null;
export async function hydrateUserCountersFromCloud(userId: string): Promise<void> {
  if (!userId || lastHydratedUserId === userId) return;
  lastHydratedUserId = userId;
  try {
    const { data, error } = await supabase
      .from('user_tracking_counters')
      .select('key, value')
      .eq('user_id', userId);
    if (error) { lastHydratedUserId = null; return; }
    const cloudMap = new Map<string, number>();
    for (const row of data ?? []) cloudMap.set(row.key as string, Number(row.value));

    const upserts: { user_id: string; key: string; value: number; updated_at: string }[] = [];
    const nowIso = new Date().toISOString();
    for (const k of TRACKING_KEYS) {
      const localVal = getUserCounter(userId, k);
      const cloudVal = cloudMap.get(k) ?? 0;
      const winner = Math.max(localVal, cloudVal);
      if (winner !== localVal) {
        localStorage.setItem(scopedKey(userId, k), String(winner));
      }
      if (winner !== cloudVal) {
        upserts.push({ user_id: userId, key: k, value: winner, updated_at: nowIso });
      }
    }
    // Free plans only read the cloud copy once; nothing is uploaded.
    if (upserts.length && cloudSyncAllowedFor(userId)) {
      await supabase
        .from('user_tracking_counters')
        .upsert(upserts, { onConflict: 'user_id,key' });
    }
    // Notify listeners (gamification stats memo) that counters refreshed.
    window.dispatchEvent(new CustomEvent('user-counters-hydrated'));
  } catch {
    lastHydratedUserId = null;
  }
}

// When a plan becomes paid, reconcile again so device counters upload once.
onCloudSyncChange((cloud, userId) => {
  if (cloud && userId) {
    lastHydratedUserId = null;
    void hydrateUserCountersFromCloud(userId);
  }
});
