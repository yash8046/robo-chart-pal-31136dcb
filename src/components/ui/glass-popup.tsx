import { useEffect, useRef, useCallback, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IS_NATIVE } from '@/lib/isNative';

interface GlassPopupProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  showClose?: boolean;
  maxWidth?: number;
  bottomOffset?: number;
  zIndex?: number;
  centered?: boolean;
  className?: string;
  closeOnBackdrop?: boolean;
  swipeToClose?: boolean;
  /** @deprecated Use subtitle for credit info instead */
  creditsBadge?: ReactNode;
}

const POPUP_BG = 'linear-gradient(180deg, hsl(var(--card-bg) / 0.98) 0%, hsl(var(--background) / 0.99) 100%)';
const POPUP_BORDER = 'hsl(var(--border-color))';
const POPUP_SHADOW = '0 10px 40px hsl(var(--foreground) / 0.18), 0 0 0 0.5px hsl(var(--background) / 0.22) inset';

// Native WebViews repaint backdrop-filter every frame — kill it.
const BACKDROP_BLUR = IS_NATIVE ? 'none' : 'blur(4px)';
const CARD_BLUR = IS_NATIVE ? 'none' : 'blur(25px) saturate(140%)';
// Shorter, GPU-only exit on native for buttery 60fps dismiss.
const ENTER_MS = IS_NATIVE ? 180 : 250;
const EXIT_MS = IS_NATIVE ? 160 : 200;
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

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
  closeOnBackdrop = true,
  swipeToClose = true,
}: GlassPopupProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const dragOffset = useRef(0);

  // Keep the popup mounted during exit so the close animation actually plays.
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(open);
  const exitTimer = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      if (exitTimer.current) { window.clearTimeout(exitTimer.current); exitTimer.current = null; }
      setMounted(true);
      // next frame so the enter animation runs from initial state
      requestAnimationFrame(() => setVisible(true));
    } else if (mounted) {
      setVisible(false);
      exitTimer.current = window.setTimeout(() => {
        setMounted(false);
        exitTimer.current = null;
      }, EXIT_MS);
    }
    return () => {
      if (exitTimer.current) { window.clearTimeout(exitTimer.current); exitTimer.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (!swipeToClose || centered) return;
    dragStartY.current = e.touches[0].clientY;
    dragOffset.current = 0;
  }, [centered, swipeToClose]);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (!swipeToClose || centered) return;
    if (dragStartY.current === null) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy < 0) return;
    dragOffset.current = dy;
    if (cardRef.current) {
      cardRef.current.style.transform = `translateX(-50%) translateY(${dy}px)`;
      cardRef.current.style.opacity = String(Math.max(0.3, 1 - dy / 300));
    }
  }, [centered, swipeToClose]);

  const onTouchEnd = useCallback(() => {
    if (!swipeToClose || centered) return;
    if (dragOffset.current > 80) {
      onClose();
    } else if (cardRef.current) {
      cardRef.current.style.transition = `transform 180ms ${EASE}, opacity 180ms ${EASE}`;
      cardRef.current.style.transform = 'translateX(-50%)';
      cardRef.current.style.opacity = '';
      window.setTimeout(() => {
        if (cardRef.current) cardRef.current.style.transition = '';
      }, 200);
    }
    dragStartY.current = null;
    dragOffset.current = 0;
  }, [centered, onClose, swipeToClose]);

  if (!mounted) return null;

  const positionStyle: React.CSSProperties = centered
    ? { top: '50%', left: '50%' }
    : { bottom: bottomOffset, left: '50%' };

  // Enter/exit transforms — opacity + translate only (no scale/blur jank on Android).
  const cardTransform = centered
    ? (visible ? 'translate(-50%, -50%)' : 'translate(-50%, calc(-50% + 8px))')
    : (visible ? 'translateX(-50%) translateY(0)' : 'translateX(-50%) translateY(16px)');

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        data-native-ad-blocker
        className="fixed inset-0"
        style={{
          zIndex,
          background: 'hsl(var(--background) / 0.64)',
          backdropFilter: BACKDROP_BLUR,
          WebkitBackdropFilter: BACKDROP_BLUR,
          opacity: visible ? 1 : 0,
          transition: `opacity ${visible ? ENTER_MS : EXIT_MS}ms ease-out`,
          willChange: 'opacity',
          pointerEvents: 'auto',
        }}
        onClick={closeOnBackdrop ? onClose : undefined}
      />

      {/* Card */}
      <div
        ref={cardRef}
        className={`fixed w-[92vw] flex flex-col ${className}`}
        style={{
          zIndex: zIndex + 1,
          maxWidth,
          ...positionStyle,
          background: POPUP_BG,
          backdropFilter: CARD_BLUR,
          WebkitBackdropFilter: CARD_BLUR,
          border: `1px solid ${POPUP_BORDER}`,
          borderRadius: 18,
          boxShadow: POPUP_SHADOW,
          opacity: visible ? 1 : 0,
          transform: cardTransform,
          transition: `transform ${visible ? ENTER_MS : EXIT_MS}ms ${EASE}, opacity ${visible ? ENTER_MS : EXIT_MS}ms ease-out`,
          willChange: 'transform, opacity',
          pointerEvents: 'auto',
        }}
        onClick={e => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        {/* Drag handle */}
        {!centered && (
          <div className="flex justify-center pt-2.5 pb-1 flex-shrink-0">
            <div className="w-8 h-[3px] rounded-full" style={{ background: 'hsl(var(--muted-foreground) / 0.24)' }} />
          </div>
        )}

        {/* Header: Icon + Title (left) | Close (right) */}
        {(title || showClose) && (
          <div className="flex items-start gap-3 px-5 pt-3 pb-1 text-foreground">
            {icon && (
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
                style={{
                  background: 'hsl(var(--bg-secondary) / 0.85)',
                  border: '1px solid hsl(var(--border-color))',
                }}
              >
                {icon}
              </div>
            )}
            <div className="flex-1 min-w-0 pt-0.5">
              {title && (
                <h3 className="text-[14px] font-semibold text-foreground tracking-tight leading-tight">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-[11px] leading-snug mt-1 text-muted-foreground">
                  {subtitle}
                </p>
              )}
            </div>
            {showClose && (
              <button
                onClick={onClose}
                className="w-7 h-7 rounded-lg flex items-center justify-center active:scale-90 transition-all flex-shrink-0"
                style={{ color: 'hsl(var(--muted-foreground) / 0.78)' }}
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Body */}
        <div className="px-5 pb-5 pt-2 text-foreground">
          {children}
        </div>
      </div>
    </>,
    document.body
  );
}

/** Primary CTA button */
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
  const base = 'w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[13px] font-semibold transition-all active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed';
  const variants: Record<string, string> = {
    primary: 'text-primary-foreground',
    ghost: 'text-foreground/50 hover:text-foreground/70',
    danger: 'text-loss bg-loss/8 border border-loss/15',
  };

  const primaryStyle: React.CSSProperties | undefined = variant === 'primary' ? {
    background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(199 89% 48%))',
    boxShadow: '0 4px 20px -4px hsl(var(--primary) / 0.35)',
  } : undefined;

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${variants[variant]} ${className}`}
      style={primaryStyle}
    >
      {children}
    </button>
  );
}

/** @deprecated Use subtitle prop on GlassPopup instead */
export function CreditsPill({ credits }: { credits: number | null }) {
  return null;
}
