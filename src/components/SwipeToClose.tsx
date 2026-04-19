import { useRef, useState, ReactNode, TouchEvent, MouseEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { haptics } from '@/lib/haptics';

interface SwipeToCloseProps {
  onClose: () => void;
  children: ReactNode;
  actionLabel?: string;
}

const ACTION_WIDTH = 88;
const TRIGGER_THRESHOLD = 60;

export default function SwipeToClose({ onClose, children, actionLabel = 'Sell' }: SwipeToCloseProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startX = useRef(0);
  const startOffset = useRef(0);
  const moved = useRef(false);
  const crossedThreshold = useRef(false);

  const begin = (x: number) => {
    startX.current = x;
    startOffset.current = offset;
    moved.current = false;
    crossedThreshold.current = -offset >= TRIGGER_THRESHOLD;
    setDragging(true);
  };

  const move = (x: number) => {
    const delta = x - startX.current;
    let next = startOffset.current + delta;
    if (next > 0) next = 0;
    if (next < -ACTION_WIDTH * 1.4) next = -ACTION_WIDTH * 1.4;
    if (Math.abs(delta) > 6) moved.current = true;
    // Edge-trigger haptic when crossing threshold (in either direction)
    const nowCrossed = -next >= TRIGGER_THRESHOLD;
    if (nowCrossed !== crossedThreshold.current) {
      crossedThreshold.current = nowCrossed;
      if (nowCrossed) haptics.light();
    }
    setOffset(next);
  };

  const end = () => {
    setDragging(false);
    if (-offset >= TRIGGER_THRESHOLD) {
      setOffset(-ACTION_WIDTH);
    } else {
      setOffset(0);
    }
  };

  const handleTouchStart = (e: TouchEvent) => begin(e.touches[0].clientX);
  const handleTouchMove = (e: TouchEvent) => move(e.touches[0].clientX);
  const handleTouchEnd = () => end();

  const handleMouseDown = (e: MouseEvent) => begin(e.clientX);
  const handleMouseMove = (e: MouseEvent) => {
    if (!dragging) return;
    move(e.clientX);
  };
  const handleMouseUp = () => {
    if (dragging) end();
  };

  const handleAction = () => {
    haptics.heavy();
    onClose();
    setOffset(0);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl">
      {/* Action layer */}
      <button
        onClick={handleAction}
        className="absolute inset-y-0 right-0 flex items-center justify-center gap-1.5 bg-loss/90 active:bg-loss text-loss-foreground font-semibold text-[12px] uppercase tracking-wider"
        style={{ width: ACTION_WIDTH }}
        aria-label={actionLabel}
      >
        <Trash2 className="w-4 h-4" />
        {actionLabel}
      </button>
      {/* Foreground card */}
      <div
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? 'none' : 'transform 200ms ease-out',
          touchAction: 'pan-y',
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClickCapture={(e) => {
          if (moved.current) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
