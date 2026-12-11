// ZeroStake-style drag-to-confirm bar for closing every open F&O position in
// one gesture. The thumb glides right under the user's finger; past ~82 %
// of the track it fires `onConfirm`, otherwise it springs back. Used by
// both desktop FnoPositions and mobile FnoMobilePositions.

import { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { cn } from '@/lib/utils';

export interface ExitAllSwipeProps {
  count: number;
  marketOpen: boolean;
  busy: boolean;
  onConfirm: () => void;
}

export function ExitAllSwipe({ count, marketOpen, busy, onConfirm }: ExitAllSwipeProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const x = useMotionValue(0);
  const [width, setWidth] = useState(0);
  const max = Math.max(0, width - 44);
  const labelOpacity = useTransform(x, [0, max * 0.6], [1, 0]);
  const trackTint = useTransform(x, [0, max], ['hsl(var(--loss) / 0.08)', 'hsl(var(--loss) / 0.24)']);
  const disabled = busy || !marketOpen || count === 0;

  return (
    <motion.div
      ref={(el) => {
        trackRef.current = el;
        if (el) setWidth(el.getBoundingClientRect().width);
      }}
      className={cn(
        'glass-surface relative h-11 w-full overflow-hidden rounded-full border border-loss/30',
        disabled && 'pointer-events-none opacity-50',
      )}
      style={{ backgroundColor: trackTint as unknown as string }}
      role="button"
      tabIndex={0}
      aria-label={`Swipe to exit all ${count} positions`}
      aria-disabled={disabled}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onConfirm();
        }
      }}
    >
      <motion.span
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] font-semibold uppercase tracking-wider text-loss"
        style={{ opacity: labelOpacity }}
      >
        {busy ? `Closing ${count}…` : `Swipe to exit all · ${count}`}
      </motion.span>
      <motion.button
        type="button"
        className="absolute left-0 top-0 grid h-11 w-11 cursor-grab touch-none place-items-center rounded-full bg-loss text-loss-foreground shadow-lg active:cursor-grabbing"
        drag={disabled ? false : 'x'}
        dragConstraints={{ left: 0, right: max }}
        dragElastic={0}
        dragMomentum={false}
        style={{ x }}
        onDragEnd={() => {
          const cur = x.get();
          if (cur >= max * 0.82) {
            animate(x, max, { duration: 0.12 });
            onConfirm();
            setTimeout(() => animate(x, 0, { type: 'spring', stiffness: 400, damping: 30 }), 350);
          } else {
            animate(x, 0, { type: 'spring', stiffness: 400, damping: 30 });
          }
        }}
        aria-hidden
      >
        <ChevronRight className="h-5 w-5" />
      </motion.button>
    </motion.div>
  );
}
