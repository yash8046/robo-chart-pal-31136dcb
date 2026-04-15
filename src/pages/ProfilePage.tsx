import { ArrowLeft, Star, Trophy, Target, Sparkles, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { ACHIEVEMENTS, type AchievementCategory } from '@/lib/gamificationEngine';
import CelebrationModal from '@/components/CelebrationModal';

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

  const categories = ['trading', 'market', 'learning', 'features'] as AchievementCategory[];

  return (
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <TopBar />
      <CelebrationModal event={celebration} onDismiss={dismissCelebration} />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-2 pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
        {/* Header */}
        <div className="flex items-center gap-2 mb-3">
          <Link to="/more" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <h1 className="text-base font-bold text-foreground">Profile</h1>
        </div>

        {/* Level Card */}
        <div className="relative rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/[0.08] via-background to-primary/[0.04] p-5 mb-4 overflow-hidden shadow-[0_0_40px_-12px_hsl(var(--primary)/0.3)]">
          <Sparkles className="absolute top-3 right-3 w-4 h-4 text-primary/30" />
          
          <div className="flex items-center gap-4 mb-3">
            {/* Level badge */}
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 flex flex-col items-center justify-center">
              <span className="text-[9px] uppercase tracking-wider text-primary/70 font-bold">LVL</span>
              <span className="text-2xl font-extrabold text-primary leading-none">{level}</span>
            </div>
            <div className="flex-1">
              <p className="text-sm font-bold text-foreground">{user?.email?.split('@')[0] || 'Trader'}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[9px] font-bold">{tag}</span>
              </div>
              <p className="text-[10px] text-muted-foreground mt-1">{xp.toLocaleString()} XP total</p>
            </div>
          </div>

          {/* XP Progress bar */}
          <div className="space-y-1">
            <div className="flex justify-between text-[9px] text-muted-foreground">
              <span>Level {level}</span>
              <span>{level < 100 ? `${Math.round(progress)}%` : 'MAX'}</span>
              <span>Level {Math.min(level + 1, 100)}</span>
            </div>
            <div className="h-2 rounded-full bg-muted/60 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-primary/60 transition-all duration-700 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
            {level < 100 && (
              <p className="text-[8px] text-muted-foreground/60 text-center">
                {xpToNext - xp} XP to Level {level + 1}
              </p>
            )}
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <StatBox label="Level" value={String(level)} icon={<Star className="w-3 h-3 text-primary" />} />
          <StatBox label="Badges" value={String(unlockedAchievements.length)} icon={<Trophy className="w-3 h-3 text-primary" />} />
          <StatBox label="XP" value={xp.toLocaleString()} icon={<Target className="w-3 h-3 text-primary" />} />
        </div>

        {/* Achievements */}
        <div className="mb-4">
          <h2 className="text-xs font-bold text-foreground mb-3 uppercase tracking-wider">Achievements</h2>
          
          {categories.map(cat => {
            const items = ACHIEVEMENTS.filter(a => a.category === cat);
            return (
              <div key={cat} className="mb-3">
                <p className="text-[10px] font-semibold text-muted-foreground mb-1.5">{CATEGORY_LABELS[cat]}</p>
                <div className="grid grid-cols-2 gap-2">
                  {items.map(ach => {
                    const unlocked = unlockedAchievements.includes(ach.id);
                    return (
                      <div
                        key={ach.id}
                        className={`rounded-xl border p-2.5 transition-all ${
                          unlocked
                            ? 'border-primary/25 bg-primary/[0.06]'
                            : 'border-border/30 bg-card/30 opacity-50'
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-base">{ach.icon}</span>
                          <span className="text-[10px] font-bold text-foreground leading-tight">{ach.title}</span>
                        </div>
                        <p className="text-[8px] text-muted-foreground leading-snug">{ach.description}</p>
                        {unlocked && (
                          <div className="mt-1 text-[7px] font-bold text-primary">+{ach.xpReward} XP ✓</div>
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
  );
}

function StatBox({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border/40 bg-card/40 p-2.5 text-center">
      <div className="flex justify-center mb-1">{icon}</div>
      <p className="text-sm font-extrabold text-foreground">{value}</p>
      <p className="text-[8px] text-muted-foreground">{label}</p>
    </div>
  );
}
