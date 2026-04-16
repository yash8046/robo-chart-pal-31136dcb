import { ArrowLeft, Trophy, Zap, Check, Lock, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { ACHIEVEMENTS, type AchievementCategory } from '@/lib/gamificationEngine';
import { useAchievementMigration } from '@/hooks/useAchievementMigration';
import CelebrationModal from '@/components/CelebrationModal';
import { useMemo } from 'react';

const CATEGORY_META: Record<AchievementCategory, { label: string; icon: string }> = {
  trading: { label: 'Trading', icon: '📊' },
  market: { label: 'Markets', icon: '🌎' },
  learning: { label: 'Learning', icon: '🧠' },
  features: { label: 'Features', icon: '⚙️' },
};

export default function ProfilePage() {
  const { user } = useAuth();
  const {
    xp, level, tag, progress, xpToNext,
    unlockedAchievements, celebration, dismissCelebration,
  } = useGamificationContext();

  // Run migration for older users
  useAchievementMigration();

  const { trades } = useTradingStore();

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Trader';
  const userInitial = userName.charAt(0).toUpperCase();

  const totalXP = xp;
  const completedCount = unlockedAchievements.length;
  const totalCount = ACHIEVEMENTS.length;

  const categories = useMemo(() => {
    return (['trading', 'market', 'learning', 'features'] as AchievementCategory[]).map(cat => ({
      cat,
      ...CATEGORY_META[cat],
      items: ACHIEVEMENTS.filter(a => a.category === cat),
    }));
  }, []);

  return (
    <div className="flex flex-col h-[100dvh] bg-background">
      <CelebrationModal event={celebration} onDismiss={dismissCelebration} />

      <div className="flex-1 overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]">
        {/* ─── Header ─── */}
        <div className="px-4 pt-3 safe-area-top">
          <div className="flex items-center gap-3 mb-4">
            <Link to="/" className="p-2 -ml-2 rounded-xl hover:bg-muted/20 active:scale-95 transition-transform">
              <ArrowLeft className="w-5 h-5 text-foreground" />
            </Link>
            <h1 className="text-sm font-semibold text-foreground">Achievements</h1>
          </div>
        </div>

        {/* ─── Profile Card ─── */}
        <div className="mx-4 mb-3 rounded-2xl p-4"
          style={{
            background: 'linear-gradient(135deg, rgba(20,30,48,0.9) 0%, rgba(10,15,25,0.95) 100%)',
            border: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="relative shrink-0">
              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary/30 to-primary/10 border border-primary/20 flex items-center justify-center">
                <span className="text-lg font-bold text-primary">{userInitial}</span>
              </div>
              <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary flex items-center justify-center border-2 border-background">
                <span className="text-[8px] font-extrabold text-primary-foreground">{level}</span>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground truncate">{userName}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="px-1.5 py-0.5 rounded-md bg-primary/15 text-primary text-[9px] font-bold">Lvl {level}</span>
                <span className="text-[9px] text-muted-foreground/50">•</span>
                <span className="text-[9px] text-muted-foreground/60 font-medium">{tag}</span>
              </div>
            </div>
          </div>

          {/* XP Bar */}
          <div className="space-y-1">
            <div className="relative h-2.5 rounded-full overflow-hidden"
              style={{ background: 'rgba(255,255,255,0.06)' }}
            >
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
                {xp.toLocaleString()} / {xpToNext.toLocaleString()} XP
              </span>
              <span className="text-primary/70 font-bold">{Math.round(progress)}%</span>
            </div>
          </div>
        </div>

        {/* ─── Summary Pills ─── */}
        <div className="flex gap-2 mx-4 mb-5">
          <SummaryPill icon={<Trophy className="w-3 h-3 text-primary" />} label="Completed" value={`${completedCount}/${totalCount}`} />
          <SummaryPill icon={<Zap className="w-3 h-3 text-warning" />} label="Total XP" value={totalXP.toLocaleString()} />
          <SummaryPill icon={<Sparkles className="w-3 h-3 text-gain" />} label="Trades" value={trades.length.toString()} />
        </div>

        {/* ─── Achievement Categories ─── */}
        <div className="px-4 space-y-5">
          {categories.map(({ cat, label, icon, items }) => (
            <div key={cat}>
              <p className="text-[10px] font-bold text-muted-foreground/60 uppercase tracking-widest mb-2.5">
                {icon} {label}
              </p>
              <div className="space-y-2">
                {items.map(ach => {
                  const unlocked = unlockedAchievements.includes(ach.id);
                  return (
                    <AchievementCard key={ach.id} achievement={ach} unlocked={unlocked} />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─── Summary Pill ─── */
function SummaryPill({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex-1 rounded-xl py-2 px-2.5 text-center"
      style={{
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.05)',
      }}
    >
      <div className="flex items-center justify-center gap-1 mb-0.5">{icon}</div>
      <p className="text-[11px] font-extrabold text-foreground font-mono">{value}</p>
      <p className="text-[8px] text-muted-foreground/40 uppercase tracking-wider">{label}</p>
    </div>
  );
}

/* ─── Achievement Card ─── */
function AchievementCard({ achievement, unlocked }: { achievement: typeof ACHIEVEMENTS[number]; unlocked: boolean }) {
  return (
    <div
      className={`relative flex items-center gap-3 rounded-xl p-3 transition-all duration-200 active:scale-[0.98] ${
        unlocked ? 'achievement-unlocked' : 'opacity-50'
      }`}
      style={{
        background: unlocked
          ? 'linear-gradient(135deg, rgba(20,35,50,0.8) 0%, rgba(15,25,40,0.9) 100%)'
          : 'rgba(255,255,255,0.02)',
        border: unlocked
          ? '1px solid rgba(56, 189, 148, 0.15)'
          : '1px solid rgba(255,255,255,0.04)',
        boxShadow: unlocked
          ? '0 0 20px rgba(56, 189, 148, 0.06)'
          : 'none',
      }}
    >
      {/* Icon */}
      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-lg"
        style={{
          background: unlocked ? 'rgba(56, 189, 148, 0.1)' : 'rgba(255,255,255,0.04)',
        }}
      >
        {achievement.icon}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-bold text-foreground leading-tight">{achievement.title}</p>
        <p className="text-[9px] text-muted-foreground/50 leading-snug mt-0.5">{achievement.description}</p>
        <div className="flex items-center gap-1 mt-1">
          <Zap className="w-2.5 h-2.5 text-primary/60" />
          <span className="text-[8px] font-bold text-primary/60">+{achievement.xpReward} XP</span>
        </div>
      </div>

      {/* Status */}
      <div className="shrink-0">
        {unlocked ? (
          <div className="w-6 h-6 rounded-full bg-gain/15 flex items-center justify-center"
            style={{ boxShadow: '0 0 8px rgba(56, 189, 148, 0.2)' }}
          >
            <Check className="w-3.5 h-3.5 text-gain" />
          </div>
        ) : (
          <div className="w-6 h-6 rounded-full bg-muted/10 flex items-center justify-center">
            <Lock className="w-3 h-3 text-muted-foreground/30" />
          </div>
        )}
      </div>
    </div>
  );
}
