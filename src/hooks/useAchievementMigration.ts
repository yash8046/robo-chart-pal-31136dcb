import { useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { ACHIEVEMENTS } from '@/lib/gamificationEngine';
import { getAchievementProgress, type AchievementStats } from '@/lib/achievementProgress';
import { getUserCounter } from '@/lib/userLocalStorage';
import { getOverallMastery, getLearningProgress } from '@/lib/tradingEducation';
import { calculateTradingProfit } from '@/lib/tradingProfit';
import { buildLearningStats, buildExtendedTrackingStats } from '@/lib/achievementStatsBuilder';
import { useAchievementProfit } from '@/hooks/useAchievementProfit';
import { useSipTransactions } from '@/hooks/useSipData';
import { buildAllTrades } from '@/lib/tradeCounting';
import { countTradeMarkets, useSymbolDirectory } from '@/lib/tradeMarkets';
import type { TrackingKey } from '@/lib/userLocalStorage';

interface AchievementMigrationArgs {
  loading: boolean;
  trackingVersion: number;
  unlockedAchievements: string[];
  unlockAchievement: (id: string) => Promise<void>;
  level: number;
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
  trackingVersion,
  unlockedAchievements,
  unlockAchievement,
  level,
  streak,
}: AchievementMigrationArgs) {
  const { user } = useAuth();
  const { trades, positions, watchlist, watchlistLoaded } = useTradingStore(useShallow((s) => ({ trades: s.trades, positions: s.positions, watchlist: s.watchlist, watchlistLoaded: s.watchlistLoaded })));
  const { trades: cryptoTrades, positions: cryptoPositions } = useCryptoStore(useShallow((s) => ({ trades: s.trades, positions: s.positions })));
  const profitWatermark = useAchievementProfit();
  const directory = useSymbolDirectory();
  const { data: sipTransactions = [] } = useSipTransactions();
  const syncingRef = useRef(false);
  const lastAttemptRef = useRef('');

  const stats: AchievementStats = useMemo(() => {
    const gc = (key: TrackingKey) => user ? getUserCounter(user.id, key) : 0;
    // Trade milestones count every executed order: stocks, crypto AND SIP
    // (buys + sells, both asset classes) — see src/lib/tradeCounting.ts.
    const combinedTrades = buildAllTrades({
      stockTrades: trades,
      cryptoTrades,
      sipTransactions,
    });

    const { usMarketTrades, marketsTraded } = countTradeMarkets(trades, cryptoTrades.length, directory);

    const mastery = getOverallMastery();
    const learningProgress = getLearningProgress();
    const stockProfit = calculateTradingProfit(trades, positions);
    const cryptoProfit = calculateTradingProfit(cryptoTrades, cryptoPositions.map(p => ({
      entryPrice: p.entryPrice,
      currentPrice: p.currentPrice,
      quantity: p.quantity,
    })));

    const liveCurrentProfit = stockProfit.totalProfit + cryptoProfit.totalProfit;
    // totalProfit drives milestone unlocks → use the monotonic watermark so it
    // never decreases when unrealized P&L dips. Fall back to live if the
    // server-side value hasn't loaded yet.
    const watermarkProfit = Math.max(profitWatermark.highest, liveCurrentProfit);

    return {
      totalTrades: combinedTrades.length,
      winningStreak: computeMaxWinStreak(combinedTrades),
      totalProfit: watermarkProfit,
      currentProfit: liveCurrentProfit,
      usMarketTrades,
      cryptoTrades: cryptoTrades.length,
      marketsTraded,
      aiInsightUses: gc('ai_insight_uses'),
      backtestUses: gc('backtest_uses'),
      watchlistCount: watchlist.length,
      loginStreak: streak.longestStreak,
      learningTermsMastered: mastery.filter(item => item.mastered).length,
      learningTermsTotal: mastery.length,
      rsiTaps: learningProgress.rsi?.taps || 0,
      adxTaps: learningProgress.adx?.taps || 0,
      longTrades: trades.filter(t => (t as any).side === 'long' || (t as any).side === 'buy').length,
      shortTrades: trades.filter(t => (t as any).side === 'short' || (t as any).side === 'sell').length,
      drawingUses: gc('drawing_uses'),
      indicatorUses: gc('indicator_uses'),
      sipCount: gc('sip_count'),
      strategyUses: gc('strategy_uses'),
      exportUses: gc('export_uses'),
      priceAlertCount: gc('price_alert_count'),
      fullscreenUses: gc('fullscreen_uses'),
      explainChartUses: gc('explain_chart_uses'),
      stocksViewed: gc('stocks_viewed_count'),
      level, // gates level_5/10/25/50/100 achievements
      ...buildLearningStats(),
      ...buildExtendedTrackingStats(user?.id),
    };
  }, [trades, positions, cryptoTrades, cryptoPositions, sipTransactions, watchlist, directory, streak.longestStreak, user, level, trackingVersion, profitWatermark.highest]);

  // Push live profit up to the server watermark when it exceeds it.
  // Throttled inside the hook to once every 30s.
  useEffect(() => {
    if (!user || !profitWatermark.loaded) return;
    profitWatermark.syncFromLocal(stats.currentProfit ?? 0);
  }, [user, profitWatermark, stats.currentProfit]);

  useEffect(() => {
    if (!user || loading || syncingRef.current) return;
    // Never back-fill before THIS account's own data has hydrated from the
    // server, or a freshly signed-in account can inherit whatever is still in
    // memory and unlock achievements it never earned.
    if (!watchlistLoaded || !profitWatermark.loaded) return;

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
  }, [user, loading, stats, unlockedAchievements, unlockAchievement, watchlistLoaded, profitWatermark.loaded]);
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
