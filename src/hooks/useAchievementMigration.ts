import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { ACHIEVEMENTS } from '@/lib/gamificationEngine';
import { getAchievementProgress, type AchievementStats } from '@/lib/achievementProgress';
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
export function useAchievementMigration() {
  const { user } = useAuth();
  const { trades, watchlist } = useTradingStore();
  const { trades: cryptoTrades } = useCryptoStore();
  const { loading, unlockedAchievements, unlockAchievement, streak }: AchievementMigrationArgs = arguments[0];
  const syncingRef = useRef(false);
  const lastAttemptRef = useRef('');

  const stats: AchievementStats = useMemo(() => {
    const combinedTrades = [
      ...trades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
      ...cryptoTrades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
    ].sort((a, b) => a.timestamp - b.timestamp);

    const usSymbols = new Set(
      watchlist
        .filter(w => !w.yahooSymbol?.endsWith('.NS') && !w.yahooSymbol?.endsWith('.BO') && !w.yahooSymbol?.startsWith('^'))
        .map(w => w.symbol)
    );

    const mastery = getOverallMastery();
    const learningProgress = getLearningProgress();

    return {
      totalTrades: combinedTrades.length,
      winningStreak: computeMaxWinStreak(combinedTrades),
      totalProfit: combinedTrades.reduce((sum, trade) => sum + (trade.pnl || 0), 0),
      usMarketTrades: trades.filter(t => usSymbols.has(t.symbol)).length,
      cryptoTrades: cryptoTrades.length,
      aiInsightUses: Number(localStorage.getItem('ai_insight_uses') || 0),
      backtestUses: Number(localStorage.getItem('backtest_uses') || 0),
      watchlistCount: watchlist.length,
      loginStreak: streak.longestStreak,
      learningTermsMastered: mastery.filter(item => item.mastered).length,
      rsiTaps: learningProgress.rsi?.taps || 0,
      emaTaps: learningProgress.ema?.taps || 0,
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
