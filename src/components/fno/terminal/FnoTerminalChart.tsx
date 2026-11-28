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
import { fetchYahooFinanceData } from '@/lib/yahooFinance';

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
  /** Yahoo fallback symbol when the primary feed has no candles (used for MCX
   *  commodities since Groww's commodity_fo chart endpoint is unauthenticated-
   *  empty — Yahoo's GC=F / SI=F / CL=F / NG=F / HG=F cover the same series). */
  yahooFallback?: string | null;
  /** Current MCX LTP in INR used to scale the USD-denominated Yahoo fallback so
   *  the candle axis sits at the right magnitude. */
  scaleToIndianSpot?: number | null;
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

export interface LatestBarSummary {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

interface LiveProps extends CommonProps {
  mode: 'live';
  /** Fires when the chart loads or refreshes with the latest closed bar so the
   *  terminal's overlay can display real OHLC + volume values. */
  onLatestBar?: (bar: LatestBarSummary) => void;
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
  return (
    <LiveCandleChart
      symbol={props.symbol}
      exchange={props.exchange ?? 'NSE'}
      intervalMinutes={props.intervalMinutes}
      liveLtp={props.liveLtp ?? null}
      yahooFallback={props.yahooFallback ?? null}
      scaleToIndianSpot={props.scaleToIndianSpot ?? null}
      onLatestBar={props.onLatestBar}
    />
  );
}

function LiveCandleChart({
  symbol,
  exchange,
  intervalMinutes,
  liveLtp,
  yahooFallback,
  scaleToIndianSpot,
  onLatestBar,
}: {
  symbol: string;
  exchange: GrowwExchange | 'MCX';
  intervalMinutes: GrowwInterval;
  liveLtp: number | null;
  yahooFallback: string | null;
  scaleToIndianSpot: number | null;
  onLatestBar?: (bar: LatestBarSummary) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeries = useRef<ISeriesApi<'Histogram'> | null>(null);
  const [candles, setCandles] = useState<Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number | null }>>([]);

  // Initial fetch + 30-second refresh for intraday. For MCX commodities we
  // pass the contract id (e.g. MCX_GOLD04DEC26FUT) — Groww's commodity_fo
  // chart endpoint keys on contract id, not on the cash symbol. For NSE/BSE
  // we keep the symbol path (CASH segment) the chart service expects.
  useEffect(() => {
    let cancelled = false;

    // Yahoo quotes commodities in USD (GC=F ≈ $2,600 per oz) but MCX prices
    // are in INR per 10 g — we don't want the chart axis to be off by 20×.
    // Rescale the entire series so its closing price matches the current MCX
    // LTP; this preserves the shape (highs, lows, candles) while the axis
    // reads in realistic INR.
    const yahooTfLabel = (() => {
      const m = Number(intervalMinutes);
      if (m <= 1) return '1m';
      if (m <= 5) return '5m';
      if (m <= 15) return '15m';
      if (m <= 30) return '30m';
      if (m <= 60) return '1H';
      return '1D';
    })();

    const loadYahooFallback = async () => {
      if (!yahooFallback) return false;
      try {
        const data = await fetchYahooFinanceData(yahooFallback, yahooTfLabel, false, 'US', false, true);
        if (cancelled) return false;
        const src = data?.candles ?? [];
        if (!src.length) return false;
        const lastClose = src[src.length - 1].close;
        const scale = scaleToIndianSpot && lastClose > 0 ? scaleToIndianSpot / lastClose : 1;
        setCandles(src.map(c => ({
          time: c.time,
          open: c.open * scale,
          high: c.high * scale,
          low: c.low * scale,
          close: c.close * scale,
          volume: typeof c.volume === 'number' ? c.volume : null,
        })));
        return true;
      } catch { return false; }
    };

    const load = async () => {
      const end = Date.now();
      const start = end - (intervalMinutes <= 5 ? 7 : intervalMinutes <= 60 ? 30 : 365) * 86400_000;
      try {
        const res = await getGrowwChart(symbol, {
          intervalInMinutes: intervalMinutes,
          startTimeInMillis: start,
          endTimeInMillis: end,
          exchange,
        });
        if (cancelled) return;
        if (res?.candles?.length) {
          setCandles(
            res.candles.map(c => ({ time: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5] ?? null })),
          );
          return;
        }
        // Groww returned empty — most common on MCX where the public chart
        // endpoint doesn't serve unauthenticated requests. Fall back to Yahoo.
        await loadYahooFallback();
      } catch {
        await loadYahooFallback();
      }
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [symbol, exchange, intervalMinutes, yahooFallback, scaleToIndianSpot]);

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

  // Push candles to the chart. Volume bars inherit each candle's direction
  // (green for close ≥ open, red for close < open) so the histogram
  // reinforces the OHLC story instead of a flat gray band.
  useEffect(() => {
    if (!api || !candleSeries.current || !candles.length) return;
    const up = cssColor('--gain');
    const down = cssColor('--loss');
    candleSeries.current.setData(
      candles.map(c => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close })),
    );
    volumeSeries.current?.setData(
      candles
        .filter(c => c.volume != null && c.volume > 0)
        .map(c => ({
          time: c.time as Time,
          value: c.volume as number,
          // Lightweight-charts honours a per-point `color` on the histogram
          // series. 40 % opacity keeps the band subtle vs the candles above.
          color: c.close >= c.open ? `${up}66` : `${down}66`,
        })),
    );
    api.timeScale().scrollToRealTime();

    // Report the latest bar up to the parent overlay so OHLC + volume values
    // reflect what's actually on the chart (not a separate stream).
    const tail = candles[candles.length - 1];
    if (onLatestBar && tail) {
      onLatestBar({
        time: tail.time,
        open: tail.open,
        high: tail.high,
        low: tail.low,
        close: tail.close,
        volume: tail.volume ?? null,
      });
    }
  }, [api, candles, onLatestBar]);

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
