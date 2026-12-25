// Slide to close every open position in one gesture. The thumb follows the finger; past ~82 % of the
// track it confirms, otherwise it springs back. Keyboard and screen reader users get a question instead.

import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { cn } from '@/lib/utils';
import { haptics } from '@/lib/haptics';

const THUMB = 44;

export function ExitAllSwipe({ count, disabled, busy, onConfirm, onAsk }: {
  count: number;
  disabled?: boolean;
  busy: boolean;
  onConfirm: () => void;
  /** Opens a confirmation, for people who cannot drag. */
  onAsk: () => void;
}) {
  const track = useRef<HTMLDivElement | null>(null);
  const x = useMotionValue(0);
  const [max, setMax] = useState(0);
  const labelOpacity = useTransform(x, [0, Math.max(1, max * 0.6)], [1, 0]);
  const fill = useTransform(x, v => v + THUMB);
  const off = busy || disabled || count === 0;

  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => setMax(Math.max(0, el.clientWidth - THUMB));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={track}
      role="button"
      tabIndex={off ? -1 : 0}
      aria-label={`Exit all ${count} positions`}
      aria-disabled={off}
      onKeyDown={e => {
        if (off || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onAsk();
      }}
      className={cn('relative h-11 w-full overflow-hidden rounded-full bg-loss/10 outline-none focus-visible:ring-2 focus-visible:ring-ring', off && 'opacity-50')}
    >
      <motion.span aria-hidden className="absolute inset-y-0 left-0 rounded-full bg-loss/25" style={{ width: fill }} />
      <motion.span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-medium text-loss" style={{ opacity: labelOpacity }}>
        {busy ? 'Closing…' : `Slide to exit all ${count}`}
      </motion.span>
      <motion.span
        aria-hidden
        className="absolute left-0 top-0 grid h-11 w-11 cursor-grab touch-none place-items-center rounded-full bg-loss text-white active:cursor-grabbing"
        drag={off ? false : 'x'}
        dragConstraints={{ left: 0, right: max }}
        dragElastic={0}
        dragMomentum={false}
        style={{ x }}
        onDragEnd={() => {
          if (max > 0 && x.get() >= max * 0.82) {
            animate(x, max, { duration: 0.12 });
            haptics.heavy();
            onConfirm();
            setTimeout(() => animate(x, 0, { type: 'spring', stiffness: 400, damping: 34 }), 350);
          } else {
            animate(x, 0, { type: 'spring', stiffness: 400, damping: 34 });
          }
        }}
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ChevronRight className="h-5 w-5" />}
      </motion.span>
    </div>
  );
}
