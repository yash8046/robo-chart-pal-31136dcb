import { useEffect, useRef, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ToolBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  bottomOffset?: number;
  heightPct?: number;
  children: ReactNode;
}

export default function ToolBottomSheet({
  open,
  onClose,
  title,
  bottomOffset = 56,
  heightPct = 55,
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
    if (dy < 0) return;
    dragDelta.current = dy;
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translateY(${dy}px)`;
      sheetRef.current.style.opacity = String(Math.max(0.4, 1 - dy / 250));
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    if (dragDelta.current > 80) {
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
        className="fixed inset-0 z-[9000] bg-black/30 backdrop-blur-[6px]"
        style={{ animation: 'glass-fade-in 150ms ease-out' }}
        onClick={onClose}
      />

      <div
        ref={sheetRef}
        className="fixed left-0 right-0 z-[9001] flex flex-col rounded-t-[24px]"
        style={{
          bottom: bottomOffset,
          height: `${heightPct}vh`,
          maxHeight: `calc(100dvh - ${bottomOffset + 60}px)`,
          background: 'linear-gradient(180deg, rgba(12, 17, 30, 0.92), rgba(8, 11, 22, 0.96))',
          backdropFilter: 'blur(25px) saturate(150%)',
          WebkitBackdropFilter: 'blur(25px) saturate(150%)',
          border: '1px solid hsl(var(--foreground) / 0.07)',
          borderBottom: 'none',
          boxShadow: '0 -12px 50px -10px rgba(0, 0, 0, 0.6), 0 0 0 1px hsl(var(--foreground) / 0.03) inset, 0 -2px 20px -5px hsl(var(--primary) / 0.06)',
          animation: 'tool-sheet-up 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {/* Top glow */}
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/25 to-transparent rounded-t-[18px]" />

        {/* Drag handle */}
        <div className="flex justify-center pt-2 pb-1 flex-shrink-0">
          <div className="w-8 h-1 rounded-full bg-white/15" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pb-2 flex-shrink-0 border-b border-white/5">
          <h3 className="text-[13px] font-semibold text-foreground tracking-tight">{title}</h3>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/40 hover:text-foreground hover:bg-white/5 active:scale-90 transition-all"
            aria-label="Close"
          >
            <X className="w-3.5 h-3.5" />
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
