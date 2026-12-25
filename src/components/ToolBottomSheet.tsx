import { useEffect, useRef, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ToolBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  bottomOffset?: number;
  heightPct?: number;
  /** Leave what is behind the sheet clear, for settings that show their effect there. */
  clearBackdrop?: boolean;
  children: ReactNode;
}

export default function ToolBottomSheet({
  open,
  onClose,
  title,
  bottomOffset = 56,
  heightPct = 55,
  clearBackdrop = false,
  children,
}: ToolBottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const dragDelta = useRef(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
    dragDelta.current = 0;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    // Allow user to "pull back up" toward origin without dismissing
    const clamped = Math.max(0, dy);
    dragDelta.current = clamped;
    if (sheetRef.current) {
      sheetRef.current.style.transform = clamped > 0 ? `translateY(${clamped}px)` : '';
      sheetRef.current.style.opacity = clamped > 0 ? String(Math.max(0.4, 1 - clamped / 250)) : '';
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    if (dragDelta.current > 120) {
      onClose();
    } else if (sheetRef.current) {
      sheetRef.current.style.transform = '';
      sheetRef.current.style.opacity = '';
    }
    dragStartY.current = null;
    dragDelta.current = 0;
  }, [onClose]);

  if (!open) return null;

  return createPortal(
    <>
      <div
        className={`fixed inset-0 z-[9000] ${clearBackdrop ? '' : 'bg-foreground/20 backdrop-blur-[6px]'}`}
        style={{ animation: 'glass-fade-in 150ms ease-out' }}
        onClick={onClose}
      />

      <div
        ref={sheetRef}
        role="dialog"
        aria-label={title}
        className="fixed left-0 right-0 z-[9001] flex flex-col rounded-t-[24px] motion-reduce:![animation:none]"
        style={{
          bottom: bottomOffset,
          height: `min(${heightPct}dvh, calc(100dvh - ${bottomOffset + 8}px))`,
          maxHeight: `calc(100dvh - ${bottomOffset + 8}px)`,
          background: 'linear-gradient(180deg, hsl(var(--card-bg) / 0.96), hsl(var(--background) / 0.98))',
          backdropFilter: 'blur(25px) saturate(150%)',
          WebkitBackdropFilter: 'blur(25px) saturate(150%)',
          border: '1px solid hsl(var(--border-color))',
          borderBottom: 'none',
          boxShadow: '0 -12px 50px -10px hsl(var(--foreground) / 0.18), 0 0 0 1px hsl(var(--foreground) / 0.03) inset, 0 -2px 20px -5px hsl(var(--primary) / 0.08)',
          animation: 'tool-sheet-up 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Top glow */}
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px rounded-t-[24px]"
          style={{ background: 'linear-gradient(90deg, transparent, hsl(var(--primary) / 0.15), transparent)' }} />

        {/* Drag handle — only this area responds to dismiss-drag, so scrolling
            inside the sheet body never accidentally closes the modal. */}
        <div
          className="flex justify-center pt-2.5 pb-1.5 flex-shrink-0 touch-none"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
        >
          <div className="w-10 h-[4px] rounded-full" style={{ background: 'hsl(var(--foreground) / 0.18)' }} />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pb-2 flex-shrink-0"
          style={{ borderBottom: '1px solid hsl(var(--foreground) / 0.04)' }}>
          <h3 className="text-[13px] font-semibold text-foreground" style={{ letterSpacing: '-0.01em' }}>{title}</h3>
          <button
            onClick={onClose}
            className="-mr-2 grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition-transform duration-150 active:scale-90 active:bg-muted"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div
          className="flex-1 overflow-y-auto overscroll-contain scrollbar-thin px-2 py-2"
          style={{ WebkitOverflowScrolling: 'touch' as any }}
        >
          {children}
        </div>
      </div>

      <style>{`
        @keyframes glass-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes tool-sheet-up {
          from { transform: translateY(100%); opacity: 0.5; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </>,
    document.body
  );
}
