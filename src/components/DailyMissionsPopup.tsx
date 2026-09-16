import { useEffect } from 'react';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import type { DailyMission } from '@/hooks/useDailyMissions';
import { Target, Zap, Check, TrendingUp, Eye, Bot, LineChart, BookOpen, Flame, Trophy, Sparkles } from 'lucide-react';

function pickMissionIcon(m: DailyMission) {
  const s = `${m.id} ${m.title} ${m.description}`.toLowerCase();
  if (/trade|buy|sell|position|order/.test(s)) return TrendingUp;
  if (/ai|bot|insight|analy/.test(s)) return Bot;
  if (/chart|draw|indicator/.test(s)) return LineChart;
  if (/watch|view|explore|browse/.test(s)) return Eye;
  if (/learn|read|tutorial|lesson/.test(s)) return BookOpen;
  if (/streak|daily|login/.test(s)) return Flame;
  if (/achiev|level|xp|reward/.test(s)) return Trophy;
  return Sparkles;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  missions: DailyMission[];
}

export default function DailyMissionsPopup({ open, onOpenChange, missions }: Props) {
  const completed = missions.filter(m => m.completed).length;
  const totalXp = missions.reduce((s, m) => s + (m.completed ? m.xpReward : 0), 0);
  const possibleXp = missions.reduce((s, m) => s + m.xpReward, 0);
  const allDone = missions.length >= 3 && completed === missions.length;

  // Hide the bottom nav while the missions drawer is open (matches sheet-open contract).
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('sheet-open');
    return () => document.body.classList.remove('sheet-open');
  }, [open]);

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[88dvh] rounded-t-3xl border-border/40 px-0 z-[200]">
        <DrawerHeader className="px-5 pt-3 pb-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10">
              <Target className="w-4 h-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0 text-left">
              <DrawerTitle className="text-[15px] leading-tight">Today's Missions</DrawerTitle>
              <p className="text-[11px] text-muted-foreground/70 mt-0.5">
                {completed}/{missions.length} done · +{totalXp}/{possibleXp} XP
              </p>
            </div>
          </div>
        </DrawerHeader>

        <div className="px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto -mt-1">
          {missions.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground/60">
              No missions yet — check back soon.
            </div>
          ) : (
            <div className="space-y-2">
              {missions.map(m => (
                <div
                  key={m.id}
                  className={`flex items-center gap-3 rounded-2xl p-3 transition-all ${m.completed ? 'opacity-70' : ''}`}
                  style={{
                    background: m.completed
                      ? 'hsl(172 66% 50% / 0.06)'
                      : 'hsl(var(--card) / 0.7)',
                    border: m.completed
                      ? '1px solid hsl(172 66% 50% / 0.18)'
                      : '1px solid hsl(var(--border) / 0.45)',
                  }}
                >
                  <div className="shrink-0">
                    {m.completed ? (
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center"
                        style={{ background: 'hsl(172 66% 50% / 0.18)' }}
                      >
                        <Check className="w-4 h-4 text-primary" strokeWidth={3} />
                      </div>
                    ) : (() => {
                      const Icon = pickMissionIcon(m);
                      const pct = Math.min(100, Math.max(0, (m.progress / m.target) * 100));
                      return (
                        <div
                          className="relative w-10 h-10 rounded-full flex items-center justify-center"
                          style={{
                            background: `conic-gradient(hsl(var(--primary)) ${pct}%, hsl(var(--muted) / 0.35) ${pct}%)`,
                          }}
                        >
                          <div className="absolute inset-[2px] rounded-full bg-card flex items-center justify-center">
                            <Icon className="w-[15px] h-[15px] text-primary" strokeWidth={2.25} />
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className={`text-[13px] font-semibold leading-tight ${m.completed ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                      {m.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground/60 mt-0.5 leading-snug">
                      {m.description}
                    </p>
                    {!m.completed && (
                      <div className="mt-2 h-1.5 rounded-full overflow-hidden" style={{ background: 'hsl(var(--muted) / 0.4)' }}>
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(3, (m.progress / m.target) * 100)}%`,
                            background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.55))',
                          }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 flex items-center gap-0.5 px-2 py-1 rounded-full bg-primary/10">
                    <Zap className="w-3 h-3 text-primary" />
                    <span className="text-[10px] font-bold text-primary">+{m.xpReward}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {missions.length >= 3 && (
            <div
              className="mt-3 flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5"
              style={{
                background: allDone ? 'hsl(172 66% 50% / 0.08)' : 'hsl(var(--card) / 0.6)',
                border: `1px solid hsl(${allDone ? '172 66% 50% / 0.2' : 'var(--border) / 0.45'})`,
              }}
            >
              {allDone ? <Check className="w-3.5 h-3.5 text-primary" strokeWidth={3} /> : <Sparkles className="w-3.5 h-3.5 text-primary" />}
              <p className="text-[11px] font-semibold text-foreground">
                {allDone ? 'Bonus earned: +2 AI credits' : 'Finish all 3 missions for +2 AI credits'}
              </p>
            </div>
          )}

          <p className="mt-4 text-[10px] text-muted-foreground/50 text-center leading-relaxed px-4">
            Complete missions to earn XP, level up, and unlock achievements.
          </p>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
