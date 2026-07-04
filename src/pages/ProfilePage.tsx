import { ArrowLeft, Trophy, Zap, Check, Lock, Flame, ChevronDown, ChevronUp } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { ACHIEVEMENTS, type AchievementCategory, getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { getAchievementProgress, formatProgressLabel, type AchievementStats } from '@/lib/achievementProgress';
import { localizeMoneyText } from '@/lib/localizeMoneyText';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { getOverallMastery, getLearningProgress } from '@/lib/tradingEducation';
import { getUserCounter } from '@/lib/userLocalStorage';
import { calculateTradingProfit } from '@/lib/tradingProfit';
import { buildLearningStats, buildExtendedTrackingStats } from '@/lib/achievementStatsBuilder';
import AchievementIcon from '@/components/AchievementIcon';
import { useAchievementProfit } from '@/hooks/useAchievementProfit';

import AvatarPicker from '@/components/AvatarPicker';
import ProfileSettingsSection from '@/components/settings/ProfileSettingsSection';

import { useEffect, useMemo, useState } from 'react';
import { useSipTransactions } from '@/hooks/useSipData';
import { useSubscription } from '@/hooks/useSubscription';

const CATEGORY_META: Record<AchievementCategory, { label: string; iconName: string }> = {
  trading: { label: 'Trading', iconName: 'bar-chart-3' },
  market: { label: 'Markets', iconName: 'globe' },
  learning: { label: 'Learning', iconName: 'brain' },
  features: { label: 'Features', iconName: 'settings' },
};

export default function ProfilePage() {
  useActiveCurrency();
  const { user } = useAuth();
  const {
    xp, level, tag, progress, xpToNext, xpInLevel,
    unlockedAchievements, streak, trackFeatureUse, trackingVersion,
  } = useGamificationContext();
  const { subscription } = useSubscription();
  // Unified streak = daily reward claim streak (same source as Credits page).
  // Login-based user_streaks was showing a different number than the reward
  // page, which confused users. One source of truth: user_subscriptions.daily_reward_streak.
  const rewardStreak = Math.max(0, Number(subscription?.daily_reward_streak ?? 0));
  const { trades, positions, watchlist } = useTradingStore();
  const { trades: cryptoTrades, positions: cryptoPositions } = useCryptoStore();
  const { data: sipTransactions = [] } = useSipTransactions();
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({});
  const profitWatermark = useAchievementProfit();

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Trader';
  const avatarPresetId = getCurrentAvatarPresetId(user);
  const avatarPreset = getAvatarPreset(avatarPresetId);

  const completedCount = unlockedAchievements.length;
  const totalCount = ACHIEVEMENTS.length;
  const overallPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const toggleCat = (cat: string) => setExpandedCats(prev => ({ ...prev, [cat]: !prev[cat] }));

  // Track profile visit once per session (counter only goes up once because rule is target=1)
  useEffect(() => {
    if (user) trackFeatureUse('profile_visits').catch(() => {});
  }, [user, trackFeatureUse]);

  // ─── Compute live progress stats for achievements ───
  const stats: AchievementStats = useMemo(() => {
    const combinedTrades = [
      ...trades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
      ...cryptoTrades.map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
      ...sipTransactions.map(t => ({ pnl: 0, timestamp: new Date(t.executed_at).getTime() })),
    ].sort((a, b) => a.timestamp - b.timestamp);

    const stockProfit = calculateTradingProfit(trades, positions);
    const cryptoProfit = calculateTradingProfit(cryptoTrades, cryptoPositions.map(p => ({
      entryPrice: p.entryPrice,
      currentPrice: p.currentPrice,
      quantity: p.quantity,
    })));
    // Achievements track REALIZED profit only (locked-in trades). Unrealized
    // PnL flips with price ticks so it can't drive milestone unlocks.
    const liveCurrentProfit = stockProfit.realizedProfit + cryptoProfit.realizedProfit;
    // Milestone unlocks must be monotonic — use the high-water mark (seeded
    // from `profiles.highest_achievement_profit`). Falls back to live if the
    // watermark hasn't loaded yet.
    const totalProfit = Math.max(profitWatermark.highest, liveCurrentProfit);
    const safeWatchlist = watchlist ?? [];
    const usSymbols = new Set(
      safeWatchlist.filter(w => !w.yahooSymbol?.endsWith('.NS') && !w.yahooSymbol?.endsWith('.BO') && !w.yahooSymbol?.startsWith('^')).map(w => w.symbol)
    );
    const inSymbols = new Set(
      safeWatchlist.filter(w => w.yahooSymbol?.endsWith('.NS') || w.yahooSymbol?.endsWith('.BO')).map(w => w.symbol)
    );
    const isUsSymbol = (sym: string) => {
      if (usSymbols.has(sym)) return true;
      if (inSymbols.has(sym)) return false;
      return /^[A-Z]{1,5}$/.test(sym);
    };
    const usMarketTrades = trades.filter(t => isUsSymbol(t.symbol)).length;
    const inMarketTrades = trades.length - usMarketTrades;
    const marketsTraded =
      (inMarketTrades > 0 ? 1 : 0) +
      (usMarketTrades > 0 ? 1 : 0) +
      (cryptoTrades.length > 0 ? 1 : 0);
    const mastery = getOverallMastery();
    const learningTermsMastered = mastery.filter(m => m.mastered).length;
    const learnRaw = getLearningProgress();
    return {
      totalTrades: combinedTrades.length,
      winningStreak: computeWinStreak(combinedTrades),
      totalProfit,
      currentProfit: liveCurrentProfit,
      usMarketTrades,
      cryptoTrades: cryptoTrades.length,
      marketsTraded,
      aiInsightUses: user ? getUserCounter(user.id, 'ai_insight_uses') : 0,
      backtestUses: user ? getUserCounter(user.id, 'backtest_uses') : 0,
      watchlistCount: safeWatchlist.length,
      loginStreak: streak.currentStreak,
      learningTermsMastered,
      learningTermsTotal: mastery.length,
      rsiTaps: learnRaw.rsi?.taps || 0,
      adxTaps: learnRaw.adx?.taps || 0,
      longTrades: trades.filter(t => t.side === 'buy').length,
      shortTrades: trades.filter(t => t.side === 'sell').length,
      drawingUses: user ? getUserCounter(user.id, 'drawing_uses') : 0,
      indicatorUses: user ? getUserCounter(user.id, 'indicator_uses') : 0,
      sipCount: user ? getUserCounter(user.id, 'sip_count') : 0,
      strategyUses: user ? getUserCounter(user.id, 'strategy_uses') : 0,
      exportUses: user ? getUserCounter(user.id, 'export_uses') : 0,
      priceAlertCount: user ? getUserCounter(user.id, 'price_alert_count') : 0,
      fullscreenUses: user ? getUserCounter(user.id, 'fullscreen_uses') : 0,
      explainChartUses: user ? getUserCounter(user.id, 'explain_chart_uses') : 0,
      stocksViewed: user ? getUserCounter(user.id, 'stocks_viewed_count') : 0,
      missionsCompleted: user ? getUserCounter(user.id, 'missions_completed') : 0,
      level,
      ...buildLearningStats(),
      ...buildExtendedTrackingStats(user?.id),
    };
  }, [trades, positions, cryptoTrades, cryptoPositions, sipTransactions, watchlist, streak.currentStreak, user, level, trackingVersion, profitWatermark.highest]);

  // Sync live profit up to the server watermark whenever it grows.
  useEffect(() => {
    if (!user || !profitWatermark.loaded) return;
    profitWatermark.syncFromLocal(stats.currentProfit ?? 0);
  }, [user, profitWatermark, stats.currentProfit]);

  const categories = useMemo(() => {
    return (['trading', 'market', 'learning', 'features'] as AchievementCategory[]).map(cat => {
      const items = ACHIEVEMENTS.filter(a => a.category === cat);
      const unlocked = items.filter(a => unlockedAchievements.includes(a.id)).length;
      return { cat, ...CATEGORY_META[cat], items, unlocked, total: items.length };
    });
  }, [unlockedAchievements]);

  return (
    <DesktopLayout>
    <div className="flex flex-col h-[100dvh] bg-background">
      <div className="flex-1 overflow-y-auto pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
        {/* ─── Header ─── */}
        <div className="px-4 pt-3 safe-area-top">
          <div className="flex items-center gap-3 mb-4">
            <Link to="/" className="p-2 -ml-2 rounded-xl hover:bg-muted/20 active:scale-95 transition-transform">
              <ArrowLeft className="w-5 h-5 text-foreground" />
            </Link>
            <h1 className="text-sm font-semibold text-foreground">Profile & Achievements</h1>
          </div>
        </div>

        {/* ─── Profile Card ─── */}
        <div className="mx-4 mb-3 rounded-2xl p-4" style={{
          background: 'linear-gradient(135deg, hsl(var(--card) / 0.96) 0%, hsl(var(--secondary) / 0.72) 100%)',
          border: '1px solid hsl(var(--border) / 0.5)',
        }}>
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => setShowAvatarPicker(true)} className="relative shrink-0 group">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${avatarPreset.gradient} border border-primary/20 flex items-center justify-center transition-transform group-active:scale-95`}>
                <AchievementIcon name={avatarPreset.icon} className="w-6 h-6 text-primary" />
              </div>
              <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary flex items-center justify-center border-2 border-background">
                <span className="text-[8px] font-extrabold text-primary-foreground">{level}</span>
              </div>
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground truncate">{userName}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="px-1.5 py-0.5 rounded-md bg-primary/15 text-primary text-[9px] font-bold">Lvl {level}</span>
                <span className="text-[9px] text-muted-foreground/50">•</span>
                <span className="text-[9px] text-muted-foreground/60 font-medium">{tag}</span>
              </div>
            </div>
            {streak.currentStreak > 0 && (
              <div className="flex items-center gap-1 px-2 py-1 rounded-lg" style={{
                background: 'linear-gradient(135deg, rgba(251,146,60,0.15), rgba(251,146,60,0.05))',
                border: '1px solid rgba(251,146,60,0.2)',
              }}>
                <Flame className="w-3.5 h-3.5 text-orange-400" fill="currentColor" />
                <span className="text-[10px] font-bold text-orange-400">{streak.currentStreak}</span>
              </div>
            )}
          </div>

          {/* XP Bar */}
          <div className="space-y-1">
            <div className="relative h-2.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
              <div
                className="absolute inset-y-0 left-0 rounded-full transition-all duration-1000 ease-out"
                style={{
                  width: `${Math.max(2, progress)}%`,
                  background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.6))',
                  boxShadow: '0 0 12px hsl(var(--primary) / 0.4)',
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[9px]">
              <span className="text-muted-foreground/50 font-mono">
                {Math.max(0, xp).toLocaleString()} / {Math.max(0, xp - xpInLevel + xpToNext).toLocaleString()} XP
              </span>
              <span className="text-primary/70 font-bold">{Math.round(Math.max(0, progress))}%</span>
            </div>
          </div>
        </div>

        {/* ─── Summary Pills ─── */}
        <div className="flex gap-2 mx-4 mb-4">
          <SummaryPill icon={<Trophy className="w-3 h-3 text-primary" />} label="Completed" value={`${completedCount}/${totalCount}`} />
          <SummaryPill icon={<Zap className="w-3 h-3 text-yellow-400" />} label="Total XP" value={xp.toLocaleString()} />
          <SummaryPill icon={<Flame className="w-3 h-3 text-orange-400" />} label="Streak" value={`${streak.currentStreak}d`} />
        </div>

        {/* ─── Profile Details (editable) ─── */}
        <ProfileSettingsSection showAppearance={false} />


        {/* ─── Overall Achievement Progress ─── */}
        <div className="mx-4 mt-4 mb-3 rounded-2xl p-4" style={{
          background: 'linear-gradient(135deg, hsl(var(--card) / 0.96) 0%, hsl(var(--secondary) / 0.72) 100%)',
          border: '1px solid hsl(var(--border) / 0.5)',
        }}>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-primary" />
              <p className="text-xs font-bold text-foreground">Achievement Progress</p>
            </div>
            <span className="text-[10px] font-bold text-primary">{overallPercent}%</span>
          </div>
          <div className="relative h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <div
              className="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
              style={{
                width: `${Math.max(2, overallPercent)}%`,
                background: 'linear-gradient(90deg, #3b82f6 0%, #22d3ee 100%)',
              }}
            />
          </div>
          <p className="text-[9px] text-muted-foreground/50 mt-1.5 font-mono">{completedCount} of {totalCount} achievements unlocked</p>
        </div>

        {/* ─── Achievement Categories (Collapsible) ─── */}
        <div className="px-4 space-y-2 mt-2 mb-4">
          {categories.map(({ cat, label, iconName, items, unlocked, total }) => {
            const isExpanded = expandedCats[cat] ?? false;
            const catPercent = total > 0 ? Math.round((unlocked / total) * 100) : 0;
            return (
              <div key={cat} className="rounded-xl overflow-hidden" style={{
                background: 'hsl(var(--card) / 0.72)',
                border: '1px solid hsl(var(--border) / 0.45)',
              }}>
                {/* Category Header */}
                <button
                  onClick={() => toggleCat(cat)}
                  className="w-full flex items-center gap-2.5 px-3.5 py-3 active:scale-[0.99] transition-transform"
                >
                  <AchievementIcon name={iconName} className="w-4 h-4 text-primary/70" />
                  <div className="flex-1 min-w-0 text-left">
                    <div className="flex items-center gap-2">
                      <p className="text-[11px] font-bold text-foreground">{label}</p>
                      <span className="text-[9px] text-muted-foreground/50 font-mono">{unlocked}/{total}</span>
                    </div>
                    <div className="relative h-1 rounded-full overflow-hidden mt-1" style={{ background: 'rgba(255,255,255,0.06)' }}>
                      <div
                        className="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(2, catPercent)}%`,
                          background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.6))',
                        }}
                      />
                    </div>
                  </div>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 text-muted-foreground/40 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/40 shrink-0" />
                  )}
                </button>

                {/* Achievements List */}
                {isExpanded && (
                  <div className="px-3 pb-3 space-y-2">
                    {items.map(ach => {
                      const isUnlocked = unlockedAchievements.includes(ach.id);
                      const prog = getAchievementProgress(ach, stats, isUnlocked);
                      return <AchievementCard key={ach.id} achievement={ach} unlocked={isUnlocked} progress={prog} />;
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ─── App Version ─── */}
        <div className="px-4 pb-6 pt-2">
          <p className="text-center text-[10px] text-muted-foreground/40 font-mono">
            Algo Insight v5.0 • Build 50
          </p>
        </div>
      </div>

      {showAvatarPicker && <AvatarPicker onClose={() => setShowAvatarPicker(false)} />}
    </div>
    </DesktopLayout>
  );
}

/* ─── Summary Pill ─── */
function SummaryPill({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex-1 rounded-xl py-2 px-2.5 text-center" style={{
      background: 'hsl(var(--card) / 0.72)',
      border: '1px solid hsl(var(--border) / 0.45)',
    }}>
      <div className="flex items-center justify-center gap-1 mb-0.5">{icon}</div>
      <p className="text-[11px] font-extrabold text-foreground font-mono">{value}</p>
      <p className="text-[8px] text-muted-foreground/40 uppercase tracking-wider">{label}</p>
    </div>
  );
}

