import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { enterFullscreenStatusBar, exitFullscreenStatusBar } from '@/lib/statusBarHelper';
import { createChart, ColorType, IChartApi, CandlestickSeries, HistogramSeries, LineSeries, createSeriesMarkers } from 'lightweight-charts';
import { addPriceSeries, applyPriceData, removePriceSeries, disposePriceSeries, isScalarChartType, type ChartType } from '@/lib/chartTypes';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { calculateSMA } from '@/lib/mockData';
import { syncIndicators } from '@/lib/chartIndicatorRenderer';
import ChartDrawingTools, { categories as toolCategories } from '@/components/ChartDrawingTools';
import ChartOverlay from '@/components/ChartOverlay';
import PriceAlertPanel from '@/components/PriceAlertPanel';
import IndicatorManagerModal from '@/components/IndicatorManagerModal';
import { useChartDrawings } from '@/hooks/useChartDrawings';
import { useChartIndicators } from '@/hooks/useChartIndicators';
import { usePriceAlerts } from '@/hooks/usePriceAlerts';
import { usePinnedTools } from '@/hooks/usePinnedTools';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { detectCandlestickPatterns } from '@/lib/candlestickPatterns';
import { useChartPatterns } from '@/hooks/useChartPatterns';
import { PolylinePrimitive } from '@/lib/chartPrimitives/polylinePrimitive';
import BottomToolDock from '@/components/BottomToolDock';
import ChartSmartPanel, { type SmartToggles, type BarReplayState } from '@/components/ChartSmartPanel';
import { syncSmartDrawings, clearSmartDrawings } from '@/lib/smartDrawingsRenderer';
import SmcBottomSheet from '@/components/smc/SmcBottomSheet';
import { loadSmcSettings, saveSmcSettings } from '@/lib/smcStorage';
import { useSmcAnalysis } from '@/hooks/useSmcAnalysis';
import { createSmcStore, syncSmc, clearSmc } from '@/lib/smcRenderer';
import type { SmcSettings } from '@/lib/smcTypes';
import AnchoredVwapSheet from '@/components/AnchoredVwapSheet';
import { useAnchoredVwap } from '@/hooks/useAnchoredVwap';
import { createAvwapStore, syncAnchoredVwap, clearAnchoredVwap } from '@/lib/anchoredVwapRenderer';
import { useVolumeProfile } from '@/hooks/useVolumeProfile';
import { VolumeProfilePrimitive } from '@/lib/chartPrimitives/volumeProfilePrimitive';
import VolumeProfileSheet from '@/components/VolumeProfileSheet';
import { useIndicatorTemplates } from '@/hooks/useIndicatorTemplates';
import { Maximize2, Minimize2, Magnet, X, BarChart3, Smartphone, Pin } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useNavigate } from 'react-router-dom';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { isStockMarketOpen } from '@/lib/tradePriceSafety';
import SlTpChartLines from '@/components/SlTpChartLines';
import { formatIstTick, formatIstFull, todayMarketSessionUtcSec } from '@/lib/chartTime';
import { useChartInteractionFlag } from '@/hooks/useChartInteractionFlag';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { useCredits } from '@/hooks/useCredits';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { toast } from '@/hooks/use-toast';

const PATTERN_ANALYSIS_COST = 2;


const TIMEFRAMES = ['1m', '5m', '15m', '1H', '4H', '1D', '1W', '1M', '3M', '6M', '1Y', '5Y'];

const displayChartSymbol = (symbol: string, marketRegion: string) =>
  displayStockSymbol(symbol) !== symbol ? displayStockSymbol(symbol) : (marketRegion === 'US' ? symbol : `${symbol}.NS`);

