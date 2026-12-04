import { useId } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface MarketTab<K extends string> { key: K; label: string; icon: LucideIcon }

export default function MarketViewTabs<K extends string>({ tabs, value, onChange, label }: {
  tabs: readonly MarketTab<K>[]; value: NoInfer<K>; onChange: (key: NoInfer<K>) => void; label: string;
}) {
  const id = useId();
  const reducedMotion = useReducedMotion();
  return (
    <div role="tablist" aria-label={label} className="relative isolate flex w-full max-w-lg items-center gap-1 rounded-xl border border-border/50 bg-muted/40 p-1">
      {tabs.map((tab, index) => {
        const active = value === tab.key;
        return <Button key={tab.key} variant="ghost" role="tab" aria-selected={active} tabIndex={active ? 0 : -1}
          onClick={() => onChange(tab.key)}
          onKeyDown={event => {
            const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
            if (!offset && event.key !== 'Home' && event.key !== 'End') return;
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + offset + tabs.length) % tabs.length;
            const target = tabs[next];
            if (!target) return;
            onChange(target.key);
            const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]');
            buttons?.[next]?.focus();
          }}
          className={cn('relative min-h-11 min-w-0 flex-1 gap-1 rounded-lg px-1 text-[11px] hover:bg-transparent sm:gap-1.5 sm:px-2 sm:text-xs md:px-5 md:text-[13px]', active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {active && <motion.span layoutId={`market-view-${id}`} transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.32, 0.72, 0, 1] }} className="pointer-events-none absolute inset-0 z-0 rounded-lg border border-border/70 bg-card shadow-sm" />}
          <tab.icon className={cn('relative z-10 h-4 w-4', active && 'text-primary', active && tab.key === 'watchlist' && 'fill-primary/20')} />
          <span className="relative z-10 truncate">{tab.label}</span>
        </Button>;
      })}
    </div>
  );
}