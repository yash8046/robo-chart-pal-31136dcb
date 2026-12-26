// The ticker tape: prices that glide past above Stocks and F&O. Tools → Ticker tape decides whether it
// is there and what it shows (lib/tickerTape.ts); the prices come from useTickerItems.
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { isNseOpen } from '@/hooks/useIndexQuotes';
import { useSubscription } from '@/hooks/useSubscription';
import { useTickerItems, type TickerItem } from '@/hooks/useTickerItems';
import { changeTone, signedPct } from '@/lib/change';
import { getActiveCurrency } from '@/lib/exchangeRate';
import { isGuestMode } from '@/lib/guestMode';
import { tickerPace, useTickerTape, type TickerSize } from '@/lib/tickerTape';
import { cn } from '@/lib/utils';
import { useTradingStore } from '@/stores/tradingStore';

const DIGITS_EVERY_MS = 200;
/** Decimals for the NIFTY price that move several times a second while NSE is open, null when they rest.
 *  Pro and Elite. Never on iOS: digits that are not the real price are false information under App
 *  Review 1.1.6 and 2.3.1. The points in front of them always are the real ones. */
function useMovingDecimals(): number | null {
  const { plan } = useSubscription();
  const [open, setOpen] = useState(isNseOpen);
  const [decimals, setDecimals] = useState<number | null>(null);
  const on = open && (plan === 'trader' || plan === 'pro') && Capacitor.getPlatform() !== 'ios';
  useEffect(() => {
    const timer = window.setInterval(() => setOpen(isNseOpen()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!on) { setDecimals(null); return; }
    // NSE moves in steps of 0.05.
    const move = () => setDecimals(Math.floor(Math.random() * 20) * 0.05);
    move();
    const timer = window.setInterval(move, DIGITS_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [on]);
  return decimals;
}
function NiftyPrice({ price, format }: { price: number; format: TickerItem['format'] }) {
  const decimals = useMovingDecimals();
  return <>{format(decimals === null ? price : Math.floor(price) + decimals)}</>;
}

const RESUME_AFTER_MS = 2_000;
/** Smallest movement of the strip the eye can follow. */
const STEP_PX = 0.5;
const SIZE: Record<TickerSize, string> = { small: 'h-8 text-[11px]', medium: 'h-9 text-[12.5px]', large: 'h-11 text-[15px]' };

export function MarketTicker({ items, loading = false, pace, size = 'medium', onSelect, className }: {
  items: TickerItem[];
  loading?: boolean;
  /** Pixels a second; 0 leaves the strip to the finger. */
  pace: number;
  size?: TickerSize;
  onSelect?: (item: TickerItem) => void;
  className?: string;
}) {
  const drag = useRef({ active: false, startX: 0, scrollLeft: 0 });
  const scroller = useRef<HTMLDivElement>(null);
  const holdUntil = useRef(0);
  const hold = () => { holdUntil.current = performance.now() + RESUME_AFTER_MS; };

  // Moves scrollLeft and not a CSS transform, so touch, drag and wheel keep working. The list is there
  // twice; jumping back by the width of one copy cannot be seen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || loading || !pace || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let timer = 0;
    let last = performance.now();
    let pos = el.scrollLeft;
    let written = pos;
    let width = 0;
    const copy = el.firstElementChild as HTMLElement | null;
    const measure = () => { width = copy?.offsetWidth ?? 0; };
    const frame = (now: number) => {
      const dt = Math.min(now - last, 100);
      last = now;
      // Any position we did not set ourselves is the user scrolling.
      if (Math.abs(el.scrollLeft - written) > 2) { pos = written = el.scrollLeft; holdUntil.current = now + RESUME_AFTER_MS; }
      if (width > 0 && now >= holdUntil.current && !drag.current.active) {
        pos += (pace * dt) / 1000;
        if (pos >= width) pos -= width;
        if (Math.abs(pos - written) >= STEP_PX) { el.scrollLeft = pos; written = pos; }
      }
      // Sleep until the next visible step: asking for every frame redraws the whole screen 120 times a second.
      const wait = now < holdUntil.current || !width ? 100 : ((STEP_PX - Math.abs(pos - written)) * 1000) / pace;
      timer = window.setTimeout(() => { raf = requestAnimationFrame(frame); }, Math.min(100, wait - 8));
    };
    const run = () => { stop(); last = performance.now(); raf = requestAnimationFrame(frame); };
    const stop = () => { window.clearTimeout(timer); cancelAnimationFrame(raf); };
    measure();
    const resize = 'ResizeObserver' in window && copy ? new ResizeObserver(measure) : null;
    if (copy) resize?.observe(copy);
    // Scrolled out of view, the strip has nothing to move for.
    const seen = 'IntersectionObserver' in window ? new IntersectionObserver(([e]) => (e.isIntersecting ? run() : stop())) : null;
    if (seen) seen.observe(el); else run();
    return () => { stop(); resize?.disconnect(); seen?.disconnect(); };
  }, [loading, pace]);

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (delta && el.scrollWidth > el.clientWidth) el.scrollLeft += delta;
  };
  const onMouseDown = (event: MouseEvent<HTMLDivElement>) => { drag.current = { active: true, startX: event.clientX, scrollLeft: event.currentTarget.scrollLeft }; };
  const onMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (!drag.current.active) return;
    event.preventDefault();
    event.currentTarget.scrollLeft = drag.current.scrollLeft - (event.clientX - drag.current.startX);
  };
  const endDrag = () => { drag.current.active = false; };

  return (
    <div
      ref={scroller} role="group" aria-label="Market ticker" aria-busy={loading || undefined}
      onPointerDown={hold} onWheel={onWheel} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseLeave={endDrag} onMouseUp={endDrag}
      className={cn(
        '-mx-4 flex max-w-[calc(100%+2rem)] cursor-grab touch-pan-x select-none items-stretch overflow-x-auto overscroll-x-contain whitespace-nowrap active:cursor-grabbing scrollbar-none',
        // The prices fade in and out at the edges and are never cut through the middle of a number.
        '[mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%_-_28px),transparent)]',
        SIZE[size], className,
      )}
    >
      {loading ? (
        <div className="flex items-center gap-x-6 pl-4">
          {[88, 120, 104, 96, 112].map(width => <span key={width} style={{ width }} className="h-3 shrink-0 animate-pulse rounded-full bg-foreground/10" />)}
        </div>
      ) : (pace ? [0, 1] : [0]).map(copy => (
        <div key={copy} aria-hidden={copy === 1 || undefined} className={cn('flex min-w-full shrink-0 items-stretch justify-around gap-x-6', pace ? 'px-3' : 'px-7')}>
          {items.map(item => (
            <button
              key={item.key} type="button" tabIndex={copy === 1 ? -1 : undefined} onClick={() => onSelect?.(item)}
              className="flex shrink-0 items-center gap-x-1.5 rounded-md font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:opacity-60"
            >
              <span className="text-muted-foreground">{item.name}</span>
              <span className="text-foreground">{item.price === null ? '—' : item.key === '^NSEI' ? <NiftyPrice price={item.price} format={item.format} /> : item.format(item.price)}</span>
              {/* Without a previous close the change is unknown, not zero. */}
              {item.price !== null && item.changePct !== null && <span className={changeTone(item.changePct)}>{signedPct(item.changePct)}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The user's own market. The store's region follows the chart that was opened last, so it comes last. */
export function resolveHomeRegion(storeRegion: 'IN' | 'US'): 'IN' | 'US' {
  try {
    const guest = isGuestMode() ? localStorage.getItem('algoinsight_guest_region_chosen') : null;
    if (guest === 'US' || guest === 'IN') return guest;
  } catch { /* storage blocked */ }
  const currency = getActiveCurrency();
  return currency === 'USD' ? 'US' : currency === 'INR' ? 'IN' : storeRegion;
}

function ConnectedTicker({ forceRegion, preview, className }: { forceRegion?: 'IN' | 'US'; preview?: boolean; className?: string }) {
  const prefs = useTickerTape();
  const navigate = useNavigate();
  const storeRegion = useTradingStore(s => s.marketRegion);
  const { items, loading } = useTickerItems(forceRegion ?? resolveHomeRegion(storeRegion), prefs);
  if (!items.length) return null;
  return <MarketTicker items={items} loading={loading} pace={prefs.autoScroll ? tickerPace(prefs.speed) : 0} size={prefs.size} onSelect={preview ? undefined : item => navigate(item.to)} className={className} />;
}

/** `forceRegion`: F&O is Indian for every account. `preview`: a tap opens nothing. */
export default function MarketIndices(props: { forceRegion?: 'IN' | 'US'; preview?: boolean; className?: string }) {
  // Without the strip its stream and polling are closed too.
  return useTickerTape().enabled ? <ConnectedTicker {...props} /> : null;
}
