import { useId, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

export interface SegmentedOption<K extends string> { key: K; label: ReactNode; count?: number }

/** Full-width switch between a few views. The selection slides to the tapped side. */
export function Segmented<K extends string>({ options, value, onChange, label, className, compact }: {
  options: readonly SegmentedOption<K>[]; value: NoInfer<K>; onChange: (key: NoInfer<K>) => void; label: string; className?: string; compact?: boolean;
}) {
  const id = useId();
  const still = useReducedMotion();
  const move = (index: number, group: HTMLElement | null) => {
    const next = (index + options.length) % options.length;
    onChange(options[next].key);
    group?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={cn('isolate flex w-full rounded-full bg-muted/50 p-1', className)}>
      {options.map((o, i) => {
        const active = o.key === value;
        return (
          <button
            key={o.key} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.key)}
            onKeyDown={e => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              move(i + (e.key === 'ArrowRight' ? 1 : -1), e.currentTarget.parentElement);
            }}
            className={cn('relative min-w-0 flex-1 rounded-full px-2 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring', compact ? 'min-h-9' : 'min-h-10', active ? 'text-foreground' : 'text-muted-foreground')}
          >
            {active && <motion.span layoutId={`seg-${id}`} transition={{ duration: still ? 0 : 0.2, ease: [0.32, 0.72, 0, 1] }} className="absolute inset-0 -z-10 rounded-full bg-card shadow-sm ring-1 ring-border/60" />}
            <span className="flex items-center justify-center gap-1.5 truncate">{o.label}{o.count !== undefined && <span className="text-xs tabular-nums opacity-60">{o.count}</span>}</span>
          </button>
        );
      })}
    </div>
  );
}
