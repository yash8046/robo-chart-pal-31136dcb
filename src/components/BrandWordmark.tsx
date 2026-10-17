import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

type BrandWordmarkProps = HTMLAttributes<HTMLSpanElement>;

/**
 * Canonical Algo Insight wordmark. Keep all visible brand labels routed through
 * this component so typography, spacing, and brand colors stay consistent.
 */
export default function BrandWordmark({ className, ...props }: BrandWordmarkProps) {
  return (
    <span
      aria-label="Algo Insight"
      className={cn('inline-flex whitespace-nowrap font-sans font-bold tracking-normal', className)}
      {...props}
    >
      <span aria-hidden="true" className="text-brand-algo">Algo</span>
      <span aria-hidden="true" className="brand-insight-text">Insight</span>
    </span>
  );
}