export default function TradingChart({
  minimal = false,
  toolbarBottom = false,
  toolbarLeft = false,
  symbolOverride,
  timeframeOverride,
  marketRegionOverride,
  onTimeframeChange,
  chartType = 'candles',
  onChartTypeChange,
  smartTarget = 'main',
  smartPaneLabel,
}: {
  minimal?: boolean;
  toolbarBottom?: boolean;
  toolbarLeft?: boolean;
  symbolOverride?: string;
  timeframeOverride?: string;
  marketRegionOverride?: 'IN' | 'US';
  onTimeframeChange?: (tf: string) => void;
  chartType?: ChartType;
  onChartTypeChange?: (t: ChartType) => void;
  /** Scope for the global "open smart panel" event. Use 'pane2' for compare pane. */
  smartTarget?: 'main' | 'pane2';
  /** Optional label shown in Smart panel header — set only when split-screen is active. */
  smartPaneLabel?: string;
}) {
  const navigate = useNavigate();
  const chartRef = useRef<HTMLDivElement>(null);
  // Narrow subscription: the chart must not re-render on every watchlist price
  // tick written by updatePrice — only on the fields it actually reads.
  const store = useTradingStore(useShallow((s) => ({
    selectedSymbol: s.selectedSymbol,
    selectedTimeframe: s.selectedTimeframe,
    marketRegion: s.marketRegion,
    updatePrice: s.updatePrice,
    setSelectedTimeframe: s.setSelectedTimeframe,
  })));
  const selectedSymbol = symbolOverride ?? store.selectedSymbol;
  const selectedTimeframe = timeframeOverride ?? store.selectedTimeframe;
  const marketRegion = marketRegionOverride ?? store.marketRegion;
  const activeCcy = useActiveCurrency();
  const sourceCcy: 'USD' | 'INR' = marketRegion === 'US' ? 'USD' : 'INR';
  const fxRate = getCachedUsdToInrRate();
  const convertForDisplay = useCallback((p: number) => {
    if (sourceCcy === activeCcy) return p;
    if (sourceCcy === 'USD' && activeCcy === 'INR') return p * fxRate;
    if (sourceCcy === 'INR' && activeCcy === 'USD') return p / fxRate;
    return p;
  }, [sourceCcy, activeCcy, fxRate]);
  const displaySymbol = activeCcy === 'USD' ? '$' : '₹';
  const updatePrice = store.updatePrice;
  const setSelectedTimeframe = onTimeframeChange ?? store.setSelectedTimeframe;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chartApi, setChartApi] = useState<IChartApi | null>(null);
  const [seriesApi, setSeriesApi] = useState<any>(null);
  const activePriceRef = useRef<{ chart: IChartApi; series: any; type: ChartType } | null>(null);
  const [showPatterns, setShowPatterns] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [landscapeFullscreen, setLandscapeFullscreen] = useState(false);

  const toggleFullscreen = () => {
    setFullscreen(prev => {
      const next = !prev;
      if (next) {
        enterFullscreenStatusBar();
        trackFeatureUse('fullscreen_uses').catch(() => {});
      }
      else exitFullscreenStatusBar();
      return next;
    });
  };
  const cleanupRef = useRef<(() => void) | null>(null);
  const markersRef = useRef<any>(null);
  const chartPatternPrimitiveRef = useRef<PolylinePrimitive | null>(null);
  const candleDataRef = useRef<any[]>([]);
  const volumeDataRef = useRef<any[]>([]);
  const rawCandlesRef = useRef<any[]>([]);
  const indicatorSeriesRef = useRef<Map<string, any[]>>(new Map());
  // Parent wrapper of the chart canvas — we toggle data-interacting on it
  // during pan/zoom so floating overlays drop their backdrop-blur/shadows.
  const chartScopeRef = useRef<HTMLDivElement>(null);
  const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const [magnetMode, setMagnetMode] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const updateTheme = () => setIsDarkTheme(document.documentElement.classList.contains('dark'));
    const observer = new MutationObserver(updateTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    updateTheme();
    return () => observer.disconnect();
  }, []);

  const chartTheme = useMemo(() => isDarkTheme
    ? {
        background: 'hsl(0 0% 0%)',
        text: 'hsl(0 0% 70% / 0.78)',
        gridVert: 'hsl(0 0% 100% / 0.10)',
        gridHorz: 'hsl(0 0% 100% / 0.12)',
        border: 'hsl(0 0% 100% / 0.08)',
        labelBg: 'hsl(0 0% 6%)',
      }
    : {
        background: 'hsl(210 35% 97%)',
        text: 'hsl(215 16% 38% / 0.92)',
        gridVert: 'hsl(214 25% 60% / 0.18)',
        gridHorz: 'hsl(214 25% 60% / 0.22)',
        border: 'hsl(214 25% 60% / 0.34)',
        labelBg: 'hsl(210 28% 92%)',
      }, [isDarkTheme]);
  const { togglePin, isPinned } = usePinnedTools();
  const { trackFeatureUse } = useGamificationContext();

  // Wrapped magnet toggle: track only when turning ON
  const toggleMagnet = useCallback(() => {
    setMagnetMode(prev => {
      const next = !prev;
      if (next) trackFeatureUse('magnet_uses').catch(() => {});
      return next;
    });
  }, [trackFeatureUse]);

  // Pattern Analysis is a paid feature: 2 credits per new analysis for a
  // given (symbol, timeframe) context in this session. Toggling off then
  // back on for the same context does NOT recharge. Re-analysing a different
  // symbol or timeframe does.
  const { credits, deductCredits, hasEnoughCredits, fetchCredits } = useCredits();
  const paidPatternKeysRef = useRef<Set<string>>(new Set());
  const patternChargeInFlightRef = useRef(false);
  const [patternConfirmOpen, setPatternConfirmOpen] = useState(false);
  const patternContextKey = `${selectedSymbol}|${selectedTimeframe}`;

  const enablePatternsPaid = useCallback(async () => {
    if (patternChargeInFlightRef.current) return;
    // Already paid for this context in this session — free re-enable.
    if (paidPatternKeysRef.current.has(patternContextKey)) {
      setShowPatterns(true);
      trackFeatureUse('pattern_views').catch(() => {});
      return;
    }
    if (!hasEnoughCredits(PATTERN_ANALYSIS_COST)) {
      toast({
        title: 'Not enough credits',
        description: `Pattern Analysis requires ${PATTERN_ANALYSIS_COST} credits.`,
        variant: 'destructive',
      });
      return;
    }
    patternChargeInFlightRef.current = true;
    const requestId = `pattern:${patternContextKey}:${Date.now()}`;
    const ok = await deductCredits(PATTERN_ANALYSIS_COST, `Pattern Analysis · ${requestId}`);
    patternChargeInFlightRef.current = false;
    if (!ok) {
      toast({ title: 'Could not start Pattern Analysis', description: 'Please try again.', variant: 'destructive' });
      fetchCredits();
      return;
    }
    paidPatternKeysRef.current.add(patternContextKey);
    setShowPatterns(true);
    trackFeatureUse('pattern_views').catch(() => {});
  }, [patternContextKey, hasEnoughCredits, deductCredits, fetchCredits, trackFeatureUse]);

  const togglePatterns = useCallback(() => {
    if (showPatterns) {
      setShowPatterns(false);
      return;
    }
    // Free re-enable for already-paid context; otherwise confirm the charge.
    if (paidPatternKeysRef.current.has(patternContextKey)) {
      enablePatternsPaid();
      return;
    }
    if (!hasEnoughCredits(PATTERN_ANALYSIS_COST)) {
      toast({
        title: 'Not enough credits',
        description: `Pattern Analysis requires ${PATTERN_ANALYSIS_COST} credits.`,
        variant: 'destructive',
      });
      return;
    }
    setPatternConfirmOpen(true);
  }, [showPatterns, patternContextKey, hasEnoughCredits, enablePatternsPaid]);

  // Wrapped timeframe setter: track every change to a different value
  const handleSelectTimeframe = useCallback((tf: string) => {
    if (selectedTimeframe !== tf) trackFeatureUse('timeframe_changes').catch(() => {});
    setSelectedTimeframe(tf);
  }, [selectedTimeframe, setSelectedTimeframe, trackFeatureUse]);

  // Build a flat lookup of all tools for pinned rendering
  const allToolsMap = useCallback(() => {
    const map = new Map<string, { icon: any; label: string }>();
    for (const cat of toolCategories) {
      for (const tool of cat.tools) {
        map.set(tool.mode, { icon: tool.icon, label: tool.label });
      }
    }
    return map;
  }, []);

  const exitLandscape = async () => {
    try {
      const { ScreenOrientation } = await import('@capacitor/screen-orientation');
      await ScreenOrientation.unlock();
    } catch {}
    setLandscapeFullscreen(false);
    setFullscreen(false);
    exitFullscreenStatusBar();
  };

  const toggleLandscapeFullscreen = async () => {
    try {
      const { ScreenOrientation } = await import('@capacitor/screen-orientation');
      if (!landscapeFullscreen) {
        await ScreenOrientation.lock({ orientation: 'landscape' });
        setLandscapeFullscreen(true);
        setFullscreen(true);
        trackFeatureUse('fullscreen_uses').catch(() => {});
        enterFullscreenStatusBar();
      } else {
        await exitLandscape();
      }
    } catch (err) {
      console.warn('[Chart] Screen orientation failed:', err);
      toggleFullscreen();
    }
  };

  const {
    drawingMode, setDrawingMode: rawSetDrawingMode, drawingModeRef,
    drawings, addDrawing, removeDrawing, updateDrawing, commitDragUndo, clearAllDrawings, finishDrawing,
    undo, redo, canUndo, canRedo,
  } = useChartDrawings(selectedSymbol);

  // Wrap drawing mode setter to track precision crosshair achievement
  const setDrawingMode = useCallback((mode: any) => {
    if (mode === 'cross_line') trackFeatureUse('crosshair_uses').catch(() => {});
    rawSetDrawingMode(mode);
  }, [rawSetDrawingMode, trackFeatureUse]);

  const { indicators, favorites, recent, addIndicator, toggleIndicator, removeIndicator, updateIndicatorParams, toggleFavorite, replaceAll } = useChartIndicators();
  const { alerts, activeAlerts, triggeredAlerts, addAlert, removeAlert, clearTriggered, checkAlerts, requestNotificationPermission } = usePriceAlerts();
  const [indicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const currentPriceRef = useRef(0);

  // Smart tools (auto drawings + bar replay) state.
  const [smartPanelOpen, setSmartPanelOpen] = useState(false);
  const [smartToggles, setSmartToggles] = useState<SmartToggles>({ vwap: false, sr: false, trendlines: false, fib: false });
  const [totalBars, setTotalBars] = useState(0);
  // Intra-bar tick counter — bumped on every live price mutation so effects
  // that depend on the live price (AVWAP, VWAP-style overlays) recompute.
  const [liveTickVersion, setLiveTickVersion] = useState(0);
  const [replay, setReplay] = useState<BarReplayState>({ enabled: false, index: 0, total: 0, playing: false, speed: 2 });
  const smartSeriesRef = useRef<Map<string, any>>(new Map());
  const smartActive = smartToggles.vwap || smartToggles.sr || smartToggles.trendlines || smartToggles.fib || replay.enabled;
  useEffect(() => {
    const evt = `chart:open-smart:${smartTarget}`;
    const open = () => setSmartPanelOpen(true);
    window.addEventListener(evt, open);
    return () => window.removeEventListener(evt, open);
  }, [smartTarget]);

  // ─── Smart Money Concepts (SMC) ──────────────────────────────────────────
  const [smcOpen, setSmcOpen] = useState(false);
  const [smcSettings, setSmcSettings] = useState<SmcSettings>(() => loadSmcSettings(selectedSymbol, selectedTimeframe));
  useEffect(() => {
    setSmcSettings(loadSmcSettings(selectedSymbol, selectedTimeframe));
  }, [selectedSymbol, selectedTimeframe]);
  const updateSmcSettings = useCallback((next: SmcSettings) => {
    setSmcSettings(next);
    saveSmcSettings(next, selectedSymbol, selectedTimeframe);
  }, [selectedSymbol, selectedTimeframe]);
  const smcStoreRef = useRef(createSmcStore());
  const smcResult = useSmcAnalysis({
    enabled: smcSettings.enabled,
    candles: rawCandlesRef.current as any,
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    toggles: smcSettings.toggles,
    advanced: smcSettings.advanced,
    candleVersion: totalBars,
  });
  const smcSignalCount = smcResult
    ? smcResult.bos.length + smcResult.choch.length + smcResult.fvg.length + smcResult.sweep.length + smcResult.equal.length + smcResult.ob.length
    : 0;
  // Sync SMC overlays to chart whenever result or series changes
  useEffect(() => {
    if (!chartApi || !seriesApi) return;
    if (!smcSettings.enabled || !smcResult) {
      clearSmc(seriesApi, smcStoreRef.current);
      return;
    }
    try { syncSmc(chartApi, seriesApi, smcResult, smcSettings.advanced, smcStoreRef.current); } catch (err) {
      console.warn('[SMC] render error', err);
    }
  }, [smcResult, smcSettings.enabled, smcSettings.advanced, chartApi, seriesApi]);
  // Cleanup when series swapped (chart type change recreates seriesApi)
  useEffect(() => {
    return () => { try { clearSmc(seriesApi, smcStoreRef.current); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesApi]);

  // ─── Chart Pattern Engine (H&S, triangles, wedges, flags, doubles…) ─────
  // Runs alongside candlestick markers when Patterns toggle is on. Uses a
  // separate polyline primitive so outlines/necklines survive pan/zoom.
  const chartPatterns = useChartPatterns({
    enabled: showPatterns && !isScalarChartType(chartType),
    candles: rawCandlesRef.current as any,
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    candleVersion: totalBars,
    throttleMs: 400,
  });
  useEffect(() => {
    if (!seriesApi) {
      chartPatternPrimitiveRef.current = null;
      return;
    }
    // Lazily attach a single primitive; reuse across updates via setDrawings so
    // we don't churn attach/detach on every re-scan or theme toggle.
    if (!chartPatternPrimitiveRef.current) {
      try {
        const prim = new PolylinePrimitive();
        seriesApi.attachPrimitive(prim);
        chartPatternPrimitiveRef.current = prim;
      } catch (err) {
        console.warn('[ChartPatterns] attach error', err);
        return;
      }
    }
    const prim = chartPatternPrimitiveRef.current;
    if (!prim) return;
    const active = showPatterns && !isScalarChartType(chartType) && chartPatterns.length > 0;
    if (!active) {
      prim.setDrawings([]);
      return;
    }
    const drawings = chartPatterns.map(p => {
      const bull = p.bias === 'bullish';
      const color = bull ? 'hsl(142 71% 45%)' : 'hsl(0 72% 55%)';
      const muted = bull ? 'hsl(142 40% 45% / 0.55)' : 'hsl(0 45% 55% / 0.55)';
      const last = p.anchors[p.anchors.length - 1];
      const labelBits = [p.name, `${p.confidence}%`];
      if (p.breakoutConfirmed) labelBits.push('✓ break');
      return {
        id: p.id,
        segments: p.segments,
        label: labelBits.join(' · '),
        labelAt: last ? { time: last.time, price: last.price } : undefined,
        color,
        mutedColor: muted,
        labelBg: isDarkTheme ? 'rgba(10,10,10,0.82)' : 'rgba(255,255,255,0.92)',
        labelFg: isDarkTheme ? '#fff' : '#111',
      };
    });
    prim.setDrawings(drawings);
  }, [chartPatterns, showPatterns, seriesApi, chartType, isDarkTheme]);
  useEffect(() => () => {
    if (chartPatternPrimitiveRef.current && seriesApi) {
      try { seriesApi.detachPrimitive?.(chartPatternPrimitiveRef.current); } catch {}
      chartPatternPrimitiveRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesApi]);




  // ─── Anchored VWAP ───────────────────────────────────────────────────────
  const [avwapOpen, setAvwapOpen] = useState(false);
  const avwapStoreRef = useRef(createAvwapStore());
  const avwap = useAnchoredVwap({
    symbol: selectedSymbol,
    region: marketRegion as 'IN' | 'US',
    candles: rawCandlesRef.current,
    candleVersion: totalBars + liveTickVersion,
  });
  useEffect(() => {
    if (!chartApi || !seriesApi) return;
    try {
      syncAnchoredVwap(chartApi, seriesApi, rawCandlesRef.current, avwap.anchors, avwap.settings, avwapStoreRef.current);
    } catch (err) { console.warn('[AVWAP] render error', err); }
  }, [chartApi, seriesApi, avwap.anchors, avwap.settings, totalBars, liveTickVersion]);
  useEffect(() => {
    return () => { try { if (chartApi) clearAnchoredVwap(chartApi, avwapStoreRef.current); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesApi]);

  // ─── Volume Profile ─────────────────────────────────────────────────────
  const [vpOpen, setVpOpen] = useState(false);
  const vp = useVolumeProfile({
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    candles: rawCandlesRef.current,
    chart: chartApi,
    region: marketRegion as 'IN' | 'US',
  });
  const vpPrimitiveRef = useRef<VolumeProfilePrimitive | null>(null);
  // Attach a single primitive to the main series; multi-profile rendering
  // composes the first config's result for now (multi-overlay arrives in PR-7).
  useEffect(() => {
    if (!seriesApi) return;
    const prim = new VolumeProfilePrimitive();
    vpPrimitiveRef.current = prim;
    try { (seriesApi as any).attachPrimitive?.(prim); } catch (err) { console.warn('[VP] attach failed', err); }
    return () => {
      try { (seriesApi as any).detachPrimitive?.(prim); } catch {}
      vpPrimitiveRef.current = null;
    };
  }, [seriesApi]);
  useEffect(() => {
    const prim = vpPrimitiveRef.current;
    if (!prim) return;
    const first = vp.activeProfiles[0];
    prim.setResult(first?.result ?? null);
    if (first?.config) {
      prim.setOptions({
        side: first.config.side,
        widthPct: first.config.widthPct,
        showPoc: first.config.showPoc,
        showVa: first.config.showVa,
        showHvnLvn: first.config.showHvnLvn,
      });
    }
  }, [vp.activeProfiles]);


  const { templates, save: saveTemplate, remove: removeTemplate } = useIndicatorTemplates();
  const applyTemplate = useCallback((id: string) => {
    const tpl = templates.find(t => t.id === id);
    if (tpl) replaceAll(tpl.items);
  }, [templates, replaceAll]);

  // Timeframe → seconds bucket for intraday live-candle updates.
  // For daily/weekly we mutate the last candle in place instead of rolling a
  // new bucket (Yahoo already returns today's session bar).
  const tfBucketSec = useMemo<number | null>(() => ({
    '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '45m': 2700,
    '1H': 3600, '2H': 7200, '3H': 10800, '4H': 14400, '8H': 28800, '12H': 43200,
  } as Record<string, number>)[selectedTimeframe] ?? null, [selectedTimeframe]);

  // Keep latest callbacks in refs so the live-tick effect doesn't tear down
  // every render (usePriceAlerts.checkAlerts isn't memoized).
  const updatePriceRef = useRef(updatePrice);
  const checkAlertsRef = useRef(checkAlerts);
  useEffect(() => { updatePriceRef.current = updatePrice; }, [updatePrice]);
  useEffect(() => { checkAlertsRef.current = checkAlerts; }, [checkAlerts]);

  // Live tick → update the open candle in place (or roll a new one) so users
  // see candles changing in realtime during market hours, like TradingView.
  useEffect(() => {
    if (!seriesApi) return;
    if (!isStockMarketOpen(undefined, marketRegion)) return;
    let cancelled = false;
    const refreshLivePrice = async () => {
      try {
        const resp = await fetchYahooFinanceData(selectedSymbol, 'SD_1D', false, marketRegion, true);
        if (cancelled || !resp.regularMarketPrice) return;
        const rawPrice = resp.regularMarketPrice;
        updatePriceRef.current(selectedSymbol, rawPrice, resp.previousClose || rawPrice);
        currentPriceRef.current = rawPrice;
        checkAlertsRef.current(selectedSymbol, rawPrice);
        // Candle/series data is stored in the active display currency, so
        // convert the live tick to match before mutating the open bar.
        const price = convertForDisplay(rawPrice);

        if (!candleDataRef.current.length) return;
        const arr = candleDataRef.current;
        const last = arr[arr.length - 1];
        const lastTime = typeof last?.time === 'number' ? last.time : null;
        if (lastTime == null) return;

        try {
          if (tfBucketSec) {
            const nowSec = Math.floor(Date.now() / 1000);
            const bucketStart = Math.floor(nowSec / tfBucketSec) * tfBucketSec;
            if (bucketStart > lastTime) {
              const bar = { time: bucketStart, open: price, high: price, low: price, close: price };
              arr.push(bar);
              // Update the visible series — transform if non-trivial chart type.
              if (chartType === 'candles' || chartType === 'hollow' || chartType === 'bars') {
                seriesApi.update(bar);
              } else if (chartType === 'line' || chartType === 'area' || chartType === 'baseline') {
                seriesApi.update({ time: bucketStart as any, value: price } as any);
              } else {
                applyPriceData(seriesApi, arr, chartType);
              }
              return;
            }
          }
          // Intraday-in-bucket OR daily/weekly: mutate the last candle in place.
          const bar = {
            ...last,
            high: Math.max(last.high, price),
            low: Math.min(last.low, price),
            close: price,
          };
          arr[arr.length - 1] = bar;
          if (chartType === 'candles' || chartType === 'hollow' || chartType === 'bars') {
            seriesApi.update(bar);
          } else if (chartType === 'line' || chartType === 'area' || chartType === 'baseline') {
            seriesApi.update({ time: bar.time as any, value: price } as any);
          } else {
            applyPriceData(seriesApi, arr, chartType);
          }
          setLiveTickVersion(v => v + 1);
        } catch { /* chart disposed mid-tick */ }
      } catch (err) {
        console.warn('[MarketData] live refresh failed', err);
      }
    };
    refreshLivePrice();
    // Poll every 15s while the page is visible so prices keep moving.
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      refreshLivePrice();
    }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedSymbol, marketRegion, seriesApi, tfBucketSec, chartType, convertForDisplay]);

  useEffect(() => {
    if (!chartRef.current) return;

    // Delay chart creation by one frame so the DOM container has settled
    // (critical when switching between fullscreen/landscape layouts)
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      if (cancelled || !chartRef.current) return;

      const container = chartRef.current;
      const chart = createChart(container, {
        layout: {
          background: { type: ColorType.Solid, color: chartTheme.background },
          textColor: chartTheme.text,
          fontSize: 11,
          fontFamily: '"Inter", -apple-system, "SF Pro Display", system-ui, sans-serif',
        },
        grid: {
          vertLines: { color: chartTheme.gridVert },
          horzLines: { color: chartTheme.gridHorz },
        },
        crosshair: {
          mode: 0,
          vertLine: { color: 'hsl(var(--primary) / 0.55)', width: 1, style: 2, labelBackgroundColor: chartTheme.labelBg },
          horzLine: { color: 'hsl(var(--primary) / 0.55)', width: 1, style: 2, labelBackgroundColor: chartTheme.labelBg },
        },
        rightPriceScale: { borderColor: chartTheme.border },
        timeScale: {
          borderColor: chartTheme.border,
          timeVisible: true,
          rightOffset: 10,
          tickMarkFormatter: (time: any, tickMarkType: number) => formatIstTick(time, tickMarkType),
        },
        localization: {
          priceFormatter: (p: number) => displaySymbol + p.toFixed(2),
          timeFormatter: (time: any) => formatIstFull(time),
        },
      });

      const candleSeries = addPriceSeries(chart, chartType);
      activePriceRef.current = { chart, series: candleSeries, type: chartType };

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' }, priceScaleId: '',
      });
      volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

      setChartApi(chart);
      setSeriesApi(candleSeries);

      // ▶ Instantly repaint with cached data so users don't see a blank
      //   chart between fullscreen toggles / orientation changes. Without
      //   this, exiting landscape fullscreen unmounts the chart container,
      //   recreates the chart, and shows empty axes until the next
      //   fetchYahooFinanceData() response arrives (~1-2s).
      if (candleDataRef.current.length > 0) {
        try { applyPriceData(candleSeries, candleDataRef.current, chartType); } catch {}
        if (volumeDataRef.current.length > 0) {
          try { volumeSeries.setData(volumeDataRef.current); } catch {}
        }
        try { chart.timeScale().fitContent(); } catch {}
      }

      setLoading(true);
      setError(null);

      fetchYahooFinanceData(selectedSymbol, selectedTimeframe, false, marketRegion)
        .then((resp) => {
          if (cancelled) return;
          const candleData = resp.candles.map(c => ({
            time: c.time as any,
            open: +convertForDisplay(c.open).toFixed(2), high: +convertForDisplay(c.high).toFixed(2),
            low: +convertForDisplay(c.low).toFixed(2), close: +convertForDisplay(c.close).toFixed(2),
          }));
          const volData = resp.candles.map(c => ({
            time: c.time as any, value: c.volume,
            color: c.close >= c.open ? 'rgba(0, 230, 168, 0.22)' : 'rgba(255, 107, 122, 0.22)',
          }));

          const active = activePriceRef.current;
          if (!active || active.chart !== chart) return;
          applyPriceData(active.series, candleData, active.type);
          volumeSeries.setData(volData);
          candleDataRef.current = candleData;
          volumeDataRef.current = volData;
          rawCandlesRef.current = resp.candles.map(c => ({
            time: c.time,
            open: convertForDisplay(c.open),
            high: convertForDisplay(c.high),
            low: convertForDisplay(c.low),
            close: convertForDisplay(c.close),
            volume: c.volume,
          }));
          setTotalBars(candleData.length);
          setReplay(r => ({ ...r, total: candleData.length, index: r.enabled ? Math.min(r.index, candleData.length - 1) : candleData.length - 1 }));

          try { chart.timeScale().fitContent(); } catch {}
          // For intraday timeframes, zoom in to today's market session so
          // the user opens on the current day, just like TradingView.
          // Uses NSE hours for IN stocks, NYSE/Nasdaq hours (DST-aware) for US.
          if (tfBucketSec && candleData.length) {
            const nowMs = Date.now();
            const { open: openUtcSec, close: closeUtcSec } = todayMarketSessionUtcSec(marketRegion);
            const firstBar = candleData[0]?.time;
            const lastBar = candleData[candleData.length - 1]?.time;
            if (typeof firstBar === 'number' && typeof lastBar === 'number') {
              const from = Math.max(openUtcSec, firstBar);
              const to = Math.min(Math.max(Math.floor(nowMs / 1000), from + tfBucketSec * 5), Math.max(closeUtcSec, lastBar));
              if (to > from) {
                try { chart.timeScale().setVisibleRange({ from: from as any, to: to as any }); } catch {}
              }
            }
          }

          if (resp.regularMarketPrice) {
            updatePrice(selectedSymbol, resp.regularMarketPrice, resp.previousClose || resp.regularMarketPrice);
            currentPriceRef.current = resp.regularMarketPrice;
            checkAlerts(selectedSymbol, resp.regularMarketPrice);
          } else if (candleData.length > 0) {
            const last = candleData[candleData.length - 1];
            updatePrice(selectedSymbol, last.close, resp.previousClose || last.open);
            currentPriceRef.current = last.close;
            checkAlerts(selectedSymbol, last.close);
          }
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          console.error('Chart data error:', err);
          setError(err.message);
          setLoading(false);
        });

      let disposed = false;
      let resizeRaf: number | null = null;
      let lastW = 0;
      let lastH = 0;
      const resizeChart = () => {
        if (disposed || !chartRef.current) return;
        const w = chartRef.current.clientWidth;
        const h = chartRef.current.clientHeight;
        // Ignore 0-dimension reads — happens transiently while the parent
        // flexbox is re-measuring during fullscreen exit / orientation
        // change. Latching 0×0 here is what previously left the chart blank
        // because subsequent ResizeObserver fires saw the *same* 0×0 and
        // were skipped by the dedupe guard below.
        if (w === 0 || h === 0) return;
        // Skip redundant applyOptions — ResizeObserver can fire on subpixel
        // changes that don't actually need a chart redraw. Major savings on
        // Android during keyboard show/hide and orientation changes.
        if (w === lastW && h === lastH) return;
        lastW = w; lastH = h;
        try {
          chart.applyOptions({ width: w, height: h });
        } catch {}
      };
      const scheduleResize = () => {
        if (disposed) return;
        if (resizeRaf != null) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          resizeChart();
        });
      };

      const observer = new ResizeObserver(scheduleResize);
      observer.observe(container);

      // Some Android WebView builds don't fire ResizeObserver on the first
      // post-orientation-change frame. A short follow-up tick guarantees
      // the chart picks up the new container size without putting an
      // arbitrary delay into the normal render path.
      const handleOrientationChange = () => {
        scheduleResize();
        window.setTimeout(scheduleResize, 250);
      };
      window.addEventListener('orientationchange', handleOrientationChange);

      // Store cleanup refs on the outer scope
      cleanupRef.current = () => {
        cancelled = true;
        disposed = true;
        if (resizeRaf != null) cancelAnimationFrame(resizeRaf);
        observer.disconnect();
        window.removeEventListener('orientationchange', handleOrientationChange);
        disposePriceSeries(chart);
        if (activePriceRef.current?.chart === chart) activePriceRef.current = null;
        // Let overlay cleanup and the library's pending canvas frame finish.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          try {
            for (const pane of chart.panes()) {
              for (const series of pane.getSeries()) chart.removeSeries(series);
            }
            requestAnimationFrame(() => { try { chart.remove(); } catch {} });
          } catch { try { chart.remove(); } catch {} }
        }));
        setChartApi(null);
        setSeriesApi(null);
      };
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
    // NOTE: `fullscreen` is intentionally NOT a dep — fullscreen is a pure
    // CSS/layout toggle, it doesn't swap the chart container DOM node.
    // Recreating the chart on every fullscreen enter/exit races the parent
    // flexbox re-measure on Android landscape: the rAF after exit reads
    // clientHeight mid-reflow as 0, the chart latches to 0px, and the
    // canvas stays blank. Keeping the same chart instance lets the
    // ResizeObserver above handle the size change, and zoom / visible
    // range / crosshair / drawings / indicators all survive the toggle.
    // `landscapeFullscreen` IS kept in deps because that branch renders an
    // entirely different DOM node for the chart container (see the early
    // return below), so the chart genuinely has to re-attach.
  }, [selectedSymbol, selectedTimeframe, marketRegion, chartTheme, activeCcy, landscapeFullscreen]);

  // Swap the price series in place when chartType changes — avoids tearing
  // down the whole chart (which races lightweight-charts' internal RAF and
  // throws "Object is disposed", leaving the candle overlay blank).
  useEffect(() => {
    if (!chartApi) return;
    const active = activePriceRef.current;
    if (active?.chart === chartApi && active.type === chartType) return;
    if (active?.chart === chartApi) {
      try { removePriceSeries(chartApi, active.series); } catch {}
    }
    const next = addPriceSeries(chartApi, chartType);
    activePriceRef.current = { chart: chartApi, series: next, type: chartType };
    if (candleDataRef.current.length) {
      try { applyPriceData(next, candleDataRef.current, chartType); } catch {}
    }
    setSeriesApi(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType, chartApi]);

  // Apply candlestick pattern markers
  useEffect(() => {
    if (!seriesApi || candleDataRef.current.length === 0) return;
    if (markersRef.current) {
      try { markersRef.current.detach(); } catch {}
      markersRef.current = null;
    }
    if (showPatterns && !isScalarChartType(chartType)) {
      const markers = detectCandlestickPatterns(candleDataRef.current);
      if (markers.length > 0) {
        try { markersRef.current = createSeriesMarkers(seriesApi, markers); } catch {}
      }
    }
  }, [showPatterns, seriesApi, chartType]);

  // Library-driven indicator renderer — handles ALL indicators (SMA…ElderRay)
  // by diffing the active list against existing series. Adding/removing/editing
  // an indicator triggers only the work for that single series.
  useEffect(() => {
    if (!chartApi || rawCandlesRef.current.length === 0) return;
    const bars = replay.enabled
      ? rawCandlesRef.current.slice(0, Math.max(1, replay.index + 1))
      : rawCandlesRef.current;
    syncIndicators(chartApi, indicators, bars, indicatorSeriesRef.current);
  }, [indicators, chartApi, replay.enabled, replay.index, totalBars]);

  // Smart drawings sync — diff-based, also respects bar-replay slicing.
  useEffect(() => {
    if (!chartApi) return;
    const bars = replay.enabled
      ? rawCandlesRef.current.slice(0, Math.max(1, replay.index + 1))
      : rawCandlesRef.current;
    if (!bars.length) {
      clearSmartDrawings(chartApi, smartSeriesRef.current);
      return;
    }
    syncSmartDrawings(chartApi, smartToggles, bars, smartSeriesRef.current);
  }, [chartApi, smartToggles, replay.enabled, replay.index, totalBars]);

  // Bar replay — when enabled/index changes, slice the visible series data.
  const replayUserScrolledRef = useRef(false);
  const replayPrevEnabledRef = useRef(false);
  const replayPrevPlayingRef = useRef(false);
  useEffect(() => {
    if (!seriesApi || candleDataRef.current.length === 0) return;
    const full = candleDataRef.current;
    const data = replay.enabled ? full.slice(0, Math.max(1, replay.index + 1)) : full;
    try { applyPriceData(seriesApi, data, chartType); } catch {}

    // Reset user-override flag whenever replay (re)starts or play resumes —
    // user gets a fresh auto-follow until they touch the chart again.
    const justEnabled = replay.enabled && !replayPrevEnabledRef.current;
    const justResumed = replay.playing && !replayPrevPlayingRef.current;
    if (justEnabled || justResumed) replayUserScrolledRef.current = false;
    replayPrevEnabledRef.current = replay.enabled;
    replayPrevPlayingRef.current = replay.playing;

    // Auto-follow the latest replay bar so the user lands on the replay
    // starting point, but only until they manually scroll/pan — manual
    // touch always wins after that.
    if (replay.enabled && chartApi && !replayUserScrolledRef.current) {
      try { chartApi.timeScale().scrollToRealTime(); } catch {}
    }
  }, [replay.enabled, replay.index, replay.playing, seriesApi, chartApi, chartType, totalBars]);

  // While replay is active, any pointer interaction on the chart cancels
  // auto-follow so the user can freely pan/zoom without being yanked back.
  useEffect(() => {
    if (!replay.enabled) return;
    const el = chartRef.current;
    if (!el) return;
    const mark = () => { replayUserScrolledRef.current = true; };
    el.addEventListener('pointerdown', mark, { passive: true });
    el.addEventListener('wheel', mark, { passive: true });
    el.addEventListener('touchstart', mark, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', mark);
      el.removeEventListener('wheel', mark);
      el.removeEventListener('touchstart', mark);
    };
  }, [replay.enabled]);

  const isDrawingActive = drawingMode !== 'none';
  const hasDrawings = drawings.length > 0;

  // Wire up the interaction flag — toggles data-interacting on the chart
  // scope during pan/zoom/pinch so overlay blurs/shadows pause for the
  // duration of the gesture (huge win on Android WebView).
  useChartInteractionFlag(chartApi, chartScopeRef, chartRef);

  const safeTopInset = 'var(--app-safe-area-inset-top, env(safe-area-inset-top, 0px))';
  const safeRightInset = 'var(--app-safe-area-inset-right, env(safe-area-inset-right, 0px))';
  const safeBottomInset = 'var(--app-safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))';
  const safeLeftInset = 'var(--app-safe-area-inset-left, env(safe-area-inset-left, 0px))';
  const fullscreenSafeAreaStyle = {
    paddingTop: safeTopInset,
    paddingRight: safeRightInset,
    paddingBottom: `max(16px, ${safeBottomInset})`,
    paddingLeft: safeLeftInset,
  };

  // On landscape phones the pinned tools render INSIDE the bottom toolbar
  // (not as a left rail), so don't reserve left space for them.
  // On large viewports (desktop), the pinned tools also move into the bottom
  // dock — and the DesktopSidebar already covers the left edge, so reserving
  // the 56px rail just creates a blank strip between sidebar and chart.
  const [isLandscapeSmall, setIsLandscapeSmall] = useState(false);
  const [isLargeViewport, setIsLargeViewport] = useState(false);
  useEffect(() => {
    const update = () => {
      const vp = window.visualViewport;
      const w = vp?.width ?? window.innerWidth;
      const h = vp?.height ?? window.innerHeight;
      setIsLandscapeSmall(w > h && h <= 560);
      setIsLargeViewport(w >= 700);
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);
  const reserveLeftRail = !minimal && toolbarLeft && !isLandscapeSmall && !isLargeViewport;

  // Landscape fullscreen: minimal toolbar, chart fills entire screen
  if (landscapeFullscreen) {
    return (
      <div
        className="chart-safe-boundary-debug fixed inset-0 z-[200] bg-background flex flex-col overflow-hidden"
        style={fullscreenSafeAreaStyle}
      >
        {/* Compact landscape toolbar */}
        <div className="chart-top-toolbar-debug flex shrink-0 items-center justify-between px-1.5 py-0.5 bg-panel-header border-b border-border gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="font-mono text-[9px] font-semibold text-foreground truncate max-w-[80px]">
              {displayChartSymbol(selectedSymbol, marketRegion)}
            </h2>
            {loading && <span className="text-[8px] text-primary animate-pulse">...</span>}
          </div>
          <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-thin">
            <ChartDrawingTools
              activeMode={drawingMode}
              onModeChange={setDrawingMode}
              drawings={drawings}
              onClearAll={clearAllDrawings}
              onUndo={undo}
              onRedo={redo}
              canUndo={canUndo}
              canRedo={canRedo}
              showPatterns={showPatterns}
              onTogglePatterns={togglePatterns}
              onPinTool={togglePin}
              isPinned={isPinned}
            />
            <button
              onClick={() => setIndicatorModalOpen(true)}
              className={`p-1 rounded text-[9px] font-mono transition-all min-h-[26px] active:scale-95 ${
                indicators.length > 0 ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'
              }`}
              title="Indicators"
            >
              <BarChart3 className="w-3 h-3" />
            </button>
            <IndicatorManagerModal
              open={indicatorModalOpen}
              onClose={() => setIndicatorModalOpen(false)}
              indicators={indicators}
              onToggle={toggleIndicator}
              onRemove={removeIndicator}
              favorites={favorites}
              recent={recent}
              onAdd={addIndicator}
              onUpdateParams={updateIndicatorParams}
              onToggleFavorite={toggleFavorite}
            />
            <PriceAlertPanel
              alerts={alerts}
              activeAlerts={activeAlerts}
              triggeredAlerts={triggeredAlerts}
              currentSymbol={selectedSymbol}
              currentPrice={currentPriceRef.current}
              onAdd={addAlert}
              onRemove={removeAlert}
              onClearTriggered={clearTriggered}
              onRequestPermission={requestNotificationPermission}
            />
            <button
              onClick={toggleMagnet}
              className={`p-1 rounded transition-colors min-h-[26px] active:scale-95 ${
                magnetMode ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
              }`}
              title="Magnet"
            >
              <Magnet className="w-3 h-3" />
            </button>
            <div className="flex items-center gap-0.5 ml-0.5">
              {TIMEFRAMES.map(tf => (
                <button
                  key={tf}
                  onClick={() => handleSelectTimeframe(tf)}
                  className={`px-1 py-0.5 text-[8px] font-mono rounded min-h-[26px] active:scale-95 ${
                    selectedTimeframe === tf
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            <button
              onClick={exitLandscape}
              className="p-1 rounded bg-loss/20 text-loss hover:bg-loss/30 active:scale-90 min-h-[26px] min-w-[26px] flex items-center justify-center ml-0.5"
              title="Exit Landscape"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        {/* Chart fills remaining space */}
        <div ref={chartScopeRef} className="chart-interaction-scope chart-container-debug relative flex-1 min-h-0 overflow-hidden">
          <div ref={chartRef} className="chart-gpu absolute inset-0 bg-chart" style={{ zIndex: 1 }} />

          <SlTpChartLines series={seriesApi} symbol={selectedSymbol} />
          <div className="absolute inset-0" style={{ zIndex: (isDrawingActive || hasDrawings) ? 100 : 0, pointerEvents: isDrawingActive ? 'auto' : 'none' }}>
            <ChartOverlay
              chart={chartApi}
              series={seriesApi}
              drawingMode={drawingMode}
              drawingModeRef={drawingModeRef}
              drawings={drawings}
              onAddDrawing={addDrawing}
              onRemoveDrawing={removeDrawing}
              onUpdateDrawing={updateDrawing}
              onCommitDragUndo={commitDragUndo}
              onFinishDrawing={finishDrawing}
              magnetMode={magnetMode}
              candleData={candleDataRef.current}
            />
          </div>
        </div>
      </div>
    );
  }

  // TradingView-style BOTTOM dock (replaces former right-side vertical dock).
  // Renders the dock fixed at bottom of viewport + pinned floating tools above chart.
  const dockedToolbars = !minimal && toolbarLeft && (
    <>
      <BottomToolDock
        drawingMode={drawingMode}
        setDrawingMode={setDrawingMode}
        drawings={drawings}
        onClearAll={clearAllDrawings}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        indicatorsCount={indicators.length}
        onOpenIndicators={() => setIndicatorModalOpen(true)}
        alertsCount={alerts.length}
        onOpenAlerts={() => setAlertsOpen(true)}
        magnetMode={magnetMode}
        onToggleMagnet={toggleMagnet}
        showPatterns={showPatterns}
        onTogglePatterns={togglePatterns}
        chartType={chartType}
        onChartTypeChange={onChartTypeChange}
        onOpenSmart={() => setSmartPanelOpen(true)}
        smartActive={smartActive}
        onOpenSmc={() => setSmcOpen(true)}
        smcActive={smcSettings.enabled}
        onOpenAvwap={() => setAvwapOpen(true)}
        avwapActive={avwap.count > 0}
        onOpenVolProfile={() => setVpOpen(true)}
        volProfileActive={vp.configs.length > 0}
        bottomOffset={0}
        railInline
      />

      <ChartSmartPanel
        open={smartPanelOpen}
        onClose={() => setSmartPanelOpen(false)}
        toggles={smartToggles}
        onToggle={(key) => setSmartToggles(t => ({ ...t, [key]: !t[key] }))}
        replay={replay}
        onReplayChange={(patch) => setReplay(r => ({ ...r, ...patch }))}
        targetSymbol={selectedSymbol}
        paneLabel={smartPaneLabel}
      />

      <SmcBottomSheet
        open={smcOpen}
        onClose={() => setSmcOpen(false)}
        settings={smcSettings}
        onChange={updateSmcSettings}
        signalCount={smcSignalCount}
        hasEnoughData={rawCandlesRef.current.length >= 30}
      />

      <AnchoredVwapSheet
        open={avwapOpen}
        onClose={() => setAvwapOpen(false)}
        candles={rawCandlesRef.current}
        anchors={avwap.anchors}
        settings={avwap.settings}
        onAdd={avwap.addAnchor}
        onRemove={avwap.removeAnchor}
        onClearAll={avwap.clearAll}
        onSettingsChange={avwap.updateSettings}
        region={marketRegion as 'IN' | 'US'}
      />

      <VolumeProfileSheet
        open={vpOpen}
        onClose={() => setVpOpen(false)}
        configs={vp.configs}
        results={vp.results}
        onAdd={vp.addConfig}
        onUpdate={vp.updateConfig}
        onRemove={vp.removeConfig}
      />



      {/* Controlled modals/panels (no visible trigger — opened by dock) */}
      <IndicatorManagerModal
        open={indicatorModalOpen}
        onClose={() => setIndicatorModalOpen(false)}
        indicators={indicators}
        onToggle={toggleIndicator}
        onRemove={removeIndicator}
        favorites={favorites}
        recent={recent}
        onAdd={addIndicator}
        onUpdateParams={updateIndicatorParams}
        onToggleFavorite={toggleFavorite}
        templates={templates}
        onSaveTemplate={(name) => saveTemplate(name, indicators)}
        onApplyTemplate={applyTemplate}
        onDeleteTemplate={removeTemplate}
      />
      <PriceAlertPanel
        alerts={alerts}
        activeAlerts={activeAlerts}
        triggeredAlerts={triggeredAlerts}
        currentSymbol={selectedSymbol}
        currentPrice={currentPriceRef.current}
        onAdd={addAlert}
        onRemove={removeAlert}
        onClearTriggered={clearTriggered}
        onRequestPermission={requestNotificationPermission}
        open={alertsOpen}
        onOpenChange={setAlertsOpen}
        triggerless
      />
    </>
  );

  const drawingToolbar = !minimal && toolbarBottom && (
    <div className="flex items-center gap-1 px-2 py-1 bg-panel-header border-t border-border overflow-x-auto scrollbar-thin">
      <ChartDrawingTools
        activeMode={drawingMode}
        onModeChange={setDrawingMode}
        drawings={drawings}
        onClearAll={clearAllDrawings}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        showPatterns={showPatterns}
        onTogglePatterns={togglePatterns}
      />
      <button
        onClick={() => setIndicatorModalOpen(true)}
        className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] sm:text-xs font-mono transition-all min-h-[32px] active:scale-95 ${
          indicators.length > 0
            ? 'bg-primary/10 text-primary border border-primary/20'
            : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'
        }`}
        title="Indicators"
      >
        <BarChart3 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Indicators</span>
        {indicators.length > 0 && (
          <span className="bg-primary/20 text-primary text-[9px] px-1.5 rounded-full font-semibold">{indicators.length}</span>
        )}
      </button>
      <IndicatorManagerModal
        open={indicatorModalOpen}
        onClose={() => setIndicatorModalOpen(false)}
        indicators={indicators}
        onToggle={toggleIndicator}
        onRemove={removeIndicator}
        favorites={favorites}
        recent={recent}
        onAdd={addIndicator}
        onUpdateParams={updateIndicatorParams}
        onToggleFavorite={toggleFavorite}
      />
      <PriceAlertPanel
        alerts={alerts}
        activeAlerts={activeAlerts}
        triggeredAlerts={triggeredAlerts}
        currentSymbol={selectedSymbol}
        currentPrice={currentPriceRef.current}
        onAdd={addAlert}
        onRemove={removeAlert}
        onClearTriggered={clearTriggered}
        onRequestPermission={requestNotificationPermission}
      />
      <button
        onClick={toggleMagnet}
        className={`p-1.5 rounded transition-colors min-h-[32px] active:scale-95 ${
          magnetMode ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
        }`}
        title="Magnet Mode (snap to OHLC)"
      >
        <Magnet className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const showHeaderTools = !minimal && !toolbarBottom && !toolbarLeft;

  const chartContent = (
    <>
      {/* Header - only shown when NOT in toolbarLeft mode (ChartsPage owns the header) */}
      {!toolbarLeft && (
        <div className="chart-top-toolbar-debug flex items-center justify-between px-2 sm:px-4 py-1.5 sm:py-2 bg-panel-header border-b border-border gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {!toolbarBottom && (
              <h2 className="font-mono text-xs sm:text-sm font-semibold text-foreground truncate">
                {displayChartSymbol(selectedSymbol, marketRegion)}
              </h2>
            )}
            {loading && <span className="text-[10px] text-primary animate-pulse">Loading...</span>}
            {error && <span className="text-[10px] text-loss truncate max-w-[100px]">Error</span>}
          </div>
          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            {showHeaderTools && (
              <>
                <ChartDrawingTools
                  activeMode={drawingMode}
                  onModeChange={setDrawingMode}
                  drawings={drawings}
                  onClearAll={clearAllDrawings}
                  onUndo={undo}
                  onRedo={redo}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  showPatterns={showPatterns}
                  onTogglePatterns={togglePatterns}
                />
                <button
                  onClick={() => setIndicatorModalOpen(true)}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] sm:text-xs font-mono transition-all min-h-[32px] active:scale-95 ${
                    indicators.length > 0
                      ? 'bg-primary/10 text-primary border border-primary/20'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'
                  }`}
                  title="Indicators"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Indicators</span>
                  {indicators.length > 0 && (
                    <span className="bg-primary/20 text-primary text-[9px] px-1.5 rounded-full font-semibold">{indicators.length}</span>
                  )}
                </button>
                <IndicatorManagerModal
                  open={indicatorModalOpen}
                  onClose={() => setIndicatorModalOpen(false)}
                  indicators={indicators}
                  onToggle={toggleIndicator}
                  onRemove={removeIndicator}
                  favorites={favorites}
                  recent={recent}
                  onAdd={addIndicator}
                  onUpdateParams={updateIndicatorParams}
                  onToggleFavorite={toggleFavorite}
                />
                <PriceAlertPanel
                  alerts={alerts}
                  activeAlerts={activeAlerts}
                  triggeredAlerts={triggeredAlerts}
                  currentSymbol={selectedSymbol}
                  currentPrice={currentPriceRef.current}
                  onAdd={addAlert}
                  onRemove={removeAlert}
                  onClearTriggered={clearTriggered}
                  onRequestPermission={requestNotificationPermission}
                />
                <button
                  onClick={toggleMagnet}
                  className={`p-1.5 rounded transition-colors min-h-[32px] active:scale-95 ${
                    magnetMode ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                  title="Magnet Mode (snap to OHLC)"
                >
                  <Magnet className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-thin max-w-[120px] sm:max-w-none flex-shrink-0">
              {TIMEFRAMES.map(tf => (
                <button
                  key={tf}
                  onClick={() => handleSelectTimeframe(tf)}
                  className={`px-1.5 sm:px-2 py-1 text-[10px] sm:text-xs font-mono rounded transition-colors min-h-[32px] whitespace-nowrap flex-shrink-0 active:scale-95 ${
                    selectedTimeframe === tf
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            {!minimal && isAndroid && (
              <button
                onClick={toggleLandscapeFullscreen}
                className="p-1.5 rounded hover:bg-accent transition-colors text-muted-foreground hover:text-foreground min-h-[32px] active:scale-95"
                title="Landscape Mode"
              >
                <Smartphone className="w-4 h-4 rotate-90" />
              </button>
            )}
            <button
              onClick={() => {
                if (minimal) {
                  navigate('/charts', { state: { mode: 'stocks', symbol: selectedSymbol } });
                } else {
                  toggleFullscreen();
                }
              }}
              className="p-1.5 rounded hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
              title={minimal ? 'Open Full Chart' : fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Loading/error indicator for toolbarLeft mode */}
      {toolbarLeft && (loading || error) && (
        <div className="px-2 py-0.5 flex-shrink-0">
          {loading && <span className="text-[10px] text-primary animate-pulse">Loading...</span>}
          {error && <span className="text-[10px] text-loss">Error loading data</span>}
        </div>
      )}

      {/* Chart area — pinned tools rail (rendered by BottomToolDock) is fixed
          to the left side, so reserve space here via paddingLeft on the flex row.
          Add safe-area-inset-left so the rail clears Android landscape gesture bars. */}
      <div
        className="chart-container-debug flex flex-1 min-h-0 overflow-hidden"
        data-chart-area
        style={{
          paddingLeft: reserveLeftRail
            ? `calc(56px + ${safeLeftInset})`
            : safeLeftInset,
          paddingRight: safeRightInset,
        }}
      >
        <div ref={chartScopeRef} className="chart-interaction-scope relative flex-1 min-h-0 min-w-0 overflow-hidden">
          <div ref={chartRef} className="chart-gpu absolute inset-0 bg-chart" style={{ zIndex: 1 }} />

          {!minimal && (
            <div className="absolute inset-0" style={{ zIndex: (isDrawingActive || hasDrawings) ? 100 : 0, pointerEvents: isDrawingActive ? 'auto' : 'none' }}>
              <ChartOverlay
                chart={chartApi}
                series={seriesApi}
                drawingMode={drawingMode}
                drawingModeRef={drawingModeRef}
                drawings={drawings}
                onAddDrawing={addDrawing}
                onRemoveDrawing={removeDrawing}
                onUpdateDrawing={updateDrawing}
                onCommitDragUndo={commitDragUndo}
                onFinishDrawing={finishDrawing}
                magnetMode={magnetMode}
                candleData={candleDataRef.current}
              />
            </div>
          )}
        </div>
      </div>
      {dockedToolbars}
      {toolbarBottom && drawingToolbar}
    </>
  );

  if (fullscreen && !minimal) {
    return (
      <div
        className="chart-safe-boundary-debug fixed inset-0 z-[200] bg-background flex flex-col overflow-hidden"
        style={fullscreenSafeAreaStyle}
      >
        {chartContent}
        <CreditConfirmPopup
          open={patternConfirmOpen}
          onClose={() => setPatternConfirmOpen(false)}
          onConfirm={() => { setPatternConfirmOpen(false); enablePatternsPaid(); }}
          credits={credits}
          cost={PATTERN_ANALYSIS_COST}
          featureName="Pattern Analysis"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-card rounded-lg border border-border overflow-hidden">
      {chartContent}
      <CreditConfirmPopup
        open={patternConfirmOpen}
        onClose={() => setPatternConfirmOpen(false)}
        onConfirm={() => { setPatternConfirmOpen(false); enablePatternsPaid(); }}
        credits={credits}
        cost={PATTERN_ANALYSIS_COST}
        featureName="Pattern Analysis"
      />
    </div>
  );
}