/* ─── Win streak helper ─── */
function computeWinStreak(trades: { pnl?: number }[]): number {
  let streak = 0;
  for (const t of trades) {
    if (t.pnl == null) continue;
    if (t.pnl > 0) streak++;
    else break;
  }
  return streak;
}

/* ─── Achievement Card ─── */
function AchievementCard({ achievement, unlocked, progress }: {
  achievement: typeof ACHIEVEMENTS[number];
  unlocked: boolean;
  progress: { current: number; target: number; percent: number; unit?: string };
}) {
  const showBar = !unlocked && progress.target > 1;
  return (
    <div
      className={`relative flex items-center gap-3 rounded-xl p-3 transition-all duration-200 active:scale-[0.98] ${
        unlocked ? '' : 'opacity-90'
      }`}
      style={{
        background: unlocked
          ? 'linear-gradient(135deg, hsl(var(--primary) / 0.09) 0%, hsl(var(--card) / 0.92) 100%)'
          : 'hsl(var(--card) / 0.7)',
        border: unlocked
          ? '1px solid hsl(172 66% 50% / 0.15)'
          : '1px solid hsl(var(--border) / 0.42)',
        boxShadow: unlocked
          ? '0 0 20px hsl(172 66% 50% / 0.06)'
          : 'none',
      }}
    >
      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{
        background: unlocked ? 'hsl(172 66% 50% / 0.1)' : 'hsl(var(--muted) / 0.45)',
      }}>
        <AchievementIcon
          name={achievement.icon}
          className={`w-4.5 h-4.5 ${unlocked ? 'text-primary' : 'text-muted-foreground/50'}`}
          size={18}
          strokeWidth={unlocked ? 2 : 1.5}
        />
      </div>

      <div className="flex-1 min-w-0">
        <p className={`text-[11px] font-bold leading-tight ${unlocked ? 'text-foreground' : 'text-foreground/80'}`}>
          {localizeMoneyText(achievement.title)}
        </p>
        <p className="text-[9px] text-muted-foreground/60 leading-snug mt-0.5">{localizeMoneyText(achievement.description)}</p>

        {showBar && (
          <div className="mt-1.5">
            <div className="relative h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
              <div
                className="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
                style={{
                  width: `${Math.max(2, progress.percent)}%`,
                  background: 'linear-gradient(90deg, #3b82f6 0%, #22d3ee 100%)',
                }}
              />
            </div>
            <div className="flex items-center justify-between mt-0.5">
              <span className="text-[8px] font-mono text-muted-foreground/60">
                {formatProgressLabel(progress)}
              </span>
              <span className="text-[8px] font-bold text-primary/70">{Math.round(progress.percent)}%</span>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1 mt-1">
          <Zap className="w-2.5 h-2.5 text-primary/60" />
          <span className="text-[8px] font-bold text-primary/60">+{achievement.xpReward} XP</span>
        </div>
      </div>

      <div className="shrink-0">
        {unlocked ? (
          <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{
            background: 'hsl(172 66% 50% / 0.15)',
            boxShadow: '0 0 8px hsl(172 66% 50% / 0.2)',
          }}>
            <Check className="w-3.5 h-3.5 text-primary" />
          </div>
        ) : (
          <div className="w-6 h-6 rounded-full bg-muted/10 flex items-center justify-center">
            <Lock className="w-3 h-3 text-muted-foreground/40" />
          </div>
        )}
      </div>
    </div>
  );
}
