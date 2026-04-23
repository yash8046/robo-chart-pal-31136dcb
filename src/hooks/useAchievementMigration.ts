import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { ACHIEVEMENTS } from '@/lib/gamificationEngine';
import { getAchievementProgress, type AchievementStats } from '@/lib/achievementProgress';
import { getUserCounter } from '@/lib/userLocalStorage';
import { getOverallMastery, getLearningProgress } from '@/lib/tradingEducation';

interface AchievementMigrationArgs {
  loading: boolean;
  unlockedAchievements: string[];
  unlockAchievement: (id: string) => Promise<void>;
  streak: {
    currentStreak: number;
    longestStreak: number;
  };
}

/**
 * Scans historical trade data and unlocks any achievements the user
 * has already earned but weren't tracked (pre-gamification users).
 * Runs once per session on login. Considers BOTH stock + crypto trades.
 */
export function useAchievementMigration({
  loading,
  unlockedAchievements,
  unlockAchievement,
  streak,
}: AchievementMigrationArgs) {
  const { user } = useAuth();
  const { trades, watchlist } = useTradingStore();
  const { trades: cryptoTrades } = useCryptoStore();
  const syncingRef = useRef(false);
  const lastAttemptRef = useRef('');

  const stats: AchievementStats = useMemo(() => {
    const combinedTrades = [
      ...trades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
      ...cryptoTrades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
    ].sort((a, b) => a.timestamp - b.timestamp);

    // Build a symbol → market map from the watchlist (covers active + previous entries).
    // A symbol is "US" when its yahoo symbol has no Indian suffix and is not an index.
    const usSymbols = new Set(
      watchlist
        .filter(w => !w.yahooSymbol?.endsWith('.NS') && !w.yahooSymbol?.endsWith('.BO') && !w.yahooSymbol?.startsWith('^'))
        .map(w => w.symbol)
    );
    const inSymbols = new Set(
      watchlist
        .filter(w => w.yahooSymbol?.endsWith('.NS') || w.yahooSymbol?.endsWith('.BO'))
        .map(w => w.symbol)
    );

    // Heuristic fallback: if a trade's symbol isn't in the watchlist, infer market from the symbol shape.
    // US tickers are typically 1–5 uppercase letters with no dot; Indian symbols often contain digits or are NSE-listed names.
    const isUsSymbol = (sym: string) => {
      if (usSymbols.has(sym)) return true;
      if (inSymbols.has(sym)) return false;
      return /^[A-Z]{1,5}$/.test(sym); // pure-letter ticker → likely US
    };

    const usMarketTradesCount = trades.filter(t => isUsSymbol(t.symbol)).length;
    const inMarketTradesCount = trades.length - usMarketTradesCount;
    const cryptoTradesCount = cryptoTrades.length;

    // multi_market requires trades in at least 2 different markets (IN / US / Crypto).
    const marketsTraded =
      (inMarketTradesCount > 0 ? 1 : 0) +
      (usMarketTradesCount > 0 ? 1 : 0) +
      (cryptoTradesCount > 0 ? 1 : 0);

    const mastery = getOverallMastery();
    const learningProgress = getLearningProgress();

    return {
      totalTrades: combinedTrades.length,
      winningStreak: computeMaxWinStreak(combinedTrades),
      totalProfit: combinedTrades.reduce((sum, trade) => sum + (trade.pnl || 0), 0),
      usMarketTrades: usMarketTradesCount,
      cryptoTrades: cryptoTradesCount,
      marketsTraded,
      aiInsightUses: Number(localStorage.getItem('ai_insight_uses') || 0),
      backtestUses: Number(localStorage.getItem('backtest_uses') || 0),
      watchlistCount: watchlist.length,
      loginStreak: streak.longestStreak,
      learningTermsMastered: mastery.filter(item => item.mastered).length,
      learningTermsTotal: mastery.length,
      rsiTaps: learningProgress.rsi?.taps || 0,
      emaTaps: learningProgress.ema?.taps || 0,
      longTrades: trades.filter(t => (t as any).side === 'long' || (t as any).side === 'buy').length,
      shortTrades: trades.filter(t => (t as any).side === 'short' || (t as any).side === 'sell').length,
      drawingUses: Number(localStorage.getItem('drawing_uses') || 0),
      indicatorUses: Number(localStorage.getItem('indicator_uses') || 0),
      sipCount: Number(localStorage.getItem('sip_count') || 0),
      strategyUses: Number(localStorage.getItem('strategy_uses') || 0),
      exportUses: Number(localStorage.getItem('export_uses') || 0),
      priceAlertCount: Number(localStorage.getItem('price_alert_count') || 0),
      fullscreenUses: Number(localStorage.getItem('fullscreen_uses') || 0),
      explainChartUses: Number(localStorage.getItem('explain_chart_uses') || 0),
      stocksViewed: Number(localStorage.getItem('stocks_viewed_count') || 0),
      missionsCompleted: Number(localStorage.getItem('missions_completed') || 0),
    };
  }, [trades, cryptoTrades, watchlist, streak.longestStreak]);

  useEffect(() => {
    if (!user || loading || syncingRef.current) return;

    const pendingIds = ACHIEVEMENTS
      .filter(achievement => !unlockedAchievements.includes(achievement.id))
      .filter(achievement => getAchievementProgress(achievement, stats, false).percent >= 100)
      .map(achievement => achievement.id);

    if (pendingIds.length === 0) return;

    const attemptKey = `${user.id}:${pendingIds.join('|')}`;
    if (lastAttemptRef.current === attemptKey) return;

    lastAttemptRef.current = attemptKey;
    syncingRef.current = true;

    (async () => {
      try {
        for (const id of pendingIds) {
          await unlockAchievement(id);
        }
      } finally {
        syncingRef.current = false;
      }
    })();
  }, [user, loading, stats, unlockedAchievements, unlockAchievement]);
}

function computeMaxWinStreak(trades: { pnl?: number | null }[]) {
  let maxStreak = 0;
  let currentStreak = 0;

  for (const trade of trades) {
    if (trade.pnl == null) continue;
    if (trade.pnl > 0) {
      currentStreak += 1;
      maxStreak = Math.max(maxStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  }

  return maxStreak;
}
