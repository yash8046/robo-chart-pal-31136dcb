import { ArrowLeft, Star, Trophy, Target, Sparkles, TrendingUp, BarChart3, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { ACHIEVEMENTS, type AchievementCategory } from '@/lib/gamificationEngine';
import CelebrationModal from '@/components/CelebrationModal';
import AnimatedNumber from '@/components/AnimatedNumber';

const CATEGORY_LABELS: Record<AchievementCategory, string> = {
  trading: '🟢 Trading',
  market: '🌎 Market',
  learning: '🧠 Learning',
  features: '⚙️ Features',
};

export default function ProfilePage() {
  const { user } = useAuth();
  const {
    xp, level, tag, progress, xpToNext,
    unlockedAchievements, celebration, dismissCelebration,
  } = useGamificationContext();
  const { positions, trades, balance, initialBalance } = useTradingStore();

  const categories = ['trading', 'market', 'learning', 'features'] as AchievementCategory[];

  // Trading stats
  const totalTrades = trades.length;
  const winningTrades = trades.filter(t => (t.pnl || 0) > 0).length;
  const winRate = totalTrades > 0 ? Math.round((winningTrades / totalTrades) * 100) : 0;
  const realizedPnl = trades.reduce((sum, t) => sum + (t.pnl || 0), 0);
  const unrealizedPnl = positions.reduce((sum, p) => sum + (p.currentPrice - p.entryPrice) * p.quantity, 0);
  const totalPnl = realizedPnl + unrealizedPnl;

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Trader';
  const userInitial = userName.charAt(0).toUpperCase();

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
      <CelebrationModal event={celebration} onDismiss={dismissCelebration} />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-thin">
        {/* Hero Header */}
        <div className="relative overflow-hidden">
          {/* Background glow */}
          <div className="absolute inset-0 bg-gradient-to-b from-primary/8 via-transparent to-transparent" />
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[300px] h-[200px] bg-primary/5 rounded-full blur-[80px]" />

          <div className="relative px-4 pt-4 pb-6 safe-area-top">
            {/* Nav */}
            <div className="flex items-center justify-between mb-6">
              <Link to="/" className="p-2 -ml-2 rounded-xl hover:bg-muted/20 active:scale-95 transition-transform">
                <ArrowLeft className="w-5 h-5 text-foreground" />
              </Link>
              <span className="text-sm font-semibold text-foreground">Profile</span>
              <div className="w-9" />
            </div>

            {/* Avatar + Level */}
            <div className="flex flex-col items-center">
              <div className="relative mb-3">
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-primary/30 to-primary/5 border-2 border-primary/20 flex items-center justify-center shadow-[0_0_30px_hsl(var(--primary)/0.15)]">
                  <span className="text-3xl font-bold text-primary">{userInitial}</span>
                </div>
                {/* Level badge */}
                <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-primary flex items-center justify-center border-2 border-background shadow-lg">
                  <span className="text-[11px] font-extrabold text-primary-foreground">{level}</span>
                </div>
              </div>

              <h1 className="text-lg font-bold text-foreground mb-0.5">{userName}</h1>
              <div className="flex items-center gap-2 mb-3">
                <span className="px-3 py-1 rounded-full bg-primary/12 text-primary text-[10px] font-bold">{tag}</span>
                <span className="text-[10px] text-muted-foreground/50 font-mono">{xp.toLocaleString()} XP</span>
              </div>

              {/* XP Progress */}
              <div className="w-full max-w-[280px] space-y-1">
                <div className="flex justify-between text-[9px] text-muted-foreground/50">
                  <span>Level {level}</span>
                  <span>{level < 100 ? `${Math.round(progress)}%` : 'MAX'}</span>
                  <span>Level {Math.min(level + 1, 100)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-muted/40 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary to-primary/60 transition-all duration-700 ease-out"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                {level < 100 && (
                  <p className="text-[8px] text-muted-foreground/40 text-center">
                    {xpToNext - xp} XP to Level {level + 1}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] space-y-5">
          {/* Stats Grid */}
          <div className="grid grid-cols-4 gap-2">
            <StatCard label="Trades" value={totalTrades} icon={<BarChart3 className="w-3 h-3 text-primary" />} />
            <StatCard label="Win Rate" value={winRate} suffix="%" icon={<TrendingUp className="w-3 h-3 text-gain" />} />
            <StatCard label="Badges" value={unlockedAchievements.length} icon={<Trophy className="w-3 h-3 text-warning" />} />
            <StatCard label="Level" value={level} icon={<Star className="w-3 h-3 text-primary" />} />
          </div>

          {/* P&L Card */}
          <div className="glass-surface rounded-2xl p-4">
            <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold mb-2">Total P&L (Simulation)</p>
            <AnimatedNumber
              value={totalPnl}
              format={v => `${v >= 0 ? '+' : ''}₹${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
              className={`font-mono text-xl font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}
            />
          </div>

          {/* Achievements */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Trophy className="w-4 h-4 text-primary/60" />
              <h2 className="text-xs font-bold text-foreground uppercase tracking-wider">Achievements</h2>
              <span className="ml-auto text-[10px] text-muted-foreground/40 font-mono">
                {unlockedAchievements.length}/{ACHIEVEMENTS.length}
              </span>
            </div>

            {categories.map(cat => {
              const items = ACHIEVEMENTS.filter(a => a.category === cat);
              return (
                <div key={cat} className="mb-4">
                  <p className="text-[10px] font-semibold text-muted-foreground/60 mb-2">{CATEGORY_LABELS[cat]}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map(ach => {
                      const unlocked = unlockedAchievements.includes(ach.id);
                      return (
                        <div
                          key={ach.id}
                          className={`rounded-2xl p-3 transition-all ${
                            unlocked
                              ? 'glass-surface border border-primary/20 shadow-[0_0_12px_hsl(var(--primary)/0.06)]'
                              : 'bg-card/20 border border-border/10 opacity-40'
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-lg">{ach.icon}</span>
                            <span className="text-[10px] font-bold text-foreground leading-tight">{ach.title}</span>
                          </div>
                          <p className="text-[8px] text-muted-foreground/50 leading-snug">{ach.description}</p>
                          {unlocked && (
                            <div className="mt-1.5 flex items-center gap-1 text-[8px] font-bold text-primary">
                              <Zap className="w-2.5 h-2.5" />
                              +{ach.xpReward} XP
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, suffix, icon }: { label: string; value: number; suffix?: string; icon: React.ReactNode }) {
  return (
    <div className="glass-surface rounded-2xl p-2.5 text-center space-y-1">
      <div className="flex justify-center">{icon}</div>
      <p className="text-sm font-extrabold text-foreground font-mono">
        <AnimatedNumber value={value} format={v => `${Math.round(v)}${suffix || ''}`} className="" />
      </p>
      <p className="text-[7px] text-muted-foreground/50 uppercase tracking-wider">{label}</p>
    </div>
  );
}
