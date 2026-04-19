/**
 * Achievement progress calculator
 * Returns { current, target, percent } for a given achievement based on user stats.
 */
import type { Achievement } from './gamificationEngine';

export interface AchievementStats {
  totalTrades: number;
  winningStreak: number;
  totalProfit: number; // INR realized P&L
  usMarketTrades: number;
  cryptoTrades: number;
  marketsTraded: number; // distinct markets traded (IN / US / Crypto), 0–3
  aiInsightUses: number;
  backtestUses: number;
  watchlistCount: number;
  loginStreak: number;
  learningTermsMastered: number;
  rsiTaps: number;
  emaTaps: number;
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
  profit_10k:       s => mk(s.totalProfit, 10_000, '₹'),
  profit_1l:        s => mk(s.totalProfit, 100_000, '₹'),
  profit_10l:       s => mk(s.totalProfit, 1_000_000, '₹'),
  win_streak_3:     s => mk(s.winningStreak, 3),
  win_streak_5:     s => mk(s.winningStreak, 5),

  // ─── Market
  us_first_trade:   s => mk(s.usMarketTrades, 1),
  multi_market:     s => mk(Math.min(s.usMarketTrades > 0 ? 1 : 0, 1) + (s.totalTrades - s.usMarketTrades > 0 ? 1 : 0), 2),
  crypto_trader:    s => mk(s.cryptoTrades, 1),

  // ─── Learning
  learn_rsi:        s => mk(s.rsiTaps, 5),
  learn_ema:        s => mk(s.emaTaps, 5),
  learn_5:          s => mk(s.learningTermsMastered, 5),
  learn_10:         s => mk(s.learningTermsMastered, 10),

  // ─── Features
  used_backtest:    s => mk(s.backtestUses, 1),
  ai_5:             s => mk(s.aiInsightUses, 5),
  ai_10:            s => mk(s.aiInsightUses, 10),
  watchlist_5:      s => mk(s.watchlistCount, 5),
  streak_7:         s => mk(s.loginStreak, 7),
  streak_14:        s => mk(s.loginStreak, 14),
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
