// Unified candle + volume chart for the F&O terminal.
//
// Works in two modes:
//   mode='live'    → pulls the upstream intraday candles for the symbol and updates on tick.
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
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import ChartOverlay from '@/components/ChartOverlay';
import type { DrawingLine, DrawingMode } from '@/components/ChartDrawingTools';
import type { IndicatorConfig } from '@/hooks/useChartIndicators';
import { syncIndicators } from '@/lib/chartIndicatorRenderer';
import { getActiveCurrency, getCachedUsdToInrRate, subscribeToCurrency, subscribeToRate } from '@/lib/exchangeRate';
import ReplayChart, {
  type ChartFill,
  type ChartPosition,
} from '@/components/replay/ReplayChart';
import type {
  ReplayBar,
  ReplayContract,
  ReplayDataset,
} from '../../../../supabase/functions/_shared/replay/types';
import { getChartHistory, type NseExchange, type ChartInterval } from '@/lib/stocks/stocksApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';

type Mode = 'live' | 'replay';

interface CommonProps {
  mode: Mode;
  /** Symbol for LIVE mode's the upstream fetch (NIFTY / BANKNIFTY / GOLD …). */
  symbol: string;
  /** Exchange for LIVE mode. Default NSE; MCX commodities use MCX. */
  exchange?: NseExchange | 'MCX';
  /** Interval in minutes. */
  intervalMinutes: ChartInterval;
  /** Optional inline chart title (ZS-parity top-left overlay: "SENSEX Spot⇅ · 5m / 82831.39 -344.05 (-0.41%)").
   *  When provided, renders over the chart's top-left corner. */
  overlayTitle?: string;
  overlaySubtitle?: string;
  /** Live LTP that comes in from fno-stream — pushed to the last candle so the bar grows in real time. */
  liveLtp?: number | null;
  /** Yahoo fallback symbol when the primary feed has no candles (used for MCX
   *  commodities since the upstream commodity_fo chart endpoint is unauthenticated-
   *  empty — Yahoo's GC=F / SI=F / CL=F / NG=F / HG=F cover the same series). */
  yahooFallback?: string | null;
  /** Current MCX LTP in INR used to scale the USD-denominated Yahoo fallback so
   *  the candle axis sits at the right magnitude. */
  scaleToIndianSpot?: number | null;
  /** Optional {symbol, kind, expiry, strike?, side?} — the server uses this
   *  to look up the upstream canonical contract id if our constructed `symbol`
   *  returns zero candles (SENSEX weekly D-format, MCX variants, etc.). */
  resolveHint?: import('@/lib/stocks/stocksApi').FnoResolveHint;
  /** Divisor applied to raw candle volume so the histogram reads in lots
   *  (contract units) rather than shares — matches ZeroStake/the upstream. */
  volumeDivisor?: number;
  /** Active indicator configs from useChartIndicators. Reused across the app's
   *  charts so the F&O terminal gets the full 581-indicator library for free. */
  indicators?: IndicatorConfig[];
  /** Drawing tool + list from useChartDrawings. When present, mounts the
   *  ChartOverlay pointer canvas over the candle pane. */
  drawingMode?: DrawingMode;
  drawingModeRef?: React.MutableRefObject<DrawingMode>;
  drawings?: DrawingLine[];
  onAddDrawing?: (d: DrawingLine) => void;
  onFinishDrawing?: () => void;
  onRemoveDrawing?: (id: string) => void;
  onUpdateDrawing?: (id: string, updates: Partial<DrawingLine>) => void;
  onCommitDragUndo?: (snapshot: DrawingLine[]) => void;
  magnetMode?: boolean;
  /** Open limit / AMO orders to render as horizontal price lines on the
   *  chart — ZeroStake-style. Each line is draggable (vertical drag on the
   *  marker modifies the limit price) and has an inline × button to cancel. */
  limitOrderLines?: LimitOrderLine[];
  onModifyLimit?: (orderId: string, newPrice: number) => void;
  onCancelLimit?: (orderId: string) => void;
}

/** One limit/AMO price line to render on the chart. */
export interface LimitOrderLine {
  id: string;
  side: 'buy' | 'sell';
  price: number;
  lots: number;
  isAmo?: boolean;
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

export type FnoChartSource = 'upstream-auth' | 'upstream-anon' | 'yahoo' | null;

// Per-(symbol, exchange, interval) in-memory bar cache so switching back
// to a previously-loaded timeframe shows the old bars instantly while the
// fresh fetch (~0.5–2 s for upstream) runs in the background. 30 s TTL
// matches the live-chart refresh interval below.
interface ChartCacheEntry {
  bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number | null }>;
  source: FnoChartSource;
  at: number;
}
const chartCache = new Map<string, ChartCacheEntry>();

