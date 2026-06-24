/**
 * Achievement progress calculator
 * Returns { current, target, percent } for a given achievement based on user stats.
 */
import type { Achievement } from './gamificationEngine';
import { getActiveCurrency, getCachedUsdToInrRate } from './exchangeRate';

export interface AchievementStats {
  totalTrades: number;
  winningStreak: number;
  /**
   * Monotonic "high-water mark" of (realized + unrealized) P&L in INR.
   * Achievement milestones (₹10k, ₹50k, ₹1L, ...) are evaluated against this
   * field, NOT live profit, so progress never decreases when unrealized P&L
   * fluctuates. Sourced from `profiles.highest_achievement_profit`.
   */
  totalProfit: number;
  /**
   * Latest live snapshot of realized + unrealized P&L. For UI display only —
   * never compared against milestones. Sourced from
   * `profiles.current_achievement_profit`.
   */
  currentProfit: number;
  usMarketTrades: number;
  cryptoTrades: number;
  marketsTraded: number; // distinct markets traded (IN / US / Crypto), 0–3
  aiInsightUses: number;
  backtestUses: number;
  watchlistCount: number;
  loginStreak: number;
  /** Distinct learning concepts the user has tapped at least once. */
  learningConceptsViewed: number;
  /** Total available learning concepts. */
  learningTermsTotal: number;
  /** Max repeat count for any single concept (used for "re-read 3 times"). */
  learningMaxRepeat: number;
  /** Legacy — distinct concepts mastered (≥5 taps). Kept for backwards compatibility. */
  learningTermsMastered: number;
  rsiTaps: number;
  adxTaps: number;
  longTrades: number;
  shortTrades: number;
  drawingUses: number;
  indicatorUses: number;
  sipCount: number;
  strategyUses: number;
  exportUses: number;
  priceAlertCount: number;
  fullscreenUses: number;
  explainChartUses: number;
  stocksViewed: number;
  missionsCompleted: number;
  // ─── New tracking fields ───
  level: number;
  fundamentalsViews: number;
  cryptoViews: number;
  profileVisits: number;
  avatarChanged: number;
  notificationsOpened: number;
  priceAlertTriggered: number;
  limitOrdersPlaced: number;
  moverTaps: number;
  searchUses: number;
  regionSwitched: number;
  timeframeChanges: number;
  magnetUses: number;
  crosshairUses: number;
  patternViews: number;
  sipExecutedCount: number;
  strategyInfoViews: number;
  strategyInfoUniqueViews: number; // distinct strategies inspected
  strategyInfoTotal: number;       // total preset strategies available
  fundamentalsInfoViews: number;
  fundamentalsInfoTotal: number;
  comebackTrigger: number;         // 1 once user recovered from a losing streak
  algoBotMessages: number;         // total messages sent to Algo Bot
}

export interface ProgressInfo {
  current: number;
  target: number;
  percent: number;
  unit?: string;
}

