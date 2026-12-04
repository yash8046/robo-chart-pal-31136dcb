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
    <div role="tablist" aria-label={label} className="relative isolate inline-flex w-fit max-w-full items-center rounded-full glass-surface border border-border/40 p-1">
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
          className={cn('relative min-h-11 min-w-0 gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors hover:bg-transparent active:scale-[0.98] sm:px-4 md:gap-2 md:px-5 md:text-[13px]', active ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
          {active && <motion.span layoutId={`market-view-${id}`} transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.32, 0.72, 0, 1] }} className="pointer-events-none absolute inset-0 z-0 rounded-full bg-primary/15 ring-1 ring-primary/25" />}
          <tab.icon className="relative z-10 h-3.5 w-3.5 shrink-0 md:h-4 md:w-4" />
          <span className="relative z-10 truncate">{tab.label}</span>
        </Button>;
      })}
    </div>
  );
}