interface LiveProps extends CommonProps {
  mode: 'live';
  /** Fires when the chart loads or refreshes with the latest closed bar so the
   *  terminal's overlay can display real OHLC + volume values. Receives null
   *  when we switch symbols so the overlay clears stale values immediately. */
  onLatestBar?: (bar: LatestBarSummary | null) => void;
  /** Fires with the backend path currently serving candles so the overlay can
   *  be honest about the data source (signed-in the upstream vs Yahoo fallback). */
  onSourceChange?: (source: FnoChartSource) => void;
}

export type FnoTerminalChartProps = ReplayProps | LiveProps;

const cssColor = (token: string) => `hsl(${getComputedStyle(document.documentElement).getPropertyValue(token).trim()})`;

// Currency-aware price formatter factory used by the chart's localization
// block. Captures the active currency AT CALL TIME so a re-apply from the
// subscribeToCurrency / subscribeToRate listeners picks up the new value.
const makePriceFormatter = () => (p: number) => {
  const ccy = getActiveCurrency();
  if (ccy === 'USD') {
    const rate = getCachedUsdToInrRate();
    if (rate > 0) return `$${(p / rate).toFixed(2)}`;
  }
  return `₹${p.toFixed(2)}`;
};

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
      onSourceChange={props.onSourceChange}
      resolveHint={props.resolveHint}
      volumeDivisor={props.volumeDivisor}
      indicators={props.indicators}
      drawingMode={props.drawingMode}
      drawingModeRef={props.drawingModeRef}
      drawings={props.drawings}
      onAddDrawing={props.onAddDrawing}
      onFinishDrawing={props.onFinishDrawing}
      onRemoveDrawing={props.onRemoveDrawing}
      onUpdateDrawing={props.onUpdateDrawing}
      onCommitDragUndo={props.onCommitDragUndo}
      magnetMode={props.magnetMode}
      limitOrderLines={props.limitOrderLines}
      onModifyLimit={props.onModifyLimit}
      onCancelLimit={props.onCancelLimit}
      overlayTitle={props.overlayTitle}
      overlaySubtitle={props.overlaySubtitle}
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
  onSourceChange,
  resolveHint,
  volumeDivisor,
  indicators,
  drawingMode,
  drawingModeRef,
  drawings,
  onAddDrawing,
  onFinishDrawing,
  onRemoveDrawing,
  onUpdateDrawing,
  onCommitDragUndo,
  magnetMode,
  limitOrderLines,
  onModifyLimit,
  onCancelLimit,
  overlayTitle,
  overlaySubtitle,
}: {
  symbol: string;
  exchange: NseExchange | 'MCX';
  intervalMinutes: ChartInterval;
  liveLtp: number | null;
  yahooFallback: string | null;
  scaleToIndianSpot: number | null;
  overlayTitle?: string;
  overlaySubtitle?: string;
  onLatestBar?: (bar: LatestBarSummary | null) => void;
  onSourceChange?: (source: FnoChartSource) => void;
  resolveHint?: import('@/lib/stocks/stocksApi').FnoResolveHint;
  /** Divisor applied to raw candle volume (the upstream returns units = shares/qty,
   *  ZeroStake/the upstream UI shows lots). Usually the F&O lot size. */
  volumeDivisor?: number;
  indicators?: IndicatorConfig[];
  drawingMode?: DrawingMode;
  drawingModeRef?: React.MutableRefObject<DrawingMode>;
  drawings?: DrawingLine[];
  onAddDrawing?: (d: DrawingLine) => void;
  onFinishDrawing?: () => void;
  onRemoveDrawing?: (id: string) => void;
  onUpdateDrawing?: (id: string, updates: Partial<DrawingLine>) => void;
  onCommitDragUndo?: (snapshot: DrawingLine[]) => void;
  magnetMode?: boolean;
  limitOrderLines?: LimitOrderLine[];
  onModifyLimit?: (orderId: string, newPrice: number) => void;
  onCancelLimit?: (orderId: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeries = useRef<ISeriesApi<'Histogram'> | null>(null);
  // Chart library-driven indicator series, keyed by indicator id.
  // Shared with every other chart via `syncIndicators`, so the F&O terminal
  // benefits from the same renderer the stock/crypto charts use.
  const indicatorSeriesMap = useRef<Map<string, ISeriesApi<any>[]>>(new Map());
  const [candles, setCandles] = useState<Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number | null }>>([]);

  // Initial fetch + 30-second refresh for intraday. For MCX commodities we
  // pass the contract id (e.g. MCX_GOLD04DEC26FUT) — the upstream commodity_fo
  // chart endpoint keys on contract id, not on the cash symbol. For NSE/BSE
  // we keep the symbol path (CASH segment) the chart service expects.
  const previousDepsRef = useRef<{ symbol: string; exchange: string }>({ symbol, exchange });
  useEffect(() => {
    let cancelled = false;
    // Only clear the chart when the underlying CONTRACT changes (new symbol or
    // exchange) — those series are logically incompatible. On a timeframe
    // change alone (e.g. 1m → 5m), keep the existing bars visible so the chart
    // doesn't flash blank for the ~0.5–2 s the upstream fetch takes. Matches
    // the ZeroStake behaviour of refreshing the series in place.
    const prev = previousDepsRef.current;
    const contractChanged = prev.symbol !== symbol || prev.exchange !== exchange;
    previousDepsRef.current = { symbol, exchange };
    if (contractChanged) {
      setCandles([]);
      onLatestBar?.(null);
      onSourceChange?.(null);
    }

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
        onSourceChange?.('yahoo');
        return true;
      } catch { return false; }
    };

    // In-memory per-(symbol, exchange, interval) cache. Switching back to a
    // previously-loaded timeframe is instant; the fresh fetch still runs
    // in the background to refresh bars.
    const cacheKey = `${symbol}|${exchange}|${intervalMinutes}`;
    const cached = chartCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 30_000) {
      setCandles(cached.bars);
      onSourceChange?.(cached.source);
    }
    const load = async () => {
      const end = Date.now();
      const start = end - (intervalMinutes <= 5 ? 7 : intervalMinutes <= 60 ? 30 : 365) * 86400_000;
      try {
        const res = await getChartHistory(symbol, {
          intervalInMinutes: intervalMinutes,
          startTimeInMillis: start,
          endTimeInMillis: end,
          exchange,
          resolveHint,
        });
        if (cancelled) return;
        if (res?.candles?.length) {
          const bars = res.candles.map(c => ({ time: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5] ?? null }));
          const source = res.source === 'upstream-auth' ? 'upstream-auth' : 'upstream-anon';
          setCandles(bars);
          onSourceChange?.(source as FnoChartSource);
          chartCache.set(cacheKey, { bars, source: source as FnoChartSource, at: Date.now() });
          return;
        }
        // the upstream returned empty — most common on MCX where the public chart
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
  }, [symbol, exchange, intervalMinutes, yahooFallback, scaleToIndianSpot, resolveHint?.symbol, resolveHint?.kind, resolveHint?.expiry, resolveHint?.strike, resolveHint?.side]);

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
        timeScale: {
          timeVisible: true,
          secondsVisible: false,
          borderColor: color('--border'),
          barSpacing: 7,
          minBarSpacing: 2,
          rightOffset: 6,
          // the upstream timestamps are UNIX seconds. Lightweight-charts labels in
          // UTC by default, so a 09:15 IST NSE open rendered as "03:45".
          // Shift the label into IST so axes match the upstream tick-for-tick.
          tickMarkFormatter: (time: number) => {
            const d = new Date(time * 1000);
            const hh = (d.getUTCHours() + 5 + Math.floor((d.getUTCMinutes() + 30) / 60)) % 24;
            const mm = (d.getUTCMinutes() + 30) % 60;
            return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
          },
        },
        localization: {
          // Currency-aware price axis: respects the user's active currency so
          // a USD-region account reads $ prices even on NIFTY futures. Live
          // USD/INR rate is cached in exchangeRate; a subscription below
          // re-applies the formatter when the user flips currency or the
          // rate refreshes.
          priceFormatter: makePriceFormatter(),
          timeFormatter: (time: number) => {
            const d = new Date(time * 1000);
            // IST = UTC+5:30 — add directly rather than depending on client TZ.
            const istMs = d.getTime() + 5.5 * 3600 * 1000;
            const ist = new Date(istMs);
            return ist.toISOString().replace('T', ' ').slice(0, 16) + ' IST';
          },
        },
        crosshair: { mode: 0 },
      });
      // Solid candles (reverted from hollow-up / solid-down). Matches the
      // user's preferred ZeroStake visual — both sides filled, no body outline.
      candleSeries.current = chart.addSeries(CandlestickSeries, {
        upColor: color('--gain'),
        downColor: color('--loss'),
        wickUpColor: color('--gain'),
        wickDownColor: color('--loss'),
        borderVisible: false,
      });
      volumeSeries.current = chart.addSeries(HistogramSeries, {
        // ZeroStake volume axis: compact numeric (20.41 K / 1.23 L), no ₹
        // prefix. The chart-wide ₹ formatter applies to the price scale, but
        // volume is a count so it needs its own formatter — otherwise the
        // last-value pill reads "₹20.41".
        priceFormat: {
          type: 'custom',
          minMove: 1,
          formatter: (v: number) => {
            const n = Number(v);
            if (!Number.isFinite(n)) return '—';
            const abs = Math.abs(n);
            if (abs >= 1e7) return `${(n / 1e7).toFixed(2)}Cr`;
            if (abs >= 1e5) return `${(n / 1e5).toFixed(2)}L`;
            if (abs >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
            return String(Math.round(n));
          },
        },
        priceScaleId: '',
        color: color('--muted-foreground'),
        // The volume series lives on an INVISIBLE overlay scale, so a
        // `lastValueVisible: true` would print the volume's value (e.g.
        // 20,410) on the RIGHT PRICE axis — misread as a ₹ price level
        // (the "stray ₹20,410.00 label" bug in the live chart screenshot).
        // The volume's magnitude is instead shown in the top-left overlay
        // ("Vol 20.41K") where it unambiguously reads as a volume count.
        lastValueVisible: false,
        priceLineVisible: false,
      });
      // ZeroStake-style overlay: volume bars occupy the bottom ~25% of the
       // SAME price pane and sit behind the candles (visually cleaner than a
       // 14%-tall ribbon tucked below). The histogram color is translucent
       // so the price action still reads through.
      volumeSeries.current.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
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
    // the upstream F&O chart response reports CUMULATIVE day volume in each bar
    // (bar_n.volume = total session traded quantity at that bar's close time).
    // ZeroStake plots and labels PER-BAR volume = bar_n.volume − bar_{n-1}.volume,
    // so compute the diff. Reset the baseline whenever cum dips (new session).
    // volumeDivisor stays available for the rare instrument that reports lots
    // directly; default = 1 (show raw quantity, matches ZS display).
    const vd = volumeDivisor && volumeDivisor > 0 ? volumeDivisor : 1;
    const perBar: number[] = [];
    for (let i = 0; i < candles.length; i++) {
      const cur = candles[i].volume ?? 0;
      const prev = i > 0 ? (candles[i - 1].volume ?? 0) : 0;
      // When cum resets (next session) or the first bar — fall back to cur.
      perBar.push(prev > 0 && cur >= prev ? cur - prev : cur);
    }
    volumeSeries.current?.setData(
      candles
        .map((c, i) => ({ c, v: perBar[i] }))
        .filter(x => x.v > 0)
        .map(({ c, v }) => ({
          time: c.time as Time,
          value: v / vd,
          color: c.close >= c.open ? `${up}66` : `${down}66`,
        })),
    );
    api.timeScale().scrollToRealTime();

    // Report the latest bar up to the parent overlay so OHLC + volume values
    // reflect what's actually on the chart (not a separate stream).
    const tail = candles[candles.length - 1];
    if (onLatestBar && tail) {
      const tailPerBar = perBar[perBar.length - 1] ?? tail.volume ?? 0;
      onLatestBar({
        time: tail.time,
        open: tail.open,
        high: tail.high,
        low: tail.low,
        close: tail.close,
        volume: tailPerBar > 0 ? Math.round(tailPerBar / vd) : null,
      });
    }
  }, [api, candles, onLatestBar]);

  // Reconcile indicator series via the shared renderer so the F&O terminal
  // picks up the whole 581-strong library (price overlays + oscillator panes)
  // used by TradingChart/CryptoChart. Runs on every candle update so the
  // lines grow with each new tick.
  useEffect(() => {
    if (!api || !candleSeries.current) return;
    const ohlcv = candles.map(c => ({
      time: c.time,
      open: c.open, high: c.high, low: c.low, close: c.close,
      volume: c.volume ?? 0,
    }));
    try { syncIndicators(api, indicators ?? [], ohlcv as any, indicatorSeriesMap.current); } catch {}
  }, [api, candles, indicators]);

  // Re-apply the price formatter when the user flips currency or the live
  // USD/INR rate refreshes, so the right-axis labels stay in sync without
  // tearing down the chart.
  useEffect(() => {
    if (!api) return;
    const refresh = () => { try { api.applyOptions({ localization: { priceFormatter: makePriceFormatter() } }); } catch {} };
    const u1 = subscribeToCurrency(() => refresh());
    const u2 = subscribeToRate(() => refresh());
    return () => { try { u1(); } catch {} try { u2(); } catch {} };
  }, [api]);

  // Tear down indicator series when the chart container itself goes away so
  // we don't leak references across symbol/mode swaps.
  useEffect(() => () => {
    for (const arr of indicatorSeriesMap.current.values()) {
      for (const s of arr) { try { api?.removeSeries(s); } catch {} }
    }
    indicatorSeriesMap.current.clear();
  }, [api]);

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

  // ── Chart-mounted limit-order lines ────────────────────────────────────
  // Renders each open limit / AMO for this contract as a horizontal price
  // line (matched colour to side) with a draggable handle at the right
  // edge. Dragging commits a new price on pointer-up; a small × beside the
  // handle cancels the order. Mirrors ZeroStake's in-chart order editing
  // instead of making the user walk over to an Open Orders table.
  const priceLinesRef = useRef<Map<string, IPriceLine>>(new Map());
  useEffect(() => {
    const series = candleSeries.current;
    if (!series) return;
    const want = new Map(
      (limitOrderLines ?? []).map(o => [o.id, o] as const),
    );
    // Add / update
    for (const [id, line] of want) {
      const label = `${line.side === 'buy' ? 'BUY' : 'SELL'} ${line.lots} · ${line.price.toFixed(2)}${line.isAmo ? ' · AMO' : ''}`;
      const color = line.side === 'buy'
        ? cssColor('--gain')
        : cssColor('--loss');
      const existing = priceLinesRef.current.get(id);
      if (existing) {
        try { existing.applyOptions({ price: line.price, color, title: label }); } catch {}
      } else {
        try {
          const handle = series.createPriceLine({
            price: line.price,
            color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: label,
          });
          priceLinesRef.current.set(id, handle);
        } catch {}
      }
    }
    // Remove
    for (const [id, handle] of Array.from(priceLinesRef.current.entries())) {
      if (!want.has(id)) {
        try { series.removePriceLine(handle); } catch {}
        priceLinesRef.current.delete(id);
      }
    }
  }, [limitOrderLines]);

  // Clear lines on teardown so a chart re-create doesn't leak handles.
  useEffect(() => () => {
    const series = candleSeries.current;
    for (const handle of priceLinesRef.current.values()) {
      try { series?.removePriceLine(handle); } catch {}
    }
    priceLinesRef.current.clear();
  }, [api]);

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="h-full w-full" data-terminal-chart />
      {/* ZS-style inline chart title at top-left. Sits over the chart like
       *  "SENSEX Spot⇅ · 5m / 82831.39 -344.05 (-0.41%)" — pointer-events-none
       *  so clicks pass through to the chart canvas for crosshair/zoom. */}
      {overlayTitle && (
        <div className="pointer-events-none absolute left-2 top-1.5 z-10 select-none text-left">
          <div className="text-[13px] font-semibold leading-tight text-foreground">{overlayTitle}</div>
          {overlaySubtitle && (
            <div className="mt-0.5 font-mono text-[11px] font-medium leading-tight text-muted-foreground">{overlaySubtitle}</div>
          )}
        </div>
      )}
      {/* Drawing overlay — only when the parent passes the drawings bag.
       *  ChartOverlay owns its own pointer canvas and sits over the chart;
       *  when no mode is active it becomes purely visual + selection. */}
      {drawings && candleSeries.current && api && (
        <ChartOverlay
          chart={api}
          series={candleSeries.current}
          drawingMode={drawingMode ?? 'none'}
          drawingModeRef={drawingModeRef ?? { current: drawingMode ?? 'none' }}
          drawings={drawings}
          onAddDrawing={onAddDrawing ?? (() => {})}
          onFinishDrawing={onFinishDrawing ?? (() => {})}
          onRemoveDrawing={onRemoveDrawing}
          onUpdateDrawing={onUpdateDrawing}
          onCommitDragUndo={onCommitDragUndo}
          magnetMode={magnetMode ?? false}
          candleData={candles.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close }))}
        />
      )}
      {/* Draggable price-line handles for the open limit / AMO orders. Each
       *  one tracks the price line via series.priceToCoordinate; drag to a
       *  new vertical coordinate and the commit lands on pointer-up. Tap × to
       *  cancel. When the chart is torn down (symbol swap), the overlay goes
       *  with it because it lives inside the same container. */}
      {api && candleSeries.current && limitOrderLines && limitOrderLines.length > 0 && (
        <LimitOrderHandles
          chart={api}
          series={candleSeries.current}
          lines={limitOrderLines}
          onModifyLimit={onModifyLimit}
          onCancelLimit={onCancelLimit}
        />
      )}
    </div>
  );
}

