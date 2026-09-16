import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface RevealProps {
  children: ReactNode;
  /** Stagger delay in ms. */
  delay?: number;
  className?: string;
  as?: ElementType;
  id?: string;
}

/**
 * Scroll-triggered reveal built on IntersectionObserver + a single CSS class.
 * No animation library, no layout shift — only opacity/transform are animated,
 * and `prefers-reduced-motion` is honoured in index.css.
 */
export function Reveal({ children, delay = 0, className, as: Tag = 'div', id }: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  // During server prerendering there is no IntersectionObserver, so start in
  // the revealed state: the static HTML a crawler (or a visitor with
  // JavaScript disabled) receives must be visible, not stuck at opacity 0.
  const [shown, setShown] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = ref.current;
    if (!el || shown) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);

  return (
    <Tag
      id={id}
      ref={ref as never}
      className={cn('lp-reveal', shown && 'is-in', className)}
      style={{ ['--lp-delay' as string]: `${delay}ms` }}
    >
      {children}
    </Tag>
  );
}
