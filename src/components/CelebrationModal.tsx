import { useEffect } from 'react';
import { X, Trophy, Star, Sparkles, Target } from 'lucide-react';
import type { CelebrationEvent } from '@/hooks/useGamification';
import { Capacitor } from '@capacitor/core';
import GlassPopup from '@/components/ui/glass-popup';

async function triggerHaptic(intensity: 'light' | 'medium' | 'heavy' = 'medium') {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    const style = intensity === 'heavy' ? ImpactStyle.Heavy : intensity === 'light' ? ImpactStyle.Light : ImpactStyle.Medium;
    await Haptics.impact({ style });
  } catch {}
}

export default function CelebrationModal({ event, onDismiss }: { event: CelebrationEvent | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!event) return;
    triggerHaptic(event.type === 'level_up' ? 'heavy' : 'medium');
    const timer = setTimeout(onDismiss, 4000);
    return () => clearTimeout(timer);
  }, [event, onDismiss]);

  if (!event) return null;

  const isLevelUp = event.type === 'level_up';
  const isMission = event.type === 'mission_complete';

  const iconEl = isLevelUp
    ? <Star className="w-5 h-5 text-primary" fill="currentColor" />
    : isMission
      ? <Target className="w-5 h-5 text-primary" />
      : <Trophy className="w-5 h-5 text-primary" />;

  const titleText = isLevelUp ? 'Level Up' : isMission ? 'Mission Complete' : 'Achievement Unlocked';

  return (
    <GlassPopup
      open
      onClose={onDismiss}
      centered
      maxWidth={320}
      showClose={false}
      closeOnBackdrop={false}
      swipeToClose={false}
      zIndex={9500}
    >
      <div className="text-center py-2">
        {/* Icon */}
        <div className="mx-auto mb-3 w-14 h-14 rounded-2xl flex items-center justify-center relative"
          style={{
            background: 'linear-gradient(135deg, hsl(var(--primary) / 0.2), hsl(var(--primary) / 0.05))',
            border: '1px solid hsl(var(--primary) / 0.25)',
            boxShadow: '0 0 24px -4px hsl(var(--primary) / 0.35)',
          }}
        >
          {iconEl}
          <Sparkles className="absolute -top-1 -right-1 w-3 h-3 text-primary/50 animate-pulse" />
        </div>

        {/* Label */}
        <p className="text-[9px] uppercase tracking-[0.2em] text-primary font-bold mb-1">{titleText}</p>

        {isLevelUp ? (
          <>
            <p className="text-3xl font-extrabold text-foreground mb-0.5">Level {event.level}</p>
            {event.milestone && <p className="text-[11px] text-foreground/50 font-medium">{event.milestone}</p>}
          </>
        ) : isMission ? (
          <>
            <p className="text-base font-bold text-foreground">{event.missionTitle}</p>
            <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold"
              style={{ background: 'hsl(var(--primary) / 0.12)', color: 'hsl(var(--primary))' }}
            >
              +{event.xpGained} XP
            </div>
          </>
        ) : (
          <>
            <p className="text-base font-bold text-foreground">{event.achievement?.title}</p>
            <p className="text-[11px] text-foreground/50 mt-0.5">{event.achievement?.description}</p>
            <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold"
              style={{ background: 'hsl(var(--primary) / 0.12)', color: 'hsl(var(--primary))' }}
            >
              +{event.achievement?.xpReward} XP
            </div>
          </>
        )}

        {/* Progress bar */}
        <div className="mt-3 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
          <div className="h-full rounded-full animate-[grow_1s_ease-out_forwards]"
            style={{
              width: '100%',
              background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.5))',
            }}
          />
        </div>

        <button
          onClick={onDismiss}
          className="mt-3 text-[10px] text-foreground/30 hover:text-foreground/60 transition-colors"
        >
          Tap to dismiss
        </button>
      </div>
    </GlassPopup>
  );
}