// ───────────────────── Limit-order chart handles ──────────────────────────
// Draws small pill-shaped buttons on the right edge of the chart at each
// order's current price. Dragging the pill moves the order's price line
// live; pointer-up commits via onModifyLimit. A tiny × next to each pill
// cancels. Positions re-compute on every bar push and on chart resize.
function LimitOrderHandles({
  chart, series, lines, onModifyLimit, onCancelLimit,
}: {
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
  lines: LimitOrderLine[];
  onModifyLimit?: (id: string, price: number) => void;
  onCancelLimit?: (id: string) => void;
}) {
  const [tick, setTick] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragPrice, setDragPrice] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Re-render on any chart change (scroll / zoom / resize / new bar) so the
  // pill positions stay glued to their price lines.
  useEffect(() => {
    const t = chart.timeScale();
    const refresh = () => setTick(x => x + 1);
    const unsubs: Array<() => void> = [];
    try { t.subscribeVisibleTimeRangeChange(refresh); unsubs.push(() => t.unsubscribeVisibleTimeRangeChange(refresh)); } catch {}
    try { chart.subscribeCrosshairMove(refresh); unsubs.push(() => chart.unsubscribeCrosshairMove(refresh)); } catch {}
    const interval = window.setInterval(refresh, 500);
    unsubs.push(() => window.clearInterval(interval));
    return () => unsubs.forEach(u => { try { u(); } catch {} });
  }, [chart]);

  const onPointerDown = (e: React.PointerEvent, line: LimitOrderLine) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDragId(line.id);
    setDragPrice(line.price);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragId) return;
    const rect = containerRef.current?.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const y = e.clientY - rect.top;
    const price = series.coordinateToPrice(y);
    if (typeof price === 'number' && Number.isFinite(price)) setDragPrice(price);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!dragId) return;
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    const id = dragId;
    const price = dragPrice;
    setDragId(null);
    setDragPrice(null);
    if (typeof price === 'number' && price > 0 && onModifyLimit) {
      // Round to 2 decimals — tick-step rounding happens server-side.
      onModifyLimit(id, Math.round(price * 20) / 20);
    }
  };

  void tick;
  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 z-20"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {lines.map(line => {
        const livePrice = dragId === line.id && dragPrice != null ? dragPrice : line.price;
        const y = series.priceToCoordinate(livePrice);
        if (y == null) return null;
        const isBuy = line.side === 'buy';
        return (
          <div
            key={line.id}
            className="pointer-events-auto absolute right-14 flex items-center gap-1"
            style={{ top: `${y - 11}px` }}
          >
            <button
              type="button"
              onPointerDown={e => onPointerDown(e, line)}
              aria-label={`Drag ${isBuy ? 'buy' : 'sell'} limit ${line.price}`}
              className={
                'flex min-h-5 cursor-ns-resize items-center gap-1 rounded-full px-2 text-[9px] font-bold text-white shadow-md ' +
                (isBuy ? 'bg-gain' : 'bg-loss')
              }
              style={{ touchAction: 'none' }}
            >
              {isBuy ? 'B' : 'S'} {line.lots} · {livePrice.toFixed(2)}
              {line.isAmo && <span className="opacity-80">· AMO</span>}
            </button>
            {onCancelLimit && (
              <button
                type="button"
                onClick={() => onCancelLimit(line.id)}
                aria-label={`Cancel ${isBuy ? 'buy' : 'sell'} limit ${line.price}`}
                className="flex h-5 w-5 items-center justify-center rounded-full bg-background/80 text-[11px] font-bold text-muted-foreground shadow"
              >
                ×
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
