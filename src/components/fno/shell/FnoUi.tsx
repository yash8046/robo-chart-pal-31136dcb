import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function FnoStatus({ tone, children }: { tone: 'gain' | 'warning' | 'muted'; children: ReactNode }) {
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', tone === 'gain' && 'bg-gain/15 text-gain', tone === 'warning' && 'bg-warning/15 text-warning', tone === 'muted' && 'bg-muted/50 text-muted-foreground')}>
    {tone === 'gain' && <span className="h-1.5 w-1.5 rounded-full bg-gain" />}{children}
  </span>;
}

