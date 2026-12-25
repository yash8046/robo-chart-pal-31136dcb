import { useEffect, useState } from 'react';
import { RotateCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAutoRetry } from '@/hooks/useAutoRetry';

/** Heights of the drawn candles, in percent. Fixed, and drawn without a price: nobody should read them as data. */
const CANDLES = [[52, 20], [46, 26], [55, 16], [48, 24], [40, 22], [44, 14], [34, 24], [38, 18], [28, 26], [33, 16], [26, 22], [30, 14], [20, 24], [25, 18]];

/**
 * Lies over a chart until its candles are there. The chart below keeps its size, so nothing jumps,
 * and candles of the previous symbol are never seen under a new name.
 */
export default function ChartLoading({ state, message, onRetry, className }: {
  state: 'loading' | 'error' | 'empty' | 'ready'; message?: string | null; onRetry?: () => void; className?: string;
}) {
  const [slow, setSlow] = useState(false);
  const [gone, setGone] = useState(state === 'ready');
  useAutoRetry(state === 'error' ? 'failed' : state === 'loading' ? 'loading' : 'done', onRetry);
  useEffect(() => {
    setSlow(false);
    if (state === 'ready') { const t = window.setTimeout(() => setGone(true), 220); return () => window.clearTimeout(t); }
    setGone(false);
    if (state !== 'loading') return;
    const t = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(t);
  }, [state]);
  if (state === 'ready' && gone) return null;
  const busy = state === 'loading' || state === 'ready';
  return (
    <div
      aria-busy={state === 'loading'}
      className={cn('absolute inset-0 z-[3] flex flex-col items-center justify-center gap-4 overflow-hidden bg-[hsl(var(--chart-bg))] px-6 text-center transition-opacity duration-200 motion-reduce:transition-none', state === 'ready' && 'pointer-events-none opacity-0', className)}
    >
      {busy ? (
        <>
          <div aria-hidden className="flex h-2/5 max-h-44 w-3/4 max-w-sm items-stretch justify-between">
            {CANDLES.map(([top, height], i) => (
              <span key={i} className="chart-ghost relative w-[4.5%]" style={{ animationDelay: `${i * 90}ms` }}>
                <span className="absolute left-1/2 w-px bg-current" style={{ top: `${top - 8}%`, height: `${height + 16}%` }} />
                <span className="absolute inset-x-0 rounded-[2px] bg-current" style={{ top: `${top}%`, height: `${height}%` }} />
              </span>
            ))}
          </div>
          <p role="status" className="text-xs text-muted-foreground">{state === 'ready' ? '' : slow ? 'Still loading. The connection is slow.' : 'Loading chart'}</p>
        </>
      ) : (
        <>
          {state === 'error' && <WifiOff aria-hidden className="h-6 w-6 text-muted-foreground" />}
          <p role={state === 'error' ? 'alert' : 'status'} className="max-w-xs text-sm text-muted-foreground">{message || (state === 'error' ? 'The chart could not be loaded. Check your connection.' : 'There are no candles for this period yet.')}</p>
          {onRetry && <Button variant="outline" size="sm" className="min-h-10" onClick={onRetry}><RotateCw className="mr-2 h-4 w-4" />Try again</Button>}
        </>
      )}
    </div>
  );
}
