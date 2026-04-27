import { Target, Zap, Check } from 'lucide-react';
import type { DailyMission } from '@/hooks/useDailyMissions';

interface Props {
  missions: DailyMission[];
}

export default function DailyMissionsCard({ missions }: Props) {
  if (missions.length === 0) return null;

  const completed = missions.filter(m => m.completed).length;

  return (
    <div className="mx-4 rounded-2xl p-3.5" style={{
      background: 'linear-gradient(135deg, hsl(var(--card) / 0.96) 0%, hsl(var(--secondary) / 0.72) 100%)',
      border: '1px solid hsl(var(--border) / 0.5)',
    }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <Target className="w-3.5 h-3.5 text-primary" />
          <span className="text-[10px] font-bold text-foreground uppercase tracking-widest">Daily Missions</span>
        </div>
        <span className="text-[9px] font-bold text-primary/70">{completed}/{missions.length}</span>
      </div>

      <div className="space-y-2">
        {missions.map(m => (
          <div key={m.id} className={`flex items-center gap-2.5 rounded-lg p-2.5 transition-all ${m.completed ? 'opacity-60' : ''}`} style={{
            background: m.completed
              ? 'hsl(172 66% 50% / 0.05)'
              : 'hsl(var(--card) / 0.7)',
            border: m.completed
              ? '1px solid hsl(172 66% 50% / 0.1)'
              : '1px solid hsl(var(--border) / 0.42)',
          }}>
            {/* Status */}
            <div className="shrink-0">
              {m.completed ? (
                <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{
                  background: 'hsl(172 66% 50% / 0.15)',
                }}>
                  <Check className="w-3.5 h-3.5 text-primary" />
                </div>
              ) : (
                <div className="w-6 h-6 rounded-full border border-muted-foreground/20 flex items-center justify-center">
                  <span className="text-[8px] font-bold text-muted-foreground/50">{m.progress}/{m.target}</span>
                </div>
              )}
            </div>

            {/* Content */}
            <div className="flex-1 min-w-0">
              <p className={`text-[10px] font-bold leading-tight ${m.completed ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                {m.title}
              </p>
              <p className="text-[8px] text-muted-foreground/50 mt-0.5">{m.description}</p>

              {/* Progress bar */}
              {!m.completed && (
                <div className="mt-1.5 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(2, (m.progress / m.target) * 100)}%`,
                      background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.6))',
                    }}
                  />
                </div>
              )}
            </div>

            {/* XP reward */}
            <div className="shrink-0 flex items-center gap-0.5">
              <Zap className="w-2.5 h-2.5 text-primary/60" />
              <span className="text-[8px] font-bold text-primary/60">+{m.xpReward}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
