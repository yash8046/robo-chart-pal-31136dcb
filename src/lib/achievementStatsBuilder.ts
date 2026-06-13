/**
 * Shared helpers for building AchievementStats — keeps ProfilePage and
 * useAchievementMigration in sync when new tracking fields are added.
 */
import { getUserCounter, type TrackingKey } from './userLocalStorage';
import { getLearningProgress } from './tradingEducation';
import { TRADING_TERMS } from './tradingEducation';

export function buildLearningStats() {
  const progress = getLearningProgress();
  const allKeys = Object.keys(TRADING_TERMS);
  const fundamentalKeys = ['marketcap', 'peratio', 'eps', 'revenue', 'dividendyield', 'beta'];
  const viewed = allKeys.filter(k => (progress[k]?.taps || 0) >= 1);
  const maxRepeat = allKeys.reduce((m, k) => Math.max(m, progress[k]?.taps || 0), 0);
  return {
    learningConceptsViewed: viewed.length,
    learningTermsTotal: allKeys.length,
    learningMaxRepeat: maxRepeat,
    learningTermsMastered: allKeys.filter(k => (progress[k]?.taps || 0) >= 5).length,
    fundamentalsInfoViews: fundamentalKeys.filter(k => (progress[k]?.taps || 0) >= 1).length,
    fundamentalsInfoTotal: fundamentalKeys.length,
    rsiTaps: progress.rsi?.taps || 0,
    adxTaps: progress.adx?.taps || 0,
  };
}

/** Read all extended tracking counters for a given user. */
export function buildExtendedTrackingStats(userId: string | undefined) {
  const gc = (k: TrackingKey) => userId ? getUserCounter(userId, k) : 0;
  // Total preset strategies — keep in sync with BacktestPage BUILTIN_PRESETS length (7)
  const STRATEGY_PRESET_TOTAL = 7;
  return {
    fundamentalsViews:       gc('fundamentals_views'),
    cryptoViews:             gc('crypto_views'),
    profileVisits:           gc('profile_visits'),
    avatarChanged:           gc('avatar_changed'),
    notificationsOpened:     gc('notifications_opened'),
    priceAlertTriggered:     gc('price_alert_triggered'),
    limitOrdersPlaced:       gc('limit_orders_placed'),
    moverTaps:               gc('mover_taps'),
    searchUses:              gc('search_uses'),
    regionSwitched:          gc('region_switched'),
    timeframeChanges:        gc('timeframe_changes'),
    magnetUses:              gc('magnet_uses'),
    crosshairUses:           gc('crosshair_uses'),
    patternViews:            gc('pattern_views'),
    sipExecutedCount:        gc('sip_executed_count'),
    strategyInfoViews:       gc('strategy_info_views'),
    strategyInfoUniqueViews: gc('strategy_info_views'), // approx — counted once per unique tap in BacktestPage via Set
    strategyInfoTotal:       STRATEGY_PRESET_TOTAL,
    comebackTrigger:         0, // computed by caller from trades if needed
    algoBotMessages:         gc('algobot_messages'),
  };
}
