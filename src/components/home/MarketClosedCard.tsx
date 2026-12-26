// Explore tabs of Stocks and F&O: while the market is closed, when it opens next, which other market is
// open now, and Replay as the thing that always works. Shows nothing during trading hours.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, History, Moon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { useTradingHolidays } from '@/lib/fno/config';
import { usePageVisible } from '@/hooks/usePageVisible';
import { useTradingStore } from '@/stores/tradingStore';
import { clockTime, closedMarket, countdown, openingText, shortWait } from '@/lib/closedMarket';
import { cn } from '@/lib/utils';

/** The time, each second while `fast` and otherwise twice a minute. Stands still in the background. */
function useNow(fast: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, fast ? 1000 : 30_000);
    return () => window.clearInterval(timer);
  }, [fast, visible]);
  return now;
}

/** A callback ref plus whether its element is on screen, so the seconds only run where someone sees them. */
function useOnScreen() {
  const observer = useRef<IntersectionObserver | null>(null);
  const [seen, setSeen] = useState(false);
  const ref = useRef((element: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element) { setSeen(false); return; }
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    observer.current = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting));
    observer.current.observe(element);
  });
  return [ref.current, seen] as const;
}

export default function MarketClosedCard({ tab }: { tab: 'stocks' | 'fno' }) {
  useTradingHolidays();
  const region = useTradingStore(s => (s.marketRegion === 'US' ? 'US' : 'IN'));
  const replay = useFeatureEnabled('fno_enabled', true);
  const [ref, seen] = useOnScreen();
  const now = useNow(seen);
  const closed = closedMarket(tab, region, now);
  if (!closed) return null;

  return (
    <section ref={ref} aria-label="Market hours" className="overflow-hidden rounded-2xl border border-border/40 bg-card/80 shadow-sm">
      <div className="bg-gradient-to-b from-primary/[0.09] to-transparent px-4 pb-4 pt-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-foreground">
            <Moon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span className="truncate">{closed.title} {closed.opensAt ? 'open in' : 'are closed'}</span>
          </h2>
          {closed.holiday && <span className="max-w-[45%] shrink-0 truncate rounded-full bg-warning/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-warning">{closed.holiday}</span>}
        </div>
        {closed.opensAt && <>
          <div role="timer" aria-label={`Opens in ${shortWait(closed.opensAt - now)}`} className="mt-3 flex gap-2">
            {countdown(closed.opensAt - now).map(part => (
              <div key={part.label} aria-hidden className="min-w-0 flex-1 rounded-xl border border-border/40 bg-background/60 py-2 text-center">
                <p className="text-[22px] font-semibold leading-7 tabular-nums text-foreground">{String(part.value).padStart(2, '0')}</p>
                <p className="text-[11px] leading-4 text-muted-foreground">{part.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] tabular-nums text-muted-foreground">{openingText(closed.opensAt, closed.region)}</p>
        </>}
      </div>

      {closed.others.map(market => (
        <Link key={market.key} to={market.to} className="flex min-h-12 items-center gap-2.5 border-t border-border/40 px-4 text-[13px] active:bg-muted/40">
          <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', market.open ? 'bg-gain' : 'bg-muted-foreground/40')} />
          <span className="font-medium text-foreground">{market.label}</span>
          <span className={cn('ml-auto text-right text-[12px] tabular-nums', market.open ? 'text-gain' : 'text-muted-foreground')}>
            {market.at === null ? 'Closed' : market.open ? `Open until ${clockTime(market.at)}` : `Opens in ${shortWait(market.at - now)}`}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
        </Link>
      ))}

      {replay && (
        <div className="flex items-center gap-3 border-t border-border/40 px-4 py-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gain/10 text-gain"><History className="h-5 w-5" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-foreground">Replay trading is open</p>
            <p className="text-[11px] leading-snug text-muted-foreground">Practise on a past market day, at your own speed.</p>
          </div>
          <Button asChild className="min-h-10 shrink-0 rounded-full px-4 text-[13px]"><Link to="/fno?tab=replay">Start</Link></Button>
        </div>
      )}
    </section>
  );
}
