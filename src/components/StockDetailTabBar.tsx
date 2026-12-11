import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface StockDetailTab {
  id: string;
  label: string;
}

/**
 * the upstream-style sticky horizontal tab bar with an animated underline.
 * - Horizontally scrollable when tabs overflow
 * - Underline slides between tabs (250ms ease)
 * - Auto-scrolls the active tab into view
 * - Sticks to the top of the parent scroll container
 */
export function StockDetailTabBar({
  tabs,
  activeId,
  onChange,
}: {
  tabs: StockDetailTab[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({ left: 0, width: 0 });

  useLayoutEffect(() => {
    const btn = btnRefs.current[activeId];
    const list = listRef.current;
    if (!btn || !list) return;
    const listRect = list.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setIndicator({
      left: btnRect.left - listRect.left + list.scrollLeft,
      width: btnRect.width,
    });
  }, [activeId, tabs]);

  useEffect(() => {
    const btn = btnRefs.current[activeId];
    btn?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [activeId]);

  return (
    <div
      data-ad-safe-zone-top="stock-detail-tabs"
      className="sticky top-0 z-20 -mx-0 px-0"
      style={{
        background: 'hsl(var(--background) / 0.85)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        borderBottom: '1px solid hsl(var(--border) / 0.25)',
      }}
    >
      <div
        ref={listRef}
        className="relative flex gap-1 overflow-x-auto scrollbar-none px-3 py-2"
        role="tablist"
      >
        {tabs.map((t) => {
          const active = t.id === activeId;
          return (
            <button
              key={t.id}
              ref={(el) => { btnRefs.current[t.id] = el; }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.id)}
              className={cn(
                'shrink-0 px-3.5 py-2 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors duration-200 active:scale-[0.97]',
                active ? 'text-primary' : 'text-muted-foreground/70 hover:text-foreground/80'
              )}
            >
              {t.label}
            </button>
          );
        })}
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 h-[2.5px] rounded-full bg-primary transition-all duration-[250ms] ease-out"
          style={{
            left: indicator.left + 8,
            width: Math.max(0, indicator.width - 16),
            boxShadow: '0 0 12px hsl(var(--primary) / 0.55)',
          }}
        />
      </div>
    </div>
  );
}