const RULES: Record<string, (s: AchievementStats) => ProgressInfo> = {
  // ─── Trading
  first_trade:      s => mk(s.totalTrades, 1),
  trades_10:        s => mk(s.totalTrades, 10),
  trades_50:        s => mk(s.totalTrades, 50),
  trades_100:       s => mk(s.totalTrades, 100),
  trades_250:       s => mk(s.totalTrades, 250),
  trades_500:       s => mk(s.totalTrades, 500),
  trades_1000:      s => mk(s.totalTrades, 1000),
  profit_10k:       s => mk(s.totalProfit, 10_000, '₹'),
  profit_50k:       s => mk(s.totalProfit, 50_000, '₹'),
  profit_1l:        s => mk(s.totalProfit, 100_000, '₹'),
  profit_5l:        s => mk(s.totalProfit, 500_000, '₹'),
  profit_10l:       s => mk(s.totalProfit, 1_000_000, '₹'),
  profit_1cr:       s => mk(s.totalProfit, 10_000_000, '₹'),
  win_streak_3:     s => mk(s.winningStreak, 3),
  win_streak_5:     s => mk(s.winningStreak, 5),
  win_streak_10:    s => mk(s.winningStreak, 10),
  win_streak_15:    s => mk(s.winningStreak, 15),
  long_trade_10:    s => mk(s.longTrades, 10),
  long_trade_50:    s => mk(s.longTrades, 50),
  short_trade_10:   s => mk(s.shortTrades, 10),
  short_trade_50:   s => mk(s.shortTrades, 50),
  comeback_kid:     s => mk(s.comebackTrigger, 1),
  limit_order_first: s => mk(s.limitOrdersPlaced, 1),
  limit_order_10:   s => mk(s.limitOrdersPlaced, 10),

  // ─── Market
  us_first_trade:   s => mk(s.usMarketTrades, 1),
  multi_market:     s => mk(s.marketsTraded, 2),
  three_markets:    s => mk(s.marketsTraded, 3),
  crypto_trader:    s => mk(s.cryptoTrades, 1),
  crypto_10:        s => mk(s.cryptoTrades, 10),
  crypto_50:        s => mk(s.cryptoTrades, 50),
  us_trade_10:      s => mk(s.usMarketTrades, 10),
  us_trade_50:      s => mk(s.usMarketTrades, 50),
  fundamentals_5:   s => mk(s.fundamentalsViews, 5),
  fundamentals_25:  s => mk(s.fundamentalsViews, 25),
  fundamentals_info_5: s => mk(s.fundamentalsInfoViews, 5),
  fundamentals_info_all: s => mk(s.fundamentalsInfoViews, Math.max(s.fundamentalsInfoTotal, 1)),
  crypto_views_10:  s => mk(s.cryptoViews, 10),
  mover_tap_5:      s => mk(s.moverTaps, 5),
  region_switch:    s => mk(s.regionSwitched, 1),
  search_pro:       s => mk(s.searchUses, 10),

  // ─── Learning
  learn_rsi:        s => mk(s.rsiTaps, 1),
  learn_ema:        s => mk(s.adxTaps, 1),
  learn_5:          s => mk(s.learningConceptsViewed, 5),
  learn_10:         s => mk(s.learningConceptsViewed, 10),
  learn_all:        s => mk(s.learningConceptsViewed, Math.max(s.learningTermsTotal, 1)),
  concept_repeat:   s => mk(s.learningMaxRepeat, 3),
  pattern_view_first: s => mk(s.patternViews, 1),
  pattern_view_10:  s => mk(s.patternViews, 10),
  strategy_info_3:  s => mk(s.strategyInfoUniqueViews, 3),
  strategy_info_all: s => mk(s.strategyInfoUniqueViews, Math.max(s.strategyInfoTotal, 1)),
  explain_chart_5:  s => mk(s.explainChartUses, 5),
  explain_chart_25: s => mk(s.explainChartUses, 25),

  // ─── Features
  used_backtest:    s => mk(s.backtestUses, 1),
  backtest_5:       s => mk(s.backtestUses, 5),
  backtest_20:      s => mk(s.backtestUses, 20),
  backtest_50:      s => mk(s.backtestUses, 50),
  backtest_100:     s => mk(s.backtestUses, 100),
  ai_5:             s => mk(s.aiInsightUses, 5),
  ai_10:            s => mk(s.aiInsightUses, 10),
  ai_25:            s => mk(s.aiInsightUses, 25),
  ai_50:            s => mk(s.aiInsightUses, 50),
  ai_100:           s => mk(s.aiInsightUses, 100),
  watchlist_5:      s => mk(s.watchlistCount, 5),
  watchlist_15:     s => mk(s.watchlistCount, 15),
  watchlist_30:     s => mk(s.watchlistCount, 30),
  streak_7:         s => mk(s.loginStreak, 7),
  streak_14:        s => mk(s.loginStreak, 14),
  streak_30:        s => mk(s.loginStreak, 30),
  streak_60:        s => mk(s.loginStreak, 60),
  streak_100:       s => mk(s.loginStreak, 100),
  used_drawing:     s => mk(s.drawingUses, 1),
  drawings_10:      s => mk(s.drawingUses, 10),
  drawings_50:      s => mk(s.drawingUses, 50),
  used_indicator:   s => mk(s.indicatorUses, 1),
  indicators_5:     s => mk(s.indicatorUses, 5),
  indicators_10:    s => mk(s.indicatorUses, 10),
  created_sip:      s => mk(s.sipCount, 1),
  sip_3:            s => mk(s.sipCount, 3),
  sip_executed_first: s => mk(s.sipExecutedCount, 1),
  sip_executed_10:  s => mk(s.sipExecutedCount, 10),
  used_strategy:    s => mk(s.strategyUses, 1),
  strategy_3:       s => mk(s.strategyUses, 3),
  used_export:      s => mk(s.exportUses, 1),
  export_5:         s => mk(s.exportUses, 5),
  used_price_alert: s => mk(s.priceAlertCount, 1),
  alerts_5:         s => mk(s.priceAlertCount, 5),
  alerts_15:        s => mk(s.priceAlertCount, 15),
  alert_triggered:  s => mk(s.priceAlertTriggered, 1),
  used_fullscreen:  s => mk(s.fullscreenUses, 1),
  fullscreen_5:     s => mk(s.fullscreenUses, 5),
  explain_chart:    s => mk(s.explainChartUses, 1),
  viewed_50_stocks: s => mk(s.stocksViewed, 50),
  viewed_100_stocks: s => mk(s.stocksViewed, 100),
  mission_complete_10: s => mk(s.missionsCompleted, 10),
  mission_complete_25: s => mk(s.missionsCompleted, 25),
  mission_complete_50: s => mk(s.missionsCompleted, 50),
  profile_visit:    s => mk(s.profileVisits, 1),
  avatar_changed:   s => mk(s.avatarChanged, 1),
  notifications_opened: s => mk(s.notificationsOpened, 1),
  magnet_used:      s => mk(s.magnetUses, 1),
  crosshair_used:   s => mk(s.crosshairUses, 1),
  timeframe_explorer: s => mk(s.timeframeChanges, 10),
  level_5:          s => mk(s.level, 5),
  level_10:         s => mk(s.level, 10),
  level_25:         s => mk(s.level, 25),
  level_50:         s => mk(s.level, 50),
  level_100:        s => mk(s.level, 100),

  // ─── Algo Bot
  algobot_first_chat: s => mk(s.algoBotMessages, 1),
  algobot_10_chats:   s => mk(s.algoBotMessages, 10),
  algobot_50_chats:   s => mk(s.algoBotMessages, 50),
};

