import { useEffect, useState, RefObject } from 'react';
import { motion } from 'framer-motion';

interface Props {
  /** Container the highlight is positioned within */
  containerRef: RefObject<HTMLElement>;
  /** data-tour-id of the target element inside the container */
  targetId?: string;
}

/**
 * Draws an animated ring around a mock element. Pure DOM measurement —
 * no overlap with production UI. If no target is found we just render nothing.
 */
export function TutorialHighlight({ containerRef, targetId }: Props) {
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!targetId || !containerRef.current) {
      setRect(null);
      return;
    }
    const container = containerRef.current;

    const measure = () => {
      const el = container.querySelector<HTMLElement>(`[data-tour-id="${targetId}"]`);
      if (!el) {
        setRect(null);
        return;
      }
      const c = container.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      setRect({
        top: r.top - c.top - 6,
        left: r.left - c.left - 6,
        width: r.width + 12,
        height: r.height + 12,
      });
      // Make sure the target is visible within the scrollable mock screen.
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    };

    // Slight delay lets enter-animations settle before measuring.
    const t = setTimeout(measure, 120);
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(t);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [targetId, containerRef]);

  if (!rect) return null;

  return (
    <motion.div
      key={targetId}
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.25 }}
      className="pointer-events-none absolute rounded-2xl ring-2 ring-primary"
      style={{
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        boxShadow: '0 0 0 9999px hsl(var(--background) / 0.55), 0 0 30px 4px hsl(var(--primary) / 0.55)',
      }}
    >
      <motion.div
        className="absolute inset-0 rounded-2xl ring-2 ring-primary/60"
        animate={{ opacity: [0.6, 0.15, 0.6] }}
        transition={{ duration: 1.8, repeat: Infinity }}
      />
    </motion.div>
  );
}
