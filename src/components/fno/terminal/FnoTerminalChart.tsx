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
  TickMarkType,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import ChartOverlay from '@/components/ChartOverlay';
import type { DrawingLine, DrawingMode } from '@/components/ChartDrawingTools';
import type { IndicatorConfig } from '@/hooks/useChartIndicators';
import { syncIndicators } from '@/lib/chartIndicatorRenderer';
import { getActiveCurrency, getCachedUsdToInrRate, subscribeToCurrency, subscribeToRate } from '@/lib/exchangeRate';
import FnoChartAnnotations, { type ChartPositionLine, type LimitOrderLine } from './FnoChartAnnotations';
import { CHART_DOWN, CHART_UP, VOLUME_DOWN, VOLUME_UP, compactVolume, perBarVolume } from '@/lib/fno/terminalFormat';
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
import { isFnoMarketOpen, isMcxMarketOpen } from '../../../../supabase/functions/_shared/options/instruments';

export type { ChartPositionLine, LimitOrderLine };

type Mode = 'live' | 'replay';

interface CommonProps {
  mode: Mode;
  /** Symbol for LIVE mode's the upstream fetch (NIFTY / BANKNIFTY / GOLD …). */
  symbol: string;
  /** Exchange for LIVE mode. Default NSE; MCX commodities use MCX. */
  exchange?: NseExchange | 'MCX';
  /** Interval in minutes. */
  intervalMinutes: ChartInterval;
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
  /** Limit price being prepared in the ticket, shown as a draggable line. */
  draftLimit?: number | null;
  onDraftLimitChange?: (price: number) => void;
  position?: ChartPositionLine | null;
  tickSize?: number;
  marketOpen?: boolean;
  /** Tap on empty chart (not while drawing). */
  onChartTap?: () => void;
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

// Read from the chart's own element so the terminal's scoped dark palette applies.
const cssColor = (el: HTMLElement, token: string) => `hsl(${getComputedStyle(el).getPropertyValue(token).trim()})`;

// Prices read as plain numbers (25540.00). Only a USD account gets a prefix,
// because there the number itself is converted.
const formatPrice = (p: number) => {
  if (getActiveCurrency() === 'USD') {
    const rate = getCachedUsdToInrRate();
    if (rate > 0) return `$${(p / rate).toFixed(2)}`;
  }
  return p.toFixed(2);
};
// Set per series. A chart-wide `localization.priceFormatter` would override the
// volume series too and print a share count as a price.
const priceFormat = () => ({ type: 'custom' as const, minMove: 0.01, formatter: formatPrice });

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
      draftLimit={props.draftLimit}
      onDraftLimitChange={props.onDraftLimitChange}
      position={props.position}
      tickSize={props.tickSize}
      marketOpen={props.marketOpen}
      onChartTap={props.onChartTap}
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
  draftLimit,
  onDraftLimitChange,
  position,
  tickSize = 0.05,
  marketOpen = false,
  onChartTap,
}: {
  symbol: string;
  exchange: NseExchange | 'MCX';
  intervalMinutes: ChartInterval;
  liveLtp: number | null;
  yahooFallback: string | null;
  scaleToIndianSpot: number | null;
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
  draftLimit?: number | null;
  onDraftLimitChange?: (price: number) => void;
  position?: ChartPositionLine | null;
  tickSize?: number;
  marketOpen?: boolean;
  onChartTap?: () => void;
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
  const previousDepsRef = useRef<{ symbol: string; exchange: string; intervalMinutes: ChartInterval }>({ symbol, exchange, intervalMinutes });
  const jumpToLatest = useRef(true);
  const hasBars = useRef(false);
  hasBars.current = candles.length > 0;
  // Read at fetch time: this price moves every tick and must not restart the load.
  const scaleRef = useRef(scaleToIndianSpot);
  scaleRef.current = scaleToIndianSpot;
  const hasScale = !!scaleToIndianSpot;
  useEffect(() => {
    let cancelled = false;
    // Only clear the chart when the underlying CONTRACT changes (new symbol or
    // exchange) — those series are logically incompatible. On a timeframe
    // change alone (e.g. 1m → 5m), keep the existing bars visible so the chart
    // doesn't flash blank for the ~0.5–2 s the upstream fetch takes. Matches
    // the ZeroStake behaviour of refreshing the series in place.
    const prev = previousDepsRef.current;
    const contractChanged = prev.symbol !== symbol || prev.exchange !== exchange;
    if (contractChanged || prev.intervalMinutes !== intervalMinutes) jumpToLatest.current = true;
    previousDepsRef.current = { symbol, exchange, intervalMinutes };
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

    // A dropped first request would otherwise leave the chart empty until the
    // 30 s refresh. Three quick retries, then the normal cadence takes over.
    let retries = 0;
    let retryTimer = 0;
    const retrySoon = () => {
      if (!cancelled && !hasBars.current && retries < 3) {
        retries += 1;
        retryTimer = window.setTimeout(() => { void load(); }, 2500 * retries);
      }
      return false;
    };

    const loadYahooFallback = async () => {
      if (!yahooFallback) return retrySoon();
      try {
        const data = await fetchYahooFinanceData(yahooFallback, yahooTfLabel, false, 'US', false, true);
        if (cancelled) return false;
        const src = data?.candles ?? [];
        if (!src.length) return retrySoon();
        const lastClose = src[src.length - 1].close;
        const scale = scaleRef.current && lastClose > 0 ? scaleRef.current / lastClose : 1;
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
      } catch { return retrySoon(); }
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
    // Nothing changes while the exchange is shut; one more load after the close picks up the last bar.
    let wasOpen = true;
    const t = setInterval(() => {
      if (document.hidden) return;
      const open = (exchange === 'MCX' ? isMcxMarketOpen : isFnoMarketOpen)(Date.now());
      if (open || wasOpen) void load();
      wasOpen = open;
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
      clearTimeout(retryTimer);
    };
  }, [symbol, exchange, intervalMinutes, yahooFallback, hasScale, resolveHint?.symbol, resolveHint?.kind, resolveHint?.expiry, resolveHint?.strike, resolveHint?.side]);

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
      const color = (token: string) => cssColor(el, token);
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
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.12 } },
        timeScale: {
          timeVisible: true,
          secondsVisible: false,
          borderVisible: false,
          barSpacing: 7,
          minBarSpacing: 2,
          rightOffset: 6,
          // the upstream timestamps are UNIX seconds. Lightweight-charts labels in
          // UTC by default, so a 09:15 IST NSE open rendered as "03:45".
          // Shift the label into IST so axes match the upstream tick-for-tick.
          // A new day shows its date, everything else the time.
          tickMarkFormatter: (time: number, type: TickMarkType) => {
            const d = new Date(time * 1000);
            const ist = new Date(time * 1000 + 19_800_000);
            if (type === TickMarkType.Year) return String(ist.getUTCFullYear());
            if (type === TickMarkType.Month) return ist.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
            if (type === TickMarkType.DayOfMonth) return String(ist.getUTCDate());
            const hh = (d.getUTCHours() + 5 + Math.floor((d.getUTCMinutes() + 30) / 60)) % 24;
            const mm = (d.getUTCMinutes() + 30) % 60;
            return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
          },
        },
        localization: {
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
        upColor: CHART_UP,
        downColor: CHART_DOWN,
        wickUpColor: CHART_UP,
        wickDownColor: CHART_DOWN,
        borderVisible: false,
        priceFormat: priceFormat(),
        priceLineStyle: LineStyle.Dotted,
      });
      volumeSeries.current = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'custom', minMove: 1, formatter: compactVolume },
        priceScaleId: '',
        // Tag on the axis at the bar's height, e.g. "22.75 K".
        lastValueVisible: true,
        priceLineVisible: false,
      });
      // ZeroStake-style overlay: volume bars occupy the bottom ~25% of the
       // SAME price pane and sit behind the candles (visually cleaner than a
       // 14%-tall ribbon tucked below). The histogram color is translucent
       // so the price action still reads through.
      volumeSeries.current.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
      volumeSeries.current.setSeriesOrder(0); // behind the candles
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

  const perBar = useMemo(() => perBarVolume(candles), [candles]);

  // Push candles to the chart. Volume bars inherit each candle's direction
  // (green for close ≥ open, red for close < open) so the histogram
  // reinforces the OHLC story instead of a flat gray band.
  useEffect(() => {
    if (!api || !candleSeries.current || !candles.length) return;
    candleSeries.current.setData(
      candles.map(c => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close })),
    );
    const vd = volumeDivisor && volumeDivisor > 0 ? volumeDivisor : 1;
    volumeSeries.current?.setData(
      candles
        .map((c, i) => ({ c, v: perBar[i] }))
        .filter(x => x.v > 0)
        .map(({ c, v }) => ({
          time: c.time as Time,
          value: v / vd,
          color: c.close >= c.open ? VOLUME_UP : VOLUME_DOWN,
        })),
    );
    // Only jump to the newest bar for a new contract or timeframe; the 30 s
    // refresh must not pull the chart away from where the user scrolled.
    if (jumpToLatest.current) {
      api.timeScale().scrollToRealTime();
      jumpToLatest.current = false;
    }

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
  }, [api, candles, perBar, onLatestBar, volumeDivisor]);

  // Reconcile indicator series via the shared renderer so the F&O terminal
  // picks up the whole 581-strong library (price overlays + oscillator panes)
  // used by TradingChart/CryptoChart. Runs on every candle update so the
  // lines grow with each new tick.
  useEffect(() => {
    if (!api || !candleSeries.current) return;
    const ohlcv = candles.map((c, i) => ({
      time: c.time,
      open: c.open, high: c.high, low: c.low, close: c.close,
      volume: perBar[i] ?? 0,
    }));
    try { syncIndicators(api, indicators ?? [], ohlcv as any, indicatorSeriesMap.current); } catch {}
  }, [api, candles, perBar, indicators]);

  // Re-apply the price formatter when the user flips currency or the live
  // USD/INR rate refreshes, so the right-axis labels stay in sync without
  // tearing down the chart.
  useEffect(() => {
    if (!api) return;
    const refresh = () => { try { candleSeries.current?.applyOptions({ priceFormat: priceFormat() }); } catch {} };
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

  // Tap on empty chart: the layout uses it to hide or show the order panel.
  const tapRef = useRef(onChartTap);
  tapRef.current = drawingMode && drawingMode !== 'none' ? undefined : onChartTap;
  useEffect(() => {
    if (!api) return;
    const onClick = () => tapRef.current?.();
    api.subscribeClick(onClick);
    return () => { try { api.unsubscribeClick(onClick); } catch { /* chart already removed */ } };
  }, [api]);

  // Candles as drawn: the last one follows the live price.
  const liveBars = useMemo(() => {
    if (!candles.length || liveLtp == null || liveLtp <= 0) return candles;
    const tail = candles[candles.length - 1];
    return [...candles.slice(0, -1), { ...tail, high: Math.max(tail.high, liveLtp), low: Math.min(tail.low, liveLtp), close: liveLtp }];
  }, [candles, liveLtp]);

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="h-full w-full" data-terminal-chart />
      {!candles.length && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] text-muted-foreground" role="status">Loading chart…</p>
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
      {api && candleSeries.current && (
        <FnoChartAnnotations
          chart={api}
          series={candleSeries.current}
          bars={liveBars}
          intervalMinutes={intervalMinutes}
          marketOpen={marketOpen}
          tickSize={tickSize}
          orders={limitOrderLines}
          onModifyLimit={onModifyLimit}
          onCancelLimit={onCancelLimit}
          draftLimit={draftLimit}
          onDraftLimitChange={onDraftLimitChange}
          position={position}
        />
      )}
    </div>
  );
}
