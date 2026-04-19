import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useGamificationContext } from '@/contexts/GamificationContext';

/**
 * Scans historical trade data and unlocks any achievements the user
 * has already earned but weren't tracked (pre-gamification users).
 * Runs once per session on login. Considers BOTH stock + crypto trades.
 */
export function useAchievementMigration() {
  const { user } = useAuth();
  const { trades, positions } = useTradingStore();
  const { trades: cryptoTrades } = useCryptoStore();
  const { unlockedAchievements, unlockAchievement, streak } = useGamificationContext();
  const ranRef = useRef(false);

  useEffect(() => {
    if (!user || ranRef.current) return;
    if (trades.length === 0 && cryptoTrades.length === 0) return;
    ranRef.current = true;

    // Combined trades (stocks + crypto), sorted chronologically for win-streak math
    const combined = [
      ...trades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
      ...cryptoTrades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
    ].sort((a, b) => a.timestamp - b.timestamp);

    const totalTrades = combined.length;
    const realizedPnl = combined.reduce((s, t) => s + (t.pnl || 0), 0);
    const unrealizedPnl = positions.reduce((s, p) => s + (p.currentPrice - p.entryPrice) * p.quantity, 0);
    const totalPnl = realizedPnl + unrealizedPnl;

    const isIndian = (s: string) => s.endsWith('.NS') || s.endsWith('.BO');
    const hasUS = trades.some(t => !isIndian(t.symbol));
    const hasIndian = trades.some(t => isIndian(t.symbol));
    const hasCrypto = cryptoTrades.length > 0;

    // Compute win streak across all trades (chronological)
    let maxStreak = 0, currentStreak = 0;
    for (const t of combined) {
      if ((t.pnl || 0) > 0) { currentStreak++; maxStreak = Math.max(maxStreak, currentStreak); }
      else { currentStreak = 0; }
    }

    const checks: [string, boolean][] = [
      ['first_trade', totalTrades >= 1],
      ['trades_10', totalTrades >= 10],
      ['trades_50', totalTrades >= 50],
      ['trades_100', totalTrades >= 100],
      ['profit_10k', totalPnl >= 10000],
      ['profit_1l', totalPnl >= 100000],
      ['profit_10l', totalPnl >= 1000000],
      ['win_streak_3', maxStreak >= 3],
      ['win_streak_5', maxStreak >= 5],
      ['us_first_trade', hasUS],
      ['multi_market', hasUS && hasIndian],
      ['crypto_trader', hasCrypto],
      // Streak achievements
      ['streak_7', streak.longestStreak >= 7],
      ['streak_14', streak.longestStreak >= 14],
    ];

    (async () => {
      for (const [id, earned] of checks) {
        if (earned && !unlockedAchievements.includes(id)) {
          await unlockAchievement(id);
        }
      }
    })();
  }, [user, trades, cryptoTrades, positions, unlockedAchievements, unlockAchievement, streak]);
}
