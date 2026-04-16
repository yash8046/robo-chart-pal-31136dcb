import { useEffect, useCallback } from 'react';
import { X, Trophy, Star, Sparkles, Target } from 'lucide-react';
import type { CelebrationEvent } from '@/hooks/useGamification';
import { Capacitor } from '@capacitor/core';

interface Props {
  event: CelebrationEvent | null;
  onDismiss: () => void;
}

async function triggerHaptic(intensity: 'light' | 'medium' | 'heavy' = 'medium') {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    const style = intensity === 'heavy' ? ImpactStyle.Heavy : intensity === 'light' ? ImpactStyle.Light : ImpactStyle.Medium;
    await Haptics.impact({ style });
  } catch {}
}

export default function CelebrationModal({ event, onDismiss }: Props) {
  useEffect(() => {
    if (!event) return;
    triggerHaptic(event.type === 'level_up' ? 'heavy' : 'medium');
    const timer = setTimeout(onDismiss, 4000);
    return () => clearTimeout(timer);
  }, [event, onDismiss]);

  if (!event) return null;

  const isLevelUp = event.type === 'level_up';
  const isMission = event.type === 'mission_complete';

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in" onClick={onDismiss}>
      <div className="relative w-[85vw] max-w-sm mx-auto" onClick={e => e.stopPropagation()}>
        <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-primary/40 via-primary/20 to-transparent blur-2xl scale-110 animate-pulse" />

        <div className="relative rounded-3xl border border-primary/30 bg-gradient-to-br from-card via-background to-card/80 p-6 text-center shadow-[0_0_60px_-10px_hsl(var(--primary)/0.4)]">
          <button onClick={onDismiss} className="absolute top-3 right-3 p-1 text-muted-foreground/40 hover:text-foreground">
            <X className="w-4 h-4" />
          </button>

          <div className="mx-auto mb-4 w-16 h-16 rounded-full bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center border border-primary/20">
            {isLevelUp ? (
              <Star className="w-8 h-8 text-primary animate-scale-in" fill="currentColor" />
            ) : isMission ? (
              <Target className="w-8 h-8 text-primary animate-scale-in" />
            ) : (
              <Trophy className="w-8 h-8 text-primary animate-scale-in" />
            )}
          </div>

          <Sparkles className="absolute top-6 left-6 w-4 h-4 text-primary/40 animate-pulse" />
          <Sparkles className="absolute bottom-8 right-8 w-3 h-3 text-primary/30 animate-pulse" />

          {isLevelUp ? (
            <>
              <p className="text-[10px] uppercase tracking-[0.2em] text-primary font-bold mb-1">Level Up</p>
              <p className="text-4xl font-extrabold text-foreground mb-1">Level {event.level}</p>
              {event.milestone && (
                <p className="text-xs text-muted-foreground font-medium">{event.milestone}</p>
              )}
            </>
          ) : isMission ? (
            <>
              <p className="text-[10px] uppercase tracking-[0.2em] text-primary font-bold mb-1">Mission Complete</p>
              <p className="text-lg font-bold text-foreground">{event.missionTitle}</p>
              <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[9px] font-bold">
                +{event.xpGained} XP
              </div>
            </>
          ) : (
            <>
              <p className="text-[10px] uppercase tracking-[0.2em] text-primary font-bold mb-1">Achievement Unlocked</p>
              <p className="text-lg font-bold text-foreground">{event.achievement?.title}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{event.achievement?.description}</p>
              <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[9px] font-bold">
                +{event.achievement?.xpReward} XP
              </div>
            </>
          )}

          <div className="mt-4 h-1 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-gradient-to-r from-primary to-primary/60 rounded-full animate-[grow_1s_ease-out_forwards]"
                 style={{ width: '100%' }} />
          </div>
        </div>
      </div>
    </div>
  );
}
