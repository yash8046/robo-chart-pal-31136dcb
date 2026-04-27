/**
 * User-scoped localStorage helpers.
 * Prefixes keys with user ID to prevent cross-account data leakage.
 */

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
] as const;

export type TrackingKey = typeof TRACKING_KEYS[number];

function scopedKey(userId: string, key: string): string {
  return `u:${userId}:${key}`;
}

/** Read a user-scoped counter. Falls back to legacy (unscoped) key on first read and migrates it. */
export function getUserCounter(userId: string, key: TrackingKey): number {
  const scoped = scopedKey(userId, key);
  const val = localStorage.getItem(scoped);
  if (val !== null) return Number(val);

  // Migrate legacy unscoped value
  const legacy = localStorage.getItem(key);
  if (legacy !== null) {
    localStorage.setItem(scoped, legacy);
    // Don't remove legacy — other accounts might still need migration
    return Number(legacy);
  }
  return 0;
}

/** Increment a user-scoped counter by 1 and return the new value. */
export function incrementUserCounter(userId: string, key: TrackingKey): number {
  const scoped = scopedKey(userId, key);
  const prev = getUserCounter(userId, key);
  const next = prev + 1;
  localStorage.setItem(scoped, String(next));
  return next;
}
