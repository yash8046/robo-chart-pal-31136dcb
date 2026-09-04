import { useEffect, useRef, useState } from 'react';
import { getLastPrice, setLastPrice } from '@/lib/lastPriceCache';

interface AnimatedNumberProps {
  value: number;
  format?: (v: number) => string;
  duration?: number;
  className?: string;
  /**
   * If provided, the last "good" (> 0) value is persisted to localStorage
   * under this key. When the incoming `value` is 0 / NaN (e.g. while a
   * fresh quote is being fetched), the cached value is displayed instead
   * so the UI never flashes "$0" and then snaps to the real price.
   * Subsequent updates tween from the cached value to the new one.
   */
  cacheKey?: string;
}

// A value is "usable" if it is a real number. The extra `> 0` requirement only
// applies to cached price displays (cacheKey set), where 0 means "quote not
// loaded yet". Plain values (e.g. change %, which can be negative or zero) must
// always update, otherwise the UI freezes on the first positive number it saw.
function isUsable(n: number, requirePositive: boolean): boolean {
  return Number.isFinite(n) && (!requirePositive || n > 0);
}


export default function AnimatedNumber({
  value,
  format,
  duration = 400,
  className = '',
  cacheKey,
}: AnimatedNumberProps) {
  // Seed initial display: prefer the incoming value if usable, otherwise
  // fall back to the cached last-known value so we don't flash 0.
  const seed = (() => {
    if (isUsable(value, !!cacheKey)) return value;
    if (cacheKey) {
      const cached = getLastPrice(cacheKey);
      if (cached != null) return cached;
    }
    return value;
  })();

  const [display, setDisplay] = useState(seed);
  const prevRef = useRef(seed);
  const rafRef = useRef<number>(0);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    // Ignore "empty" updates entirely — keep showing the previous/cached value
    // until a real quote arrives. Then tween from prev → new and persist.
    if (!isUsable(value, !!cacheKey)) return;

    const prev = prevRef.current;
    if (prev === value) return;

    if (cacheKey) setLastPrice(cacheKey, value);

    const direction = value > prev ? 'up' : 'down';
    setFlash(direction);
    const flashTimer = setTimeout(() => setFlash(null), 600);

    const start = performance.now();
    const from = prev;
    const to = value;

    const animate = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + (to - from) * eased);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate);
      } else {
        setDisplay(to);
      }
    };

    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(animate);
    prevRef.current = value;

    return () => {
      cancelAnimationFrame(rafRef.current);
      clearTimeout(flashTimer);
    };
  }, [value, duration, cacheKey]);

  const formatted = format ? format(display) : display.toFixed(2);

  return (
    <span className={`${className} ${flash === 'up' ? 'price-flash-up' : flash === 'down' ? 'price-flash-down' : ''}`}>
      {formatted}
    </span>
  );
}
