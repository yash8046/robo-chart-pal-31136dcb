import { useEffect, useState } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';

interface OHLCLegendPillProps {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | any;
  symbol: string;
  currencySymbol?: string;
  /** When true, render compact (only price + change). Defaults to OHLC layout. */
  compact?: boolean;
}

interface OHLC {
  open: number;
  high: number;
  low: number;
  close: number;
  time?: number | string;
}

/**
 * Floating legend pill in the top-left of the chart.
 * Shows symbol + last OHLC by default; updates to crosshair OHLC on hover.
 */
export default function OHLCLegendPill({ chart, series, symbol, currencySymbol = '₹', compact = false }: OHLCLegendPillProps) {
  const [ohlc, setOhlc] = useState<OHLC | null>(null);
  const [isHover, setIsHover] = useState(false);

  // Seed with the latest bar whenever the series data changes
  useEffect(() => {
    if (!series) return;
    const updateLast = () => {
      try {
        const data = series.data?.();
        if (data && data.length > 0) {
          const last = data[data.length - 1];
          if (last && 'open' in last) {
            setOhlc({ open: last.open, high: last.high, low: last.low, close: last.close, time: last.time });
            setIsHover(false);
          }
        }
      } catch {}
    };
    updateLast();
    // Poll lightly to catch live updates without subscribing to internal events
    const interval = window.setInterval(updateLast, 1500);
    return () => window.clearInterval(interval);
  }, [series]);

  // Subscribe to crosshair movement
  useEffect(() => {
    if (!chart || !series) return;
    const handler = (param: any) => {
      if (!param || !param.time) {
        setIsHover(false);
        return;
      }
      const point = param.seriesData?.get(series);
      if (point && 'open' in point) {
        setOhlc({ open: point.open, high: point.high, low: point.low, close: point.close, time: param.time });
        setIsHover(true);
      }
    };
    chart.subscribeCrosshairMove(handler);
    return () => {
      try { chart.unsubscribeCrosshairMove(handler); } catch {}
    };
  }, [chart, series]);

  if (!ohlc) return null;

  const change = ohlc.close - ohlc.open;
  const changePct = ohlc.open !== 0 ? (change / ohlc.open) * 100 : 0;
  const isUp = change >= 0;
  const fmt = (n: number) => `${currencySymbol}${n.toFixed(2)}`;

  return (
    <div
      className="absolute top-2 left-2 z-20 pointer-events-none select-none animate-fade-in"
      style={{
        background: 'rgba(11, 15, 26, 0.78)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        border: '1px solid rgba(255, 255, 255, 0.06)',
        borderRadius: 10,
        padding: '6px 10px',
        fontFamily: '"Inter", -apple-system, system-ui, sans-serif',
        boxShadow: '0 4px 18px rgba(0, 0, 0, 0.35)',
        maxWidth: 'calc(100vw - 60px)',
      }}
    >
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-semibold text-foreground/90 tracking-wide truncate max-w-[110px]">{symbol}</span>
        {isHover && (
          <span className="text-[8px] font-mono uppercase tracking-wider text-primary/70">hover</span>
        )}
      </div>
      {compact ? (
        <div className="flex items-center gap-2 mt-0.5">
          <span className="font-mono text-[11px] font-bold text-foreground">{fmt(ohlc.close)}</span>
          <span className={`font-mono text-[10px] font-semibold ${isUp ? 'text-profit' : 'text-loss'}`}>
            {isUp ? '+' : ''}{change.toFixed(2)} ({isUp ? '+' : ''}{changePct.toFixed(2)}%)
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 mt-0.5 font-mono text-[10px]">
          <span className="text-muted-foreground">O <span className="text-foreground/90">{fmt(ohlc.open)}</span></span>
          <span className="text-muted-foreground">H <span className="text-profit">{fmt(ohlc.high)}</span></span>
          <span className="text-muted-foreground">L <span className="text-loss">{fmt(ohlc.low)}</span></span>
          <span className="text-muted-foreground">C <span className={isUp ? 'text-profit' : 'text-loss'}>{fmt(ohlc.close)}</span></span>
          <span className={`font-semibold ${isUp ? 'text-profit' : 'text-loss'}`}>
            {isUp ? '+' : ''}{changePct.toFixed(2)}%
          </span>
        </div>
      )}
    </div>
  );
}
