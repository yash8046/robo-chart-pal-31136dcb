import { useEffect, useRef, useState } from 'react';
import { Trophy, Star, Sparkles, Target } from 'lucide-react';
import type { CelebrationEvent } from '@/hooks/useGamification';
import { Capacitor } from '@capacitor/core';
import GlassPopup from '@/components/ui/glass-popup';
import { localizeMoneyText } from '@/lib/localizeMoneyText';

async function triggerHaptic(intensity: 'light' | 'medium' | 'heavy' = 'medium') {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    const style = intensity === 'heavy' ? ImpactStyle.Heavy : intensity === 'light' ? ImpactStyle.Light : ImpactStyle.Medium;
    await Haptics.impact({ style });
  } catch {}
}

const EXIT_MS = 260;

export default function CelebrationModal({ event, onDismiss }: { event: CelebrationEvent | null; onDismiss: () => void }) {
  // Keep last event mounted during exit transition for smooth fade-out.
  const [displayEvent, setDisplayEvent] = useState<CelebrationEvent | null>(event);
  const [open, setOpen] = useState(!!event);
  const exitTimerRef = useRef<number | null>(null);
  const autoTimerRef = useRef<number | null>(null);

  // Sync external event → mount + open. Cancel any pending exit so a new
  // event doesn't get swallowed mid-fadeout.
  useEffect(() => {
    if (event) {
      if (exitTimerRef.current) { window.clearTimeout(exitTimerRef.current); exitTimerRef.current = null; }
      setDisplayEvent(event);
      // Defer to next frame so GlassPopup runs its enter transition.
      requestAnimationFrame(() => setOpen(true));
      triggerHaptic(event.type === 'level_up' ? 'heavy' : 'medium');
    } else if (displayEvent) {
      // External clear — animate out, then unmount.
      setOpen(false);
      exitTimerRef.current = window.setTimeout(() => {
        setDisplayEvent(null);
        exitTimerRef.current = null;
      }, EXIT_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);

  // Auto-dismiss after 4s — animates out smoothly then notifies parent.
  useEffect(() => {
    if (!event) return;
    if (autoTimerRef.current) window.clearTimeout(autoTimerRef.current);
    autoTimerRef.current = window.setTimeout(() => handleDismiss(), 4000);
    return () => {
      if (autoTimerRef.current) { window.clearTimeout(autoTimerRef.current); autoTimerRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);

  useEffect(() => () => {
    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    if (autoTimerRef.current) window.clearTimeout(autoTimerRef.current);
  }, []);

  const handleDismiss = () => {
    // NOTE: do not gate on `open` here — when called by the auto-dismiss
    // timer set in the same tick as mount, the captured `open` is still
    // false (setOpen(true) runs in a later rAF), so gating would no-op.
    setOpen(false);
    if (autoTimerRef.current) { window.clearTimeout(autoTimerRef.current); autoTimerRef.current = null; }
    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    exitTimerRef.current = window.setTimeout(() => {
      setDisplayEvent(null);
      exitTimerRef.current = null;
      onDismiss();
    }, EXIT_MS);
  };

  if (!displayEvent) return null;
  const ev = displayEvent;

  const isLevelUp = ev.type === 'level_up';
  const isMission = ev.type === 'mission_complete';

  const iconEl = isLevelUp
    ? <Star className="w-5 h-5 text-primary" fill="currentColor" />
    : isMission
      ? <Target className="w-5 h-5 text-primary" />
      : <Trophy className="w-5 h-5 text-primary" />;

  const unlocked = ev.achievement ? [ev.achievement, ...(ev.others ?? [])] : [];
  const titleText = isLevelUp ? 'Level Up' : isMission ? 'Mission Complete' : unlocked.length > 1 ? `${unlocked.length} Achievements Unlocked` : 'Achievement Unlocked';

  return (
    <GlassPopup
      open={open}
      onClose={handleDismiss}
      centered
      maxWidth={320}
      showClose={false}
      closeOnBackdrop={true}
      swipeToClose={false}
      zIndex={9500}
    >
      <div className="text-center py-2 cursor-pointer" onClick={handleDismiss}>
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
        <p className="text-[10px] uppercase tracking-[0.2em] text-primary font-bold mb-1">{titleText}</p>

        {isLevelUp ? (
          <>
            <p className="text-3xl font-extrabold text-foreground mb-0.5">Level {ev.level}</p>
            {ev.milestone && <p className="text-[11px] text-foreground/50 font-medium">{ev.milestone}</p>}
          </>
        ) : isMission ? (
          <>
            <p className="text-base font-bold text-foreground">{ev.missionTitle}</p>
            <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold"
              style={{ background: 'hsl(var(--primary) / 0.12)', color: 'hsl(var(--primary))' }}
            >
              +{ev.xpGained} XP
            </div>
          </>
        ) : (
          <>
            {unlocked.length > 1 ? (
              <ul className="mx-auto max-h-40 max-w-[240px] space-y-1 overflow-y-auto text-sm font-semibold text-foreground">
                {unlocked.map((a) => <li key={a.id}>{localizeMoneyText(a.title)}</li>)}
              </ul>
            ) : (
              <>
                <p className="text-base font-bold text-foreground">{localizeMoneyText(ev.achievement?.title || '')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{localizeMoneyText(ev.achievement?.description || '')}</p>
              </>
            )}
            {/* Free plans keep achievements on the device and earn no XP for them. */}
            {!ev.deviceOnly && (
              <div className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold"
                style={{ background: 'hsl(var(--primary) / 0.12)', color: 'hsl(var(--primary))' }}
              >
                +{unlocked.reduce((sum, a) => sum + a.xpReward, 0)} XP
              </div>
            )}
          </>
        )}

        {/* Progress bar */}
        <div className="mt-3 h-1 rounded-full overflow-hidden" style={{ background: 'hsl(var(--muted))' }}>
          <div className="h-full rounded-full animate-[grow_1s_ease-out_forwards]"
            style={{
              width: '100%',
              background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.5))',
            }}
          />
        </div>

        <button
          onClick={handleDismiss}
          className="mt-2 min-h-8 px-4 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          Tap to dismiss
        </button>
      </div>
    </GlassPopup>
  );
}
