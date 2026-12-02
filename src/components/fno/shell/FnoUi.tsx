import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Shared F&O primitives so every screen uses one radius, padding and type scale. */
export function FnoCard({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('rounded-2xl border border-border/60 bg-card', className)}>{children}</section>;
}

export function FnoSectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="mb-2 flex items-center justify-between px-1"><h2 className="text-sm font-semibold text-foreground">{title}</h2>{action}</div>;
}

export function FnoMetric({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: 'gain' | 'loss' | 'muted'; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/30 px-3 py-2.5">
      <p className="truncate text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className={cn('mt-0.5 truncate font-mono text-sm font-semibold tabular-nums', tone === 'gain' && 'text-gain', tone === 'loss' && 'text-loss', tone === 'muted' && 'text-muted-foreground')}>{value}</p>
      {sub && <p className="truncate text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function FnoStatus({ tone, children }: { tone: 'gain' | 'warning' | 'muted'; children: ReactNode }) {
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', tone === 'gain' && 'bg-gain/15 text-gain', tone === 'warning' && 'bg-warning/15 text-warning', tone === 'muted' && 'bg-muted/50 text-muted-foreground')}>
    {tone === 'gain' && <span className="h-1.5 w-1.5 rounded-full bg-gain" />}{children}
  </span>;
}

export function FnoToolRow({ icon: Icon, label, hint, badge, onClick }: { icon: React.ComponentType<{ className?: string }>; label: string; hint: string; badge?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/30 active:bg-muted/40">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{label}</span><span className="block truncate text-xs text-muted-foreground">{hint}</span></span>
      {badge}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

export const changeTone = (v: number | null) => v == null || v === 0 ? 'muted' as const : v > 0 ? 'gain' as const : 'loss' as const;
