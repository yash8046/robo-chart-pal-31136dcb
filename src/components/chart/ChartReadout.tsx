import { useEffect, useState } from 'react';
import type { IChartApi, MouseEventParams, Time } from 'lightweight-charts';
import { compactVolume } from '@/lib/fno/terminalFormat';
import { chartColors, readoutPrice, useChartSettings } from '@/lib/chartSettings';
import { cn } from '@/lib/utils';

export interface ReadoutBar { time: unknown; open: number; high: number; low: number; close: number; volume?: number | null }

/** Open, high, low and close of the touched candle, otherwise of the newest one. */
export default function ChartReadout({ chart, bars, version, onlyTouched, className }: {
  chart: IChartApi | null; bars: readonly ReadoutBar[]; /** For a list that is changed in place. */ version?: number;
  /** Show it only while a candle is touched. */ onlyTouched?: boolean; className?: string;
}) {
  const settings = useChartSettings();
  const [touched, setTouched] = useState<unknown>(null);
  useEffect(() => {
    if (!chart || !settings.readout) return;
    let frame = 0;
    let latest: unknown = null;
    const move = (e: MouseEventParams<Time>) => {
      latest = e.point && e.time !== undefined ? e.time : null;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; setTouched(latest); });
    };
    chart.subscribeCrosshairMove(move);
    return () => { cancelAnimationFrame(frame); try { chart.unsubscribeCrosshairMove(move); } catch { /* chart already removed */ } };
  }, [chart, settings.readout]);
  void version;
  if (!settings.readout || !bars.length) return null;
  let index = bars.length - 1;
  if (touched !== null) for (let i = bars.length - 1; i >= 0; i--) if (bars[i].time === touched) { index = i; break; }
  const bar = bars[index];
  if (onlyTouched && (touched === null || bar.time !== touched)) return null;
  const before = bars[index - 1]?.close ?? bar.open;
  const change = before ? ((bar.close - before) / before) * 100 : 0;
  const { up, down } = chartColors(settings);
  const color = bar.close >= bar.open ? up : down;
  return (
    <div className={cn('pointer-events-none absolute left-2 top-1.5 z-[2] flex max-w-[calc(100%-5.5rem)] flex-wrap gap-x-2 text-[11px] leading-4 tabular-nums text-muted-foreground', className)}>
      {([['O', bar.open], ['H', bar.high], ['L', bar.low], ['C', bar.close]] as const).map(([name, price]) => (
        <span key={name}>{name} <span style={{ color }}>{readoutPrice(price)}</span></span>
      ))}
      <span style={{ color: change >= 0 ? up : down }}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>
      {!!bar.volume && settings.volume && <span>Vol {compactVolume(bar.volume)}</span>}
    </div>
  );
}
