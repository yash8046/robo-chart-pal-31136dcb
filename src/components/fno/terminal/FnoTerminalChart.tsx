// Unified candle + volume chart for the F&O terminal.
//
// Works in two modes:
//   mode='live'    → pulls Groww intraday candles for the symbol and updates on tick.
//   mode='replay'  → delegates to the existing ReplayChart which already handles
//                    the dataset bar stream, playback cursor, markers and indicators.
//
// The LIVE mode uses the same lightweight-charts library so visual language is
// identical: dark theme, teal accent, green/red candles, volume histogram pinned
// to the bottom ~14 % band.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import ReplayChart, {
  type ChartFill,
  type ChartPosition,
} from '@/components/replay/ReplayChart';
import type {
  ReplayBar,
  ReplayContract,
  ReplayDataset,
} from '../../../../supabase/functions/_shared/replay/types';
import { getGrowwChart, type GrowwExchange, type GrowwInterval } from '@/lib/stocks/growwStocks';

type Mode = 'live' | 'replay';

interface CommonProps {
  mode: Mode;
  /** Symbol for LIVE mode's Groww fetch (NIFTY / BANKNIFTY / GOLD …). */
  symbol: string;
  /** Exchange for LIVE mode. Default NSE; MCX commodities use MCX. */
  exchange?: GrowwExchange | 'MCX';
  /** Interval in minutes. */
  intervalMinutes: GrowwInterval;
  /** Live LTP that comes in from fno-stream — pushed to the last candle so the bar grows in real time. */
  liveLtp?: number | null;
}

interface ReplayProps extends CommonProps {
  mode: 'replay';
  dataset: ReplayDataset;
  contract: ReplayContract;
  timestamp: number;
  userId: string;
  advanced: boolean;
  positions?: ChartPosition[];
  pnl?: number | null;
  netLots?: number;
  fills?: ChartFill[];
  contextBars?: ReplayBar[];
}

interface LiveProps extends CommonProps {
  mode: 'live';
}

export type FnoTerminalChartProps = ReplayProps | LiveProps;

const cssColor = (token: string) => `hsl(${getComputedStyle(document.documentElement).getPropertyValue(token).trim()})`;

export default function FnoTerminalChart(props: FnoTerminalChartProps) {
  if (props.mode === 'replay') {
    return (
      <ReplayChart
        dataset={props.dataset}
        contract={props.contract}
        timestamp={props.timestamp}
        timeframe={props.dataset.intervalSeconds}
        userId={props.userId}
        advanced={props.advanced}
        positions={props.positions}
        pnl={props.pnl ?? null}
        netLots={props.netLots ?? 0}
        fills={props.fills}
        contextBars={props.contextBars}
      />
    );
  }
  return <LiveCandleChart symbol={props.symbol} exchange={props.exchange ?? 'NSE'} intervalMinutes={props.intervalMinutes} liveLtp={props.liveLtp ?? null} />;
}

function LiveCandleChart({
  symbol,
  exchange,
  intervalMinutes,
  liveLtp,
}: {
  symbol: string;
  exchange: GrowwExchange | 'MCX';
  intervalMinutes: GrowwInterval;
  liveLtp: number | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeries = useRef<ISeriesApi<'Histogram'> | null>(null);
  const [candles, setCandles] = useState<Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number | null }>>([]);

  // Initial fetch + 30-second refresh for intraday.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Last ~7 trading days of data, aligned to the interval.
      const end = Date.now();
      const start = end - (intervalMinutes <= 5 ? 7 : intervalMinutes <= 60 ? 30 : 365) * 86400_000;
      try {
        // For MCX we cannot use the same /exchange path — fall through gracefully.
        const res = await getGrowwChart(symbol, {
          intervalInMinutes: intervalMinutes,
          startTimeInMillis: start,
          endTimeInMillis: end,
          exchange: exchange === 'MCX' ? 'NSE' : exchange,
        });
        if (cancelled || !res?.candles?.length) return;
        setCandles(
          res.candles.map(c => ({ time: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5] ?? null })),
        );
      } catch {
        /* keep previous candles */
      }
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [symbol, exchange, intervalMinutes]);

  // Initialise chart.
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    let chart: IChartApi | null = null;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        if (!chart) init(r.width, r.height);
        else chart.resize(r.width, r.height);
      });
    });
    const init = (w: number, h: number) => {
      const color = cssColor;
      chart = createChart(el, {
        width: w,
        height: h,
        autoSize: false,
        layout: {
          background: { type: ColorType.Solid, color: color('--chart-bg') },
          textColor: color('--muted-foreground'),
          fontFamily: 'Poppins, sans-serif',
          fontSize: 11,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: color('--border') },
          horzLines: { color: color('--border') },
        },
        rightPriceScale: { borderColor: color('--border'), scaleMargins: { top: 0.08, bottom: 0.18 } },
        timeScale: { timeVisible: true, secondsVisible: false, borderColor: color('--border'), barSpacing: 7, minBarSpacing: 2, rightOffset: 6 },
        localization: { priceFormatter: (p: number) => `₹${p.toFixed(2)}` },
        crosshair: { mode: 0 },
      });
      candleSeries.current = chart.addSeries(CandlestickSeries, {
        upColor: color('--gain'),
        downColor: color('--loss'),
        wickUpColor: color('--gain'),
        wickDownColor: color('--loss'),
        borderVisible: false,
      });
      volumeSeries.current = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
        color: color('--muted-foreground'),
        lastValueVisible: false,
        priceLineVisible: false,
      });
      volumeSeries.current.priceScale().applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
      setApi(chart);
    };
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) init(rect.width, rect.height);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      candleSeries.current = null;
      volumeSeries.current = null;
      const old = chart;
      requestAnimationFrame(() => old?.remove());
    };
  }, []);

  // Push candles to the chart.
  useEffect(() => {
    if (!api || !candleSeries.current || !candles.length) return;
    candleSeries.current.setData(
      candles.map(c => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close })),
    );
    volumeSeries.current?.setData(
      candles.filter(c => c.volume != null && c.volume > 0).map(c => ({ time: c.time as Time, value: c.volume as number })),
    );
    api.timeScale().scrollToRealTime();
  }, [api, candles]);

  // Update the tail candle with the streaming LTP so the user sees the bar grow in real time.
  useEffect(() => {
    if (!candleSeries.current || liveLtp == null || liveLtp <= 0 || !candles.length) return;
    const tail = candles[candles.length - 1];
    const bar = {
      time: tail.time as Time,
      open: tail.open,
      high: Math.max(tail.high, liveLtp),
      low: Math.min(tail.low, liveLtp),
      close: liveLtp,
    };
    try { candleSeries.current.update(bar); } catch { /* chart being torn down */ }
  }, [liveLtp, candles]);

  return <div ref={container} className="h-full w-full" data-terminal-chart />;
}
