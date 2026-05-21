import { useRef, useState, useCallback, type ReactNode, type TouchEvent as RTouchEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { haptics } from '@/lib/haptics';

/**
 * Instagram/iOS-style swipe-left to reveal Delete on a notification row.
 * - Pure GPU transforms (translate3d), no React re-renders during gesture.
 * - Snap-back if below threshold, snap-open if past it.
 * - Past the FULL threshold the row auto-collapses + fires onDelete.
 * - Tap (no movement) passes through to children.
 */

const ACTION_WIDTH = 84;
const REVEAL_THRESHOLD = 48;     // snap-open at this drag distance
const COMMIT_THRESHOLD = 160;    // auto-delete past this
const MAX_DRAG = 200;
const SPRING = 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)';

interface Props {
  onDelete: () => void;
  children: ReactNode;
}

export default function SwipeableNotification({ onDelete, children }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLDivElement>(null);

  const startX = useRef(0);
  const startY = useRef(0);
  const currentX = useRef(0);
  const dragging = useRef(false);
  const lockedAxis = useRef<'h' | 'v' | null>(null);
  const moved = useRef(false);
  const crossedThreshold = useRef(false);
  const opened = useRef(false);

  const [collapsing, setCollapsing] = useState(false);

  const applyTransform = (x: number) => {
    if (cardRef.current) {
      cardRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
    }
    // Reveal action only as wide as the swipe — Instagram style.
    if (actionRef.current) {
      const w = Math.min(Math.max(-x, 0), ACTION_WIDTH);
      actionRef.current.style.width = w + 'px';
    }
  };

  const setSpring = (on: boolean) => {
    if (cardRef.current) {
      cardRef.current.style.transition = on ? SPRING : 'none';
    }
    if (actionRef.current) {
      actionRef.current.style.transition = on ? `width 220ms cubic-bezier(0.16, 1, 0.3, 1)` : 'none';
    }
  };

  const commitDelete = useCallback(() => {
    const el = wrapRef.current;
    if (!el) { onDelete(); return; }
    haptics.heavy();
    // Slide card fully off, then collapse height.
    if (cardRef.current) {
      cardRef.current.style.transition = SPRING;
      cardRef.current.style.transform = `translate3d(-${el.offsetWidth}px, 0, 0)`;
    }
    const h = el.offsetHeight;
    el.style.height = h + 'px';
    el.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      el.style.transition = 'height 200ms ease, margin 200ms ease, opacity 180ms ease';
      el.style.height = '0px';
      el.style.marginTop = '0px';
      el.style.marginBottom = '0px';
      el.style.opacity = '0';
    });
    setCollapsing(true);
    window.setTimeout(() => onDelete(), 220);
  }, [onDelete]);

  const onTouchStart = (e: RTouchEvent) => {
    if (collapsing) return;
    const t = e.touches[0];
    startX.current = t.clientX;
    startY.current = t.clientY;
    currentX.current = opened.current ? -ACTION_WIDTH : 0;
    dragging.current = true;
    lockedAxis.current = null;
    moved.current = false;
    crossedThreshold.current = opened.current;
    setSpring(false);
  };

  const onTouchMove = (e: RTouchEvent) => {
    if (!dragging.current) return;
    const t = e.touches[0];
    const dx = t.clientX - startX.current;
    const dy = t.clientY - startY.current;

    if (!lockedAxis.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      lockedAxis.current = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    }
    if (lockedAxis.current === 'v') return;

    moved.current = true;
    let next = (opened.current ? -ACTION_WIDTH : 0) + dx;
    // Add resistance past full action width.
    if (next < -ACTION_WIDTH) {
      const over = -(next + ACTION_WIDTH);
      next = -ACTION_WIDTH - over * 0.45;
    }
    if (next > 0) next = next * 0.3;
    if (next < -MAX_DRAG) next = -MAX_DRAG;

    currentX.current = next;
    applyTransform(next);

    const past = -next >= REVEAL_THRESHOLD;
    if (past !== crossedThreshold.current) {
      crossedThreshold.current = past;
      if (past) haptics.light();
    }
  };

  const onTouchEnd = () => {
    if (!dragging.current) return;
    dragging.current = false;
    const x = currentX.current;
    setSpring(true);

    if (-x >= COMMIT_THRESHOLD) {
      commitDelete();
      return;
    }
    if (-x >= REVEAL_THRESHOLD) {
      opened.current = true;
      applyTransform(-ACTION_WIDTH);
    } else {
      opened.current = false;
      applyTransform(0);
    }
  };

  const onActionClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    commitDelete();
  };

  return (
    <div
      ref={wrapRef}
      className="relative rounded-xl"
      style={{ touchAction: 'pan-y' }}
    >
      {/* Action layer — width grows with swipe, content clipped */}
      <div
        ref={actionRef}
        className="absolute inset-y-0 right-0 overflow-hidden rounded-r-xl"
        style={{ width: 0, willChange: 'width' }}
      >
        <button
          onClick={onActionClick}
          aria-label="Delete"
          className="absolute inset-y-0 right-0 flex items-center justify-center gap-1 bg-destructive/90 active:bg-destructive text-destructive-foreground"
          style={{ width: ACTION_WIDTH }}
        >
          <Trash2 className="w-4 h-4" />
          <span className="text-[11px] font-bold uppercase tracking-wider">Delete</span>
        </button>
      </div>

      {/* Card — gesture target */}
      <div
        ref={cardRef}
        style={{ transform: 'translate3d(0,0,0)', willChange: 'transform' }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onClickCapture={(e) => {
          // Block tap if user dragged (Instagram-style)
          if (moved.current) {
            e.stopPropagation();
            e.preventDefault();
            moved.current = false;
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
