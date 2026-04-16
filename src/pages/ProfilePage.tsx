import { ArrowLeft, Star, Trophy, Sparkles, TrendingUp, BarChart3, Zap } from 'lucide-react';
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
  const { positions, trades } = useTradingStore();

  const categories = ['trading', 'market', 'learning', 'features'] as AchievementCategory[];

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
        {/* Header */}
        <div className="relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-b from-primary/6 via-transparent to-transparent" />

          <div className="relative px-4 pt-3 pb-4 safe-area-top">
            <div className="flex items-center justify-between mb-4">
              <Link to="/" className="p-2 -ml-2 rounded-xl hover:bg-muted/20 active:scale-95 transition-transform">
                <ArrowLeft className="w-5 h-5 text-foreground" />
              </Link>
              <span className="text-sm font-semibold text-foreground">Achievements</span>
              <div className="w-9" />
            </div>

            {/* Avatar + level */}
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-16 h-16 rounded-full bg-gradient-to-br from-primary/30 to-primary/5 border border-primary/20 flex items-center justify-center">
                  <span className="text-2xl font-bold text-primary">{userInitial}</span>
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-primary flex items-center justify-center border-2 border-background">
                  <span className="text-[9px] font-extrabold text-primary-foreground">{level}</span>
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <h1 className="text-lg font-bold text-foreground truncate">{userName}</h1>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="px-2 py-0.5 rounded-full bg-primary/12 text-primary text-[9px] font-bold">Level {level}</span>
                  <span className="text-[9px] text-muted-foreground/40">•</span>
                  <span className="text-[9px] text-muted-foreground/50 font-semibold">{tag}</span>
                </div>
                {/* XP bar */}
                <div className="mt-2 space-y-0.5">
                  <div className="h-2 rounded-full bg-muted/40 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-primary to-primary/60 transition-all duration-700"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[8px] text-muted-foreground/40">
                    <span>{xp.toLocaleString()} XP</span>
                    <span>{level < 100 ? `${xpToNext.toLocaleString()} XP to next` : 'MAX'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] space-y-4">
          {/* Stats grid */}
          <div className="grid grid-cols-4 gap-1.5">
            <MiniStat label="Trades" value={totalTrades} icon={<BarChart3 className="w-3.5 h-3.5 text-primary" />} />
            <MiniStat label="Win %" value={winRate} suffix="%" icon={<TrendingUp className="w-3.5 h-3.5 text-gain" />} />
            <MiniStat label="Badges" value={unlockedAchievements.length} icon={<Trophy className="w-3.5 h-3.5 text-warning" />} />
            <MiniStat label="Level" value={level} icon={<Star className="w-3.5 h-3.5 text-primary" />} />
          </div>

          {/* P&L card */}
          <div
            className="rounded-2xl p-4"
            style={{
              background: 'hsl(222 30% 100% / 0.03)',
              border: '1px solid hsl(222 30% 100% / 0.06)',
            }}
          >
            <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wider font-semibold mb-1">Total P&L (Simulation)</p>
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
                          className={`rounded-xl p-3 transition-all ${
                            unlocked
                              ? 'border border-primary/20'
                              : 'border border-border/10 opacity-40'
                          }`}
                          style={{
                            background: unlocked
                              ? 'hsl(222 30% 100% / 0.04)'
                              : 'hsl(222 30% 100% / 0.015)',
                          }}
                        >
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="text-base">{ach.icon}</span>
                            <span className="text-[10px] font-bold text-foreground leading-tight">{ach.title}</span>
                          </div>
                          <p className="text-[8px] text-muted-foreground/50 leading-snug">{ach.description}</p>
                          {unlocked && (
                            <div className="mt-1.5 flex items-center gap-0.5 text-[8px] font-bold text-primary">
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

function MiniStat({ label, value, suffix, icon }: { label: string; value: number; suffix?: string; icon: React.ReactNode }) {
  return (
    <div
      className="rounded-xl p-2.5 text-center space-y-1"
      style={{
        background: 'hsl(222 30% 100% / 0.03)',
        border: '1px solid hsl(222 30% 100% / 0.06)',
      }}
    >
      <div className="flex justify-center">{icon}</div>
      <p className="text-xs font-extrabold text-foreground font-mono">
        <AnimatedNumber value={value} format={v => `${Math.round(v)}${suffix || ''}`} className="" />
      </p>
      <p className="text-[8px] text-muted-foreground/50 uppercase tracking-wider">{label}</p>
    </div>
  );
}
