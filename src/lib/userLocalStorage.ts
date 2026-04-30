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
  // ─── New tracking counters for expanded achievements ───
  'strategy_info_views',     // backtest preset (i) info clicks
  'fundamentals_views',      // viewed stock fundamentals scroll-into
  'crypto_views',            // viewed crypto detail
  'profile_visits',          // opened profile page
  'avatar_changed',          // picked an avatar
  'theme_toggled',           // theme switch (if any)
  'notifications_opened',    // opened notification center
  'price_alert_triggered',   // alert fired
  'limit_orders_placed',     // placed a limit order
  'mover_taps',              // tapped a top mover card
  'search_uses',             // used search bar
  'region_switched',         // switched market region
  'timeframe_changes',       // changed chart timeframe
  'magnet_uses',             // toggled magnet mode
  'crosshair_uses',          // used precision crosshair
  'pattern_views',           // tapped a candlestick pattern badge
  'ai_explain_uses',         // tapped explain chart
  'sip_executed_count',      // SIP executions
  'concept_views_unique',    // distinct learning terms tapped (count of unique terms)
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

/** Set a user-scoped counter to a specific value (no-op if equal or smaller). */
export function setUserCounterMax(userId: string, key: TrackingKey, value: number): number {
  const scoped = scopedKey(userId, key);
  const prev = getUserCounter(userId, key);
  if (value <= prev) return prev;
  localStorage.setItem(scoped, String(value));
  return value;
}
