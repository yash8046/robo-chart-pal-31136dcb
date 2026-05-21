import { useRef, useState, useCallback, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { haptics } from '@/lib/haptics';

/**
 * Instagram/iOS-style swipe-left to reveal Delete on a notification row.
 * - Pointer Events for unified touch + mouse support (web + Android).
 * - Pure GPU translate3d on card; action sits beneath, revealed by overflow clip.
 * - Snap-back if below threshold, snap-open at REVEAL, auto-delete past COMMIT.
 * - Tap (no movement) passes through to children.
 */

const ACTION_WIDTH = 84;
const REVEAL_THRESHOLD = 48;
const COMMIT_THRESHOLD = 160;
const MAX_DRAG = 200;
const SPRING = 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)';

interface Props {
  onDelete: () => void;
  children: ReactNode;
}

export default function SwipeableNotification({ onDelete, children }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const startX = useRef(0);
  const startY = useRef(0);
  const currentX = useRef(0);
  const dragging = useRef(false);
  const lockedAxis = useRef<'h' | 'v' | null>(null);
  const moved = useRef(false);
  const crossedThreshold = useRef(false);
  const opened = useRef(false);
  const pointerIdRef = useRef<number | null>(null);

  const [collapsing, setCollapsing] = useState(false);
  const [revealed, setRevealed] = useState(false);


  const applyTransform = (x: number) => {
    if (cardRef.current) {
      cardRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
    }
    // Only show the delete layer once the card has actually moved left.
    setRevealed((prev) => {
      const next = x < -0.5;
      return prev === next ? prev : next;
    });
  };


  const setSpring = (on: boolean) => {
    if (cardRef.current) {
      cardRef.current.style.transition = on ? SPRING : 'none';
    }
  };

  const commitDelete = useCallback(() => {
    const el = wrapRef.current;
    if (!el) { onDelete(); return; }
    haptics.heavy();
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

  const onPointerDown = (e: RPointerEvent) => {
    if (collapsing) return;
    // Ignore non-primary mouse buttons
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startX.current = e.clientX;
    startY.current = e.clientY;
    currentX.current = opened.current ? -ACTION_WIDTH : 0;
    dragging.current = true;
    lockedAxis.current = null;
    moved.current = false;
    crossedThreshold.current = opened.current;
    pointerIdRef.current = e.pointerId;
    setSpring(false);
  };

  const onPointerMove = (e: RPointerEvent) => {
    if (!dragging.current) return;
    const dx = e.clientX - startX.current;
    const dy = e.clientY - startY.current;

    if (!lockedAxis.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      lockedAxis.current = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
      if (lockedAxis.current === 'h') {
        // Capture so we keep receiving moves even if pointer leaves element.
        try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch {}
      }
    }
    if (lockedAxis.current === 'v') return;

    moved.current = true;
    let next = (opened.current ? -ACTION_WIDTH : 0) + dx;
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

  const endDrag = () => {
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
    pointerIdRef.current = null;
  };

  const onActionClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    commitDelete();
  };

  return (
    <div
      ref={wrapRef}
      className="relative rounded-xl overflow-hidden"
      style={{ touchAction: 'pan-y' }}
    >
      {/* Action layer — sits beneath, revealed as card slides left (clipped by parent overflow) */}
      <button
        onClick={onActionClick}
        aria-label="Delete"
        className={`absolute inset-y-0 right-0 flex items-center justify-center gap-1 bg-destructive/90 active:bg-destructive text-destructive-foreground transition-opacity duration-150 ${
          revealed ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{ width: ACTION_WIDTH }}
        tabIndex={-1}
        aria-hidden={!revealed}
      >

        <Trash2 className="w-4 h-4" />
        <span className="text-[11px] font-bold uppercase tracking-wider">Delete</span>
      </button>

      {/* Card — gesture target. translate3d only → 60fps on Android WebView. */}
      <div
        ref={cardRef}
        style={{
          transform: 'translate3d(0,0,0)',
          willChange: 'transform',
          position: 'relative',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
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