function mk(current: number, target: number, unit?: string): ProgressInfo {
  const safeCurrent = Math.max(0, Math.floor(current));
  const percent = target > 0 ? Math.min(100, (safeCurrent / target) * 100) : 0;
  return { current: Math.min(safeCurrent, target), target, percent, unit };
}

export function getAchievementProgress(
  achievement: Achievement,
  stats: AchievementStats,
  unlocked: boolean,
): ProgressInfo {
  const rule = RULES[achievement.id];
  if (!rule) return { current: unlocked ? 1 : 0, target: 1, percent: unlocked ? 100 : 0 };
  const p = rule(stats);
  if (unlocked) return { ...p, current: p.target, percent: 100 };
  return p;
}

export function formatProgressLabel(p: ProgressInfo): string {
  const isUSD = p.unit === '₹' && getActiveCurrency() === 'USD';
  const fmt = (n: number) => {
    if (p.unit === '₹') {
      if (isUSD) {
        // H4 fix: was hardcoded to 85.5, mis-evaluating USD thresholds when
        // live FX diverged. Use the live cached rate.
        const rate = getCachedUsdToInrRate();
        const usd = n / rate;
        if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
        if (usd >= 1e3) return `$${(usd / 1e3).toFixed(1)}k`;
        return `$${Math.round(usd)}`;
      }
      if (n >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
      if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
      if (n >= 1e3) return `₹${(n / 1e3).toFixed(0)}k`;
      return `₹${Math.round(n)}`;
    }
    return n.toLocaleString();
  };
  return `${fmt(p.current)} / ${fmt(p.target)}`;
}
