import { type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import GlassPopup from '@/components/ui/glass-popup';
import { haptics } from '@/lib/haptics';

export type ConfirmTone = 'primary' | 'danger' | 'success' | 'warning';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  loading?: boolean;
  /** Optional highlight rendered above the description (e.g. "+₹25,000"). */
  highlight?: ReactNode;
}

const TONE: Record<ConfirmTone, {
  accent: string;        // hsl token (no var() wrapper)
  ring: string;          // outer halo color
  text: string;          // label color on confirm btn
  bg: string;            // confirm btn bg
  iconBg: string;        // halo bg behind icon
}> = {
  primary: {
    accent: 'var(--primary)',
    ring:   'hsl(var(--primary) / 0.30)',
    text:   'hsl(var(--primary-foreground))',
    bg:     'linear-gradient(180deg, hsl(var(--primary)) 0%, hsl(var(--primary) / 0.88) 100%)',
    iconBg: 'radial-gradient(circle at 50% 30%, hsl(var(--primary) / 0.32), hsl(var(--primary) / 0.05) 70%)',
  },
  success: {
    accent: 'var(--gain)',
    ring:   'hsl(var(--gain) / 0.30)',
    text:   '#0a1a10',
    bg:     'linear-gradient(180deg, hsl(var(--gain)) 0%, hsl(var(--gain) / 0.88) 100%)',
    iconBg: 'radial-gradient(circle at 50% 30%, hsl(var(--gain) / 0.32), hsl(var(--gain) / 0.05) 70%)',
  },
  warning: {
    accent: 'var(--warning)',
    ring:   'hsl(var(--warning) / 0.30)',
    text:   '#1a1206',
    bg:     'linear-gradient(180deg, hsl(var(--warning)) 0%, hsl(var(--warning) / 0.88) 100%)',
    iconBg: 'radial-gradient(circle at 50% 30%, hsl(var(--warning) / 0.32), hsl(var(--warning) / 0.05) 70%)',
  },
  danger: {
    accent: 'var(--loss)',
    ring:   'hsl(var(--loss) / 0.32)',
    text:   '#fff',
    bg:     'linear-gradient(180deg, hsl(var(--loss)) 0%, hsl(var(--loss) / 0.88) 100%)',
    iconBg: 'radial-gradient(circle at 50% 30%, hsl(var(--loss) / 0.32), hsl(var(--loss) / 0.05) 70%)',
  },
};

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  icon,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading = false,
  highlight,
}: ConfirmDialogProps) {
  const t = TONE[tone];

  const handleConfirm = () => {
    if (loading) return;
    try { haptics.medium?.(); } catch {}
    void onConfirm();
  };

  return (
    <GlassPopup
      open={open}
      onClose={() => { if (!loading) onClose(); }}
      centered
      showClose={false}
      maxWidth={340}
      zIndex={9500}
      className="!p-0"
    >
      <div className="flex flex-col items-center text-center px-5 pt-7 pb-5">
        {/* Halo + Icon */}
        <div
          className="relative flex items-center justify-center w-16 h-16 rounded-full mb-4"
          style={{
            background: t.iconBg,
            boxShadow: `0 0 0 1px ${t.ring} inset, 0 12px 32px -10px ${t.ring}`,
          }}
        >
          <div
            className="absolute inset-0 rounded-full animate-pulse"
            style={{ boxShadow: `0 0 24px 2px ${t.ring}`, opacity: 0.55 }}
            aria-hidden
          />
          <div className="relative" style={{ color: `hsl(${t.accent})` }}>
            {icon}
          </div>
        </div>

        {/* Highlight chip (e.g. +₹25,000) */}
        {highlight && (
          <div
            className="mb-3 px-3 py-1 rounded-full text-[13px] font-mono font-bold tracking-tight"
            style={{
              background: `hsl(${t.accent} / 0.12)`,
              color: `hsl(${t.accent})`,
              border: `1px solid hsl(${t.accent} / 0.25)`,
            }}
          >
            {highlight}
          </div>
        )}

        <h3 className="text-[17px] font-bold text-foreground tracking-tight leading-snug">
          {title}
        </h3>
        {description && (
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground/85 max-w-[280px]">
            {description}
          </p>
        )}

        {/* Actions */}
        <div className="mt-6 w-full grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="h-11 rounded-2xl font-semibold text-[13px] text-foreground/80 transition-all active:scale-[0.97] disabled:opacity-50"
            style={{
              background: 'hsl(var(--bg-secondary) / 0.7)',
              border: '1px solid hsl(var(--border-color))',
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading}
            className="h-11 rounded-2xl font-bold text-[13px] flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] disabled:opacity-60"
            style={{
              background: t.bg,
              color: t.text,
              boxShadow: `0 8px 20px -8px ${t.ring}, 0 0 0 0.5px hsl(${t.accent} / 0.45) inset`,
            }}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? 'Please wait…' : confirmLabel}
          </button>
        </div>
      </div>
    </GlassPopup>
  );
}
