import { useEffect, useRef, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface GlassPopupProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Title shown in header. If omitted, no header is rendered. */
  title?: string;
  /** Subtitle below title */
  subtitle?: string;
  /** Icon element rendered in header */
  icon?: ReactNode;
  /** Show close button. Default true. */
  showClose?: boolean;
  /** Max width in px. Default 360. */
  maxWidth?: number;
  /** Distance from bottom in px. Default 72 (above bottom nav). */
  bottomOffset?: number;
  /** z-index base. Default 8000. */
  zIndex?: number;
  /** Render as centered modal instead of bottom-anchored. Default false. */
  centered?: boolean;
  /** Extra className for the card body */
  className?: string;
  /** Credits pill content (top-right) */
  creditsBadge?: ReactNode;
}

const GLASS_BG = 'rgba(15, 21, 37, 0.72)';
const GLASS_BORDER = 'rgba(255, 255, 255, 0.08)';
const GLASS_GLOW = '0 8px 40px -8px rgba(56, 189, 248, 0.18), 0 0 0 1px rgba(255,255,255,0.04) inset';

export default function GlassPopup({
  open,
  onClose,
  children,
  title,
  subtitle,
  icon,
  showClose = true,
  maxWidth = 360,
  bottomOffset = 72,
  zIndex = 8000,
  centered = false,
  className = '',
  creditsBadge,
}: GlassPopupProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const dragOffset = useRef(0);

  // Escape key
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Drag-to-dismiss
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
    dragOffset.current = 0;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy < 0) return; // only drag down
    dragOffset.current = dy;
    if (cardRef.current) {
      cardRef.current.style.transform = `translateY(${dy}px)`;
      cardRef.current.style.opacity = String(Math.max(0.3, 1 - dy / 300));
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    if (dragOffset.current > 80) {
      onClose();
    } else if (cardRef.current) {
      cardRef.current.style.transform = '';
      cardRef.current.style.opacity = '';
    }
    dragStartY.current = null;
    dragOffset.current = 0;
  }, [onClose]);

  if (!open) return null;

  const positionStyle: React.CSSProperties = centered
    ? { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }
    : { bottom: bottomOffset, left: '50%', transform: 'translateX(-50%)' };

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[6px]"
        style={{
          zIndex,
          animation: 'glass-fade-in 200ms ease-out',
        }}
        onClick={onClose}
      />

      {/* Card */}
      <div
        ref={cardRef}
        className={`fixed w-[92vw] flex flex-col ${className}`}
        style={{
          zIndex: zIndex + 1,
          maxWidth,
          ...positionStyle,
          background: GLASS_BG,
          backdropFilter: 'blur(20px) saturate(140%)',
          WebkitBackdropFilter: 'blur(20px) saturate(140%)',
          border: `1px solid ${GLASS_BORDER}`,
          borderRadius: 18,
          boxShadow: GLASS_GLOW,
          animation: centered
            ? 'glass-scale-in 250ms cubic-bezier(0.16, 1, 0.3, 1)'
            : 'glass-slide-up 250ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onClick={e => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {/* Drag handle */}
        {!centered && (
          <div className="flex justify-center pt-2 pb-1 flex-shrink-0">
            <div className="w-8 h-1 rounded-full bg-white/15" />
          </div>
        )}

        {/* Top glow line */}
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/25 to-transparent rounded-t-[18px]" />

        {/* Header */}
        {(title || showClose || creditsBadge) && (
          <div className="flex items-center gap-2.5 px-4 pt-2 pb-1.5">
            {icon && (
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{
                  background: 'linear-gradient(135deg, hsl(var(--primary) / 0.2), hsl(var(--primary) / 0.05))',
                  border: '1px solid hsl(var(--primary) / 0.2)',
                  boxShadow: '0 0 12px -4px hsl(var(--primary) / 0.3)',
                }}
              >
                {icon}
              </div>
            )}
            <div className="flex-1 min-w-0">
              {title && (
                <h3 className="text-[13px] font-semibold text-foreground tracking-tight leading-tight truncate">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-[10px] text-foreground/50 leading-snug truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
            {creditsBadge && (
              <div className="flex-shrink-0">{creditsBadge}</div>
            )}
            {showClose && (
              <button
                onClick={onClose}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/40 hover:text-foreground hover:bg-white/5 active:scale-90 transition-all flex-shrink-0"
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Body */}
        <div className="px-4 pb-4 pt-1">
          {children}
        </div>
      </div>

      <style>{`
        @keyframes glass-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes glass-slide-up {
          from { opacity: 0; transform: translateX(-50%) translateY(30px); }
          to { opacity: 1; transform: translateX(-50%) translateY(0); }
        }
        @keyframes glass-scale-in {
          from { opacity: 0; transform: translate(-50%, -50%) scale(0.92); }
          to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
      `}</style>
    </>,
    document.body
  );
}

/** Pill-shaped CTA button with gradient */
export function GlassButton({
  children,
  onClick,
  disabled,
  variant = 'primary',
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'ghost' | 'danger';
  className?: string;
}) {
  const base = 'w-full flex items-center justify-center gap-2 py-2.5 rounded-2xl text-[13px] font-semibold transition-all active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed';
  const variants = {
    primary: 'text-white shadow-[0_4px_16px_-4px_hsl(var(--primary)/0.5)] hover:brightness-110',
    ghost: 'text-foreground/60 hover:text-foreground hover:bg-white/5',
    danger: 'text-loss bg-loss/10 border border-loss/20 hover:bg-loss/15',
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${variants[variant]} ${className}`}
      style={variant === 'primary' ? {
        background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(199 89% 48%))',
      } : undefined}
    >
      {children}
    </button>
  );
}

/** Small pill badge for credits display */
export function CreditsPill({ credits }: { credits: number | null }) {
  return (
    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono"
      style={{
        background: 'rgba(255,255,255,0.06)',
        border: '1px solid rgba(255,255,255,0.08)',
        color: 'hsl(var(--primary))',
      }}
    >
      {credits ?? 0}
      <span className="text-foreground/40 font-normal">cr</span>
    </div>
  );
}
