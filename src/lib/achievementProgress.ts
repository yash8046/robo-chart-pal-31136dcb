/**
 * Achievement progress calculator
 * Returns { current, target, percent } for a given achievement based on user stats.
 */
import type { Achievement } from './gamificationEngine';

export interface AchievementStats {
  totalTrades: number;
  winningStreak: number;
  totalProfit: number; // INR realized + unrealized trading P&L, excluding balance/deposits
  usMarketTrades: number;
  cryptoTrades: number;
  marketsTraded: number; // distinct markets traded (IN / US / Crypto), 0–3
  aiInsightUses: number;
  backtestUses: number;
  watchlistCount: number;
  loginStreak: number;
  learningTermsMastered: number;
  learningTermsTotal: number;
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
  profit_10k:       s => mk(s.totalProfit, 10_000, '₹'),
  profit_1l:        s => mk(s.totalProfit, 100_000, '₹'),
  profit_10l:       s => mk(s.totalProfit, 1_000_000, '₹'),
  win_streak_3:     s => mk(s.winningStreak, 3),
  win_streak_5:     s => mk(s.winningStreak, 5),
  win_streak_10:    s => mk(s.winningStreak, 10),
  long_trade_10:    s => mk(s.longTrades, 10),
  short_trade_10:   s => mk(s.shortTrades, 10),

  // ─── Market
  us_first_trade:   s => mk(s.usMarketTrades, 1),
  multi_market:     s => mk(s.marketsTraded, 2),
  crypto_trader:    s => mk(s.cryptoTrades, 1),
  crypto_10:        s => mk(s.cryptoTrades, 10),
  us_trade_10:      s => mk(s.usMarketTrades, 10),

  // ─── Learning
  learn_rsi:        s => mk(s.rsiTaps, 1),
  learn_ema:        s => mk(s.adxTaps, 1),
  learn_5:          s => mk(s.learningTermsMastered, 5),
  learn_10:         s => mk(s.learningTermsMastered, 10),
  learn_all:        s => mk(s.learningTermsMastered, Math.max(s.learningTermsTotal, 1)),

  // ─── Features
  used_backtest:    s => mk(s.backtestUses, 1),
  backtest_5:       s => mk(s.backtestUses, 5),
  backtest_20:      s => mk(s.backtestUses, 20),
  ai_5:             s => mk(s.aiInsightUses, 5),
  ai_10:            s => mk(s.aiInsightUses, 10),
  ai_25:            s => mk(s.aiInsightUses, 25),
  watchlist_5:      s => mk(s.watchlistCount, 5),
  watchlist_15:     s => mk(s.watchlistCount, 15),
  streak_7:         s => mk(s.loginStreak, 7),
  streak_14:        s => mk(s.loginStreak, 14),
  streak_30:        s => mk(s.loginStreak, 30),
  used_drawing:     s => mk(s.drawingUses, 1),
  drawings_10:      s => mk(s.drawingUses, 10),
  used_indicator:   s => mk(s.indicatorUses, 1),
  indicators_5:     s => mk(s.indicatorUses, 5),
  created_sip:      s => mk(s.sipCount, 1),
  sip_3:            s => mk(s.sipCount, 3),
  used_strategy:    s => mk(s.strategyUses, 1),
  used_export:      s => mk(s.exportUses, 1),
  used_price_alert: s => mk(s.priceAlertCount, 1),
  alerts_5:         s => mk(s.priceAlertCount, 5),
  used_fullscreen:  s => mk(s.fullscreenUses, 1),
  explain_chart:    s => mk(s.explainChartUses, 1),
  viewed_50_stocks: s => mk(s.stocksViewed, 50),
  mission_complete_10: s => mk(s.missionsCompleted, 10),
  trades_1000:      s => mk(s.totalTrades, 1000),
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
  const fmt = (n: number) => {
    if (p.unit === '₹') {
      if (n >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
      if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
      if (n >= 1e3) return `₹${(n / 1e3).toFixed(0)}k`;
      return `₹${Math.round(n)}`;
    }
    return n.toLocaleString();
  };
  return `${fmt(p.current)} / ${fmt(p.target)}`;
}
