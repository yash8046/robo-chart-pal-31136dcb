import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ToolBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Distance from bottom of viewport. Defaults to 56 (height of dock). */
  bottomOffset?: number;
  /** Sheet height as viewport % (40-80). Default 55. */
  heightPct?: number;
  children: ReactNode;
}

/**
 * Bottom sheet that slides UP from above the BottomToolDock.
 * Used for Draw / Indicators / Alerts panels — never opens to the side.
 */
export default function ToolBottomSheet({
  open,
  onClose,
  title,
  bottomOffset = 56,
  heightPct = 55,
  children,
}: ToolBottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <>
      {/* Backdrop — tap outside closes */}
      <div
        className="fixed inset-0 z-[9000] bg-black/40 animate-fade-in"
        onClick={onClose}
        style={{ animationDuration: '150ms' }}
      />

      {/* Sheet */}
      <div
        className="fixed left-0 right-0 z-[9001] flex flex-col rounded-t-2xl border-t shadow-2xl"
        style={{
          bottom: bottomOffset,
          height: `${heightPct}vh`,
          maxHeight: `calc(100dvh - ${bottomOffset + 60}px)`,
          background: '#0F1525',
          borderColor: 'rgba(255,255,255,0.08)',
          animation: 'slide-up-sheet 220ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-2 pb-1 flex-shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pb-2 flex-shrink-0 border-b border-white/5">
          <h3 className="text-sm font-semibold text-foreground tracking-tight">{title}</h3>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-90"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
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
        @keyframes slide-up-sheet {
          from { transform: translateY(100%); opacity: 0.5; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </>,
    document.body
  );
}
