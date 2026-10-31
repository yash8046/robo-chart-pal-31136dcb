import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { enterFullscreenStatusBar, exitFullscreenStatusBar } from '@/lib/statusBarHelper';
import { createChart, CandlestickSeries, HistogramSeries, createSeriesMarkers, type IChartApi } from 'lightweight-charts';
import { addPriceSeries, applyPriceData, isScalarChartType, type ChartType } from '@/lib/chartTypes';
import { useCryptoData } from '@/hooks/useCryptoData';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { formatINR } from '@/lib/exchangeRate';
import { syncIndicators } from '@/lib/chartIndicatorRenderer';
import ChartDrawingTools from '@/components/ChartDrawingTools';
import BrandLogo from '@/components/BrandLogo';
import ChartOverlay from '@/components/ChartOverlay';
import PriceAlertPanel from '@/components/PriceAlertPanel';
import IndicatorManagerModal from '@/components/IndicatorManagerModal';
import { useChartDrawings } from '@/hooks/useChartDrawings';
import { useChartIndicators } from '@/hooks/useChartIndicators';
import { usePriceAlerts } from '@/hooks/usePriceAlerts';
import { detectCandlestickPatterns } from '@/lib/candlestickPatterns';
import { useChartPatterns } from '@/hooks/useChartPatterns';
import { PolylinePrimitive } from '@/lib/chartPrimitives/polylinePrimitive';
import { useCredits } from '@/hooks/useCredits';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { toast } from '@/hooks/use-toast';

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
import { usePinnedTools } from '@/hooks/usePinnedTools';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { Maximize2, Minimize2, Magnet, X, BarChart3, Smartphone } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useNavigate } from 'react-router-dom';
import { formatIstTick, formatIstFull } from '@/lib/chartTime';
import { useChartInteractionFlag } from '@/hooks/useChartInteractionFlag';


const PATTERN_ANALYSIS_COST = 2;

const INTERVALS = [
  { label: '1m',  value: '1m'  },
  { label: '3m',  value: '3m'  },
  { label: '5m',  value: '5m'  },
  { label: '15m', value: '15m' },
  { label: '30m', value: '30m' },
  { label: '1H',  value: '1h'  },
  { label: '2H',  value: '2h'  },
  { label: '4H',  value: '4h'  },
  { label: '6H',  value: '6h'  },
  { label: '8H',  value: '8h'  },
  { label: '12H', value: '12h' },
  { label: '1D',  value: '1d'  },
  { label: '3D',  value: '3d'  },
  { label: '1W',  value: '1w'  },
  { label: '1M',  value: '1M'  },
];

export default function CryptoChart({
  minimal = false,
  toolbarBottom = false,
  toolbarLeft = false,
  pairOverride,
  intervalOverride,
  onIntervalChange,
  chartType = 'candles',
  onChartTypeChange,
  smartTarget = 'main',
  smartPaneLabel,
}: {
  minimal?: boolean;
  toolbarBottom?: boolean;
  toolbarLeft?: boolean;
  pairOverride?: string;
  intervalOverride?: string;
  onIntervalChange?: (interval: string) => void;
  chartType?: ChartType;
  onChartTypeChange?: (t: ChartType) => void;
  smartTarget?: 'main' | 'pane2';
  /** Optional label shown in Smart panel header — set only when split-screen is active. */
  smartPaneLabel?: string;
}) {
  const navigate = useNavigate();
  // Narrow subscription: keep the chart off the position/price update path.
  const store = useCryptoStore(useShallow((s) => ({
    selectedPair: s.selectedPair,
    selectedInterval: s.selectedInterval,
    setSelectedPair: s.setSelectedPair,
    setSelectedInterval: s.setSelectedInterval,
    updatePositionPrice: s.updatePositionPrice,
    usdToInr: s.usdToInr,
  })));
  const selectedPair = pairOverride ?? store.selectedPair;
  const selectedInterval = intervalOverride ?? store.selectedInterval;
  const setSelectedPair = store.setSelectedPair;
  const setSelectedInterval = onIntervalChange ?? store.setSelectedInterval;
  const { updatePositionPrice, usdToInr } = store;
  const { candles, livePrice, loading, error } = useCryptoData(selectedPair, selectedInterval);
  const chartRef = useRef<HTMLDivElement>(null);
  const candleSeriesRef = useRef<any>(null);
  const volumeSeriesRef = useRef<any>(null);
  const [chartApi, setChartApi] = useState<IChartApi | null>(null);
  const [seriesApi, setSeriesApi] = useState<any>(null);
  const [showPatterns, setShowPatterns] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [landscapeFullscreen, setLandscapeFullscreen] = useState(false);
  const { trackFeatureUse } = useGamificationContext();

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
  const formattedCandlesRef = useRef<any[]>([]);
  // Parent wrapper of the chart canvas — toggled with data-interacting during
  // pan/zoom so overlays drop their backdrop-blur/shadows (Android WebView win).
  const chartScopeRef = useRef<HTMLDivElement>(null);
  const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const [magnetMode, setMagnetMode] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  // Wrapped magnet toggle: track only when turning ON
  const toggleMagnet = useCallback(() => {
    setMagnetMode(prev => {
      const next = !prev;
      if (next) trackFeatureUse('magnet_uses').catch(() => {});
      return next;
    });
  }, [trackFeatureUse]);

  // Pattern Analysis is a paid feature: 2 credits per new analysis for a
  // given (pair, interval) context in this session. Toggling off then back on
  // for the same context does NOT recharge.
  const { credits, deductCredits, hasEnoughCredits, fetchCredits } = useCredits();
  const paidPatternKeysRef = useRef<Set<string>>(new Set());
  const patternChargeInFlightRef = useRef(false);
  const [patternConfirmOpen, setPatternConfirmOpen] = useState(false);
  const patternContextKey = `${selectedPair}|${selectedInterval}`;

  const enablePatternsPaid = useCallback(async () => {
    if (patternChargeInFlightRef.current) return;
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


  // Wrapped interval setter: track every change to a different value
  const handleSelectInterval = useCallback((value: string) => {
    if (selectedInterval !== value) trackFeatureUse('timeframe_changes').catch(() => {});
    setSelectedInterval(value);
  }, [selectedInterval, setSelectedInterval, trackFeatureUse]);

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
        gridVert: 'hsl(0 0% 100% / 0.04)',
        gridHorz: 'hsl(0 0% 100% / 0.05)',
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

  const { indicators: overlayIndicators, toggleIndicator, removeIndicator, addIndicator, updateIndicatorParams, favorites, recent, toggleFavorite, replaceAll } = useChartIndicators();
  const { alerts, activeAlerts, triggeredAlerts, addAlert, removeAlert, clearTriggered, checkAlerts, requestNotificationPermission } = usePriceAlerts();
  const [indicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const { togglePin, isPinned } = usePinnedTools();

  // Smart tools (auto drawings + bar replay).
  const [smartPanelOpen, setSmartPanelOpen] = useState(false);
  const [smartToggles, setSmartToggles] = useState<SmartToggles>({ vwap: false, sr: false, trendlines: false, fib: false });
  const [replay, setReplay] = useState<BarReplayState>({ enabled: false, index: 0, total: 0, playing: false, speed: 2 });
  const smartSeriesRef = useRef<Map<string, any>>(new Map());
  const smartActive = smartToggles.vwap || smartToggles.sr || smartToggles.trendlines || smartToggles.fib || replay.enabled;
  useEffect(() => {
    const evt = `chart:open-smart:${smartTarget}`;
    const open = () => setSmartPanelOpen(true);
    window.addEventListener(evt, open);
    return () => window.removeEventListener(evt, open);
  }, [smartTarget]);
  const { templates, save: saveTemplate, remove: removeTemplate } = useIndicatorTemplates();
  const applyTemplate = useCallback((id: string) => {
    const tpl = templates.find(t => t.id === id);
    if (tpl) replaceAll(tpl.items);
  }, [templates, replaceAll]);

  // Smart Money Concepts (SMC) — crypto uses INR-converted bars to match the visible chart.
  const smcCandles = useMemo(() => candles.map((c) => ({
    time: c.time,
    open: c.open * usdToInr,
    high: c.high * usdToInr,
    low: c.low * usdToInr,
    close: c.close * usdToInr,
    volume: c.volume,
  })), [candles, usdToInr]);
  const [smcOpen, setSmcOpen] = useState(false);
  const [smcSettings, setSmcSettings] = useState<SmcSettings>(() => loadSmcSettings(selectedPair, selectedInterval));
  useEffect(() => {
    setSmcSettings(loadSmcSettings(selectedPair, selectedInterval));
  }, [selectedPair, selectedInterval]);
  const updateSmcSettings = useCallback((next: SmcSettings) => {
    setSmcSettings(next);
    saveSmcSettings(next, selectedPair, selectedInterval);
  }, [selectedPair, selectedInterval]);
  const smcStoreRef = useRef(createSmcStore());
  const smcResult = useSmcAnalysis({
    enabled: smcSettings.enabled,
    candles: smcCandles,
    symbol: selectedPair,
    timeframe: selectedInterval,
    toggles: smcSettings.toggles,
    advanced: smcSettings.advanced,
    candleVersion: smcCandles.length,
  });
  const smcSignalCount = smcResult
    ? smcResult.bos.length + smcResult.choch.length + smcResult.fvg.length + smcResult.sweep.length + smcResult.equal.length + smcResult.ob.length
    : 0;

  useEffect(() => {
    if (!chartApi || !seriesApi) return;
    if (!smcSettings.enabled || !smcResult) {
      clearSmc(seriesApi, smcStoreRef.current);
      return;
    }
    try { syncSmc(chartApi, seriesApi, smcResult, smcSettings.advanced, smcStoreRef.current); } catch (err) {
      console.warn('[SMC] crypto render error', err);
    }
  }, [chartApi, seriesApi, smcSettings.enabled, smcSettings.advanced, smcResult]);
  useEffect(() => {
    return () => { try { clearSmc(seriesApi, smcStoreRef.current); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesApi]);

  // ─── Anchored VWAP ───────────────────────────────────────────────────────
  const [avwapOpen, setAvwapOpen] = useState(false);
  const avwapStoreRef = useRef(createAvwapStore());
  const avwap = useAnchoredVwap({
    symbol: selectedPair,
    region: 'CRYPTO',
    candles: smcCandles as any,
    candleVersion: smcCandles.length,
  });
  useEffect(() => {
    if (!chartApi || !seriesApi) return;
    try {
      syncAnchoredVwap(chartApi, seriesApi, smcCandles as any, avwap.anchors, avwap.settings, avwapStoreRef.current);
    } catch (err) { console.warn('[AVWAP] crypto render error', err); }
  }, [chartApi, seriesApi, avwap.anchors, avwap.settings, smcCandles]);
  useEffect(() => {
    return () => { try { if (chartApi) clearAnchoredVwap(chartApi, avwapStoreRef.current); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesApi]);


  // ─── Volume Profile ──────────────────────────────────────────────────────
  const [vpOpen, setVpOpen] = useState(false);
  const vp = useVolumeProfile({
    symbol: selectedPair,
    timeframe: selectedInterval,
    candles: smcCandles as any,
    chart: chartApi,
    region: 'CRYPTO',
  });
  const vpPrimitiveRef = useRef<VolumeProfilePrimitive | null>(null);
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
      console.warn('[CryptoChart] Screen orientation failed:', err);
      toggleFullscreen();
    }
  };

  const {
    drawingMode, setDrawingMode: rawSetDrawingMode, drawingModeRef,
    drawings, addDrawing, removeDrawing, updateDrawing, commitDragUndo, clearAllDrawings, finishDrawing,
    undo, redo, canUndo, canRedo,
  } = useChartDrawings(selectedPair);

  // Wrap drawing mode setter to track precision crosshair achievement
  const setDrawingMode = useCallback((mode: any) => {
    if (mode === 'cross_line') trackFeatureUse('crosshair_uses').catch(() => {});
    rawSetDrawingMode(mode);
  }, [rawSetDrawingMode, trackFeatureUse]);

  useEffect(() => {
    if (livePrice > 0) {
      updatePositionPrice(selectedPair, livePrice);
      checkAlerts(selectedPair, livePrice * usdToInr);
    }
  }, [livePrice, selectedPair, usdToInr]);

  useEffect(() => {
    if (!chartRef.current) return;

    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      if (cancelled || !chartRef.current) return;

      const chart = createChart(chartRef.current, {
        layout: {
          attributionLogo: false,
          background: { color: chartTheme.background },
          textColor: chartTheme.text,
          fontFamily: '"Inter", -apple-system, "SF Pro Display", system-ui, sans-serif',
          fontSize: 11,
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
          secondsVisible: false,
          rightOffset: 10,
          tickMarkFormatter: (time: any, tickMarkType: number) => formatIstTick(time, tickMarkType),
        },
        localization: {
          timeFormatter: (time: any) => formatIstFull(time),
        },
      });


      const candleSeries = addPriceSeries(chart, chartType);

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' }, priceScaleId: '',
      });
      volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });

      setChartApi(chart);
      setSeriesApi(candleSeries);
      candleSeriesRef.current = candleSeries;
      volumeSeriesRef.current = volumeSeries;

      let disposed = false;
      let resizeRaf: number | null = null;
      let lastW = 0;
      let lastH = 0;
      const scheduleResize = () => {
        if (disposed) return;
        if (resizeRaf != null) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          if (disposed || !chartRef.current) return;
          const w = chartRef.current.clientWidth;
          const h = chartRef.current.clientHeight;
          // Skip redundant applyOptions — see TradingChart for rationale.
          if (w === lastW && h === lastH) return;
          lastW = w; lastH = h;
          try { chart.applyOptions({ width: w, height: h }); } catch {}
        });
      };
      const observer = new ResizeObserver(scheduleResize);
      observer.observe(chartRef.current!);

      cleanupRef.current = () => {
        disposed = true;
        if (resizeRaf != null) cancelAnimationFrame(resizeRaf);
        observer.disconnect();
        try { chart.remove(); } catch {}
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
  }, [selectedPair, selectedInterval, fullscreen, landscapeFullscreen, chartTheme]);

  // Swap price series in place when chartType changes — avoids the
  // "Object is disposed" race from tearing down the whole chart and leaves
  // the candle overlay continuously visible.
  useEffect(() => {
    if (!chartApi) return;
    if (candleSeriesRef.current) {
      try { chartApi.removeSeries(candleSeriesRef.current); } catch {}
    }
    const next = addPriceSeries(chartApi, chartType);
    candleSeriesRef.current = next;
    setSeriesApi(next);
    if (formattedCandlesRef.current.length) {
      try { applyPriceData(next, formattedCandlesRef.current, chartType); } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType, chartApi]);

  // Dynamic indicator series management
  const indicatorSeriesRef = useRef<Map<string, any[]>>(new Map());

  useEffect(() => {
    if (!chartApi || candles.length === 0) return;
    const candleData = candles.map(c => ({
      time: c.time, open: c.open * usdToInr, high: c.high * usdToInr,
      low: c.low * usdToInr, close: c.close * usdToInr, volume: c.volume,
    }));
    syncIndicators(chartApi, overlayIndicators, candleData, indicatorSeriesRef.current);
  }, [overlayIndicators, chartApi, candles, usdToInr]);

  const initialFitDone = useRef(false);

  // Reset fit flag when pair/interval changes (new chart)
  useEffect(() => {
    initialFitDone.current = false;
  }, [selectedPair, selectedInterval]);

  useEffect(() => {
    if (!candleSeriesRef.current || candles.length === 0) return;

    const formatted = candles.map((c) => ({
      time: c.time as any,
      open: c.open * usdToInr, high: c.high * usdToInr,
      low: c.low * usdToInr, close: c.close * usdToInr,
    }));
    const volumes = candles.map((c) => ({
      time: c.time as any, value: c.volume,
      color: c.close >= c.open ? 'rgba(0, 230, 168, 0.22)' : 'rgba(255, 107, 122, 0.22)',
    }));

    formattedCandlesRef.current = formatted;
    setReplay(r => ({
      ...r,
      total: formatted.length,
      index: r.enabled ? Math.min(r.index, formatted.length - 1) : formatted.length - 1,
    }));

    // Respect bar-replay slicing.
    const sliced = replay.enabled
      ? formatted.slice(0, Math.max(1, replay.index + 1))
      : formatted;
    const slicedVol = replay.enabled
      ? volumes.slice(0, Math.max(1, replay.index + 1))
      : volumes;
    applyPriceData(candleSeriesRef.current, sliced, chartType);
    volumeSeriesRef.current.setData(slicedVol);

    if (markersRef.current) {
      try { markersRef.current.detach(); } catch {}
      markersRef.current = null;
    }
    if (showPatterns && sliced.length > 2 && !isScalarChartType(chartType)) {
      const markers = detectCandlestickPatterns(sliced);
      if (markers.length > 0) {
        try { markersRef.current = createSeriesMarkers(candleSeriesRef.current, markers); } catch {}
      }
    }

    if (!initialFitDone.current) {
      chartApi?.timeScale().fitContent();
      initialFitDone.current = true;
    }

    // Auto-follow the latest replay bar so playback never falls off-screen.
    // When the user explicitly stops/pauses, advancement halts and the chart
    // stays where they last interacted with it.
    if (replay.enabled && replay.playing && chartApi) {
      try { chartApi.timeScale().scrollToRealTime(); } catch {}
    }
  }, [candles, usdToInr, showPatterns, chartApi, chartType, replay.enabled, replay.index, replay.playing]);

  // ─── Chart Pattern Engine (H&S, triangles, wedges, flags, doubles…) ─────
  const patternCandles = useMemo(
    () => candles.map((c) => ({
      time: c.time as any,
      open: c.open * usdToInr, high: c.high * usdToInr,
      low: c.low * usdToInr, close: c.close * usdToInr,
    })),
    [candles, usdToInr],
  );
  const chartPatterns = useChartPatterns({
    enabled: showPatterns && !isScalarChartType(chartType),
    candles: patternCandles as any,
    symbol: selectedPair,
    timeframe: selectedInterval,
    candleVersion: patternCandles.length,
    throttleMs: 400,
  });
  useEffect(() => {
    if (!seriesApi) {
      chartPatternPrimitiveRef.current = null;
      return;
    }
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
    prim.setDrawings(chartPatterns.map((p) => {
      const bull = p.bias === 'bullish';
      const last = p.anchors[p.anchors.length - 1];
      const labelBits = [p.name, `${p.confidence}%`];
      if (p.breakoutConfirmed) labelBits.push('✓ break');
      return {
        id: p.id,
        segments: p.segments,
        label: labelBits.join(' · '),
        labelAt: last ? { time: last.time, price: last.price } : undefined,
        color: bull ? 'hsl(142 71% 45%)' : 'hsl(0 72% 55%)',
        mutedColor: bull ? 'hsl(142 40% 45% / 0.55)' : 'hsl(0 45% 55% / 0.55)',
        labelBg: isDarkTheme ? 'rgba(10,10,10,0.82)' : 'rgba(255,255,255,0.92)',
        labelFg: isDarkTheme ? '#fff' : '#111',
      };
    }));
  }, [chartPatterns, showPatterns, seriesApi, chartType, isDarkTheme]);
  useEffect(() => () => {
    if (chartPatternPrimitiveRef.current && seriesApi) {
      try { seriesApi.detachPrimitive?.(chartPatternPrimitiveRef.current); } catch {}
      chartPatternPrimitiveRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesApi]);


  // Smart drawings sync — uses INR-converted bars to match displayed prices.
  useEffect(() => {
    if (!chartApi) return;
    const fullBars = candles.map((c) => ({
      time: c.time, open: c.open * usdToInr, high: c.high * usdToInr,
      low: c.low * usdToInr, close: c.close * usdToInr, volume: c.volume,
    }));
    const bars = replay.enabled
      ? fullBars.slice(0, Math.max(1, replay.index + 1))
      : fullBars;
    if (!bars.length) {
      clearSmartDrawings(chartApi, smartSeriesRef.current);
      return;
    }
    syncSmartDrawings(chartApi, smartToggles, bars, smartSeriesRef.current);
  }, [chartApi, smartToggles, replay.enabled, replay.index, candles, usdToInr]);


  const livePriceINR = livePrice * usdToInr;
  const isDrawingActive = drawingMode !== 'none';
  const hasDrawings = drawings.length > 0;

  // Pause overlay blurs/shadows during pan/zoom — biggest Android WebView win.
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

  // Landscape fullscreen: ONLY chart + compact toolbar, nothing else
  if (landscapeFullscreen) {
    return (
      <div
        className="chart-safe-boundary-debug fixed inset-0 z-[200] bg-background flex flex-col overflow-hidden"
        style={fullscreenSafeAreaStyle}
      >
        <div className="chart-top-toolbar-debug flex shrink-0 items-center justify-between px-1.5 py-0.5 bg-panel-header border-b border-border gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={selectedPair}
              onChange={(e) => setSelectedPair(e.target.value)}
              className="bg-secondary text-foreground text-[9px] font-mono font-semibold px-1 py-0.5 rounded border border-border min-h-[26px] max-w-[90px]"
            >
              {CRYPTO_PAIRS.map((p) => (
                <option key={p.symbol} value={p.symbol}>{p.label}</option>
              ))}
            </select>
            {livePrice > 0 && (
              <span className="font-mono text-[9px] font-bold text-foreground">{formatINR(livePriceINR)}</span>
            )}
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
                overlayIndicators.length > 0 ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'
              }`}
              title="Indicators"
            >
              <BarChart3 className="w-3 h-3" />
            </button>
            <IndicatorManagerModal
              open={indicatorModalOpen}
              onClose={() => setIndicatorModalOpen(false)}
              indicators={overlayIndicators}
              onToggle={toggleIndicator}
              onRemove={removeIndicator}
            />
            <PriceAlertPanel
              alerts={alerts}
              activeAlerts={activeAlerts}
              triggeredAlerts={triggeredAlerts}
              currentSymbol={selectedPair}
              currentPrice={livePriceINR}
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
              {INTERVALS.map((i) => (
                <button
                  key={i.value}
                  onClick={() => handleSelectInterval(i.value)}
                  className={`px-1 py-0.5 text-[8px] font-mono rounded min-h-[26px] active:scale-95 ${
                    selectedInterval === i.value
                      ? 'bg-primary/20 text-primary font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                >
                  {i.label}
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
        <div ref={chartScopeRef} className="chart-interaction-scope chart-container-debug relative flex-1 min-h-0 overflow-hidden">
          <div ref={chartRef} className="chart-gpu absolute inset-0 bg-chart" style={{ zIndex: 1 }} />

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
              candleData={formattedCandlesRef.current}
            />
          </div>
        </div>
      </div>
    );
  }

  // TradingView-style BOTTOM dock (replaces former right-side vertical dock)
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
        indicatorsCount={overlayIndicators.length}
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
        targetSymbol={selectedPair}
        paneLabel={smartPaneLabel}
      />

      <SmcBottomSheet
        open={smcOpen}
        onClose={() => setSmcOpen(false)}
        settings={smcSettings}
        onChange={updateSmcSettings}
        signalCount={smcSignalCount}
        hasEnoughData={smcCandles.length >= 30}
      />

      <AnchoredVwapSheet
        open={avwapOpen}
        onClose={() => setAvwapOpen(false)}
        candles={smcCandles as any}
        anchors={avwap.anchors}
        settings={avwap.settings}
        onAdd={avwap.addAnchor}
        onRemove={avwap.removeAnchor}
        onClearAll={avwap.clearAll}
        onSettingsChange={avwap.updateSettings}
        region={'CRYPTO'}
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




      <IndicatorManagerModal
        open={indicatorModalOpen}
        onClose={() => setIndicatorModalOpen(false)}
        indicators={overlayIndicators}
        onToggle={toggleIndicator}
        onRemove={removeIndicator}
        favorites={favorites}
        recent={recent}
        onAdd={addIndicator}
        onUpdateParams={updateIndicatorParams}
        onToggleFavorite={toggleFavorite}
        templates={templates}
        onSaveTemplate={(name) => saveTemplate(name, overlayIndicators)}
        onApplyTemplate={applyTemplate}
        onDeleteTemplate={removeTemplate}
      />
      <PriceAlertPanel
        alerts={alerts}
        activeAlerts={activeAlerts}
        triggeredAlerts={triggeredAlerts}
        currentSymbol={selectedPair}
        currentPrice={livePriceINR}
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
          overlayIndicators.length > 0
            ? 'bg-primary/10 text-primary border border-primary/20'
            : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'
        }`}
        title="Indicators"
      >
        <BarChart3 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Indicators</span>
        {overlayIndicators.length > 0 && (
          <span className="bg-primary/20 text-primary text-[9px] px-1.5 rounded-full font-semibold">{overlayIndicators.length}</span>
        )}
      </button>
      <IndicatorManagerModal
        open={indicatorModalOpen}
        onClose={() => setIndicatorModalOpen(false)}
        indicators={overlayIndicators}
        onToggle={toggleIndicator}
        onRemove={removeIndicator}
      />
      <PriceAlertPanel
        alerts={alerts}
        activeAlerts={activeAlerts}
        triggeredAlerts={triggeredAlerts}
        currentSymbol={selectedPair}
        currentPrice={livePriceINR}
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
      {/* Header - only shown when NOT in toolbarLeft mode */}
      {!toolbarLeft && (
        <div className="chart-top-toolbar-debug px-2 sm:px-4 py-1.5 sm:py-2 bg-panel-header border-b border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1.5 sm:gap-0">
          <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
            {!toolbarBottom && (
              <select
                value={selectedPair}
                onChange={(e) => setSelectedPair(e.target.value)}
                className="bg-secondary text-foreground text-xs font-mono font-semibold px-2 py-1.5 rounded border border-border focus:outline-none focus:ring-1 focus:ring-primary min-h-[32px]"
              >
                {CRYPTO_PAIRS.map((p) => (
                  <option key={p.symbol} value={p.symbol}>{p.label}</option>
                ))}
              </select>
            )}
            {livePrice > 0 && (
              <span className="font-mono text-xs sm:text-sm font-bold text-foreground">{formatINR(livePriceINR)}</span>
            )}
            {loading && <span className="text-[10px] text-muted-foreground animate-pulse">Loading...</span>}
            {error && <span className="text-[10px] text-loss">{error}</span>}
          </div>
          <div className="flex items-center gap-1 sm:gap-2 w-full sm:w-auto justify-between sm:justify-end">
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
                    overlayIndicators.length > 0
                      ? 'bg-primary/10 text-primary border border-primary/20'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent/30'
                  }`}
                  title="Indicators"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Indicators</span>
                  {overlayIndicators.length > 0 && (
                    <span className="bg-primary/20 text-primary text-[9px] px-1.5 rounded-full font-semibold">{overlayIndicators.length}</span>
                  )}
                </button>
                <IndicatorManagerModal
                  open={indicatorModalOpen}
                  onClose={() => setIndicatorModalOpen(false)}
                  indicators={overlayIndicators}
                  onToggle={toggleIndicator}
                  onRemove={removeIndicator}
                />
                <PriceAlertPanel
                  alerts={alerts}
                  activeAlerts={activeAlerts}
                  triggeredAlerts={triggeredAlerts}
                  currentSymbol={selectedPair}
                  currentPrice={livePriceINR}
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
            <div className="flex gap-0.5 overflow-x-auto scrollbar-thin max-w-[100px] sm:max-w-none flex-shrink-0">
              {INTERVALS.map((i) => (
                <button
                  key={i.value}
                  onClick={() => handleSelectInterval(i.value)}
                  className={`px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-mono rounded transition-colors min-h-[32px] whitespace-nowrap flex-shrink-0 active:scale-95 ${
                    selectedInterval === i.value
                      ? 'bg-primary/20 text-primary font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                >
                  {i.label}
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
                  navigate('/charts', { state: { mode: 'crypto', symbol: selectedPair } });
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

      {/* Loading/error for toolbarLeft mode */}
      {toolbarLeft && (loading || error) && (
        <div className="px-2 py-0.5 flex-shrink-0">
          {loading && <span className="text-[10px] text-primary animate-pulse">Loading...</span>}
          {error && <span className="text-[10px] text-loss">{error}</span>}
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

          <details className="absolute bottom-8 left-2 z-[2] bg-chart/90">
            <summary
              className="flex h-11 w-11 cursor-pointer list-none items-center justify-center [&::-webkit-details-marker]:hidden"
              aria-label="Chart credits"
              title="Chart credits"
            >
              <BrandLogo className="h-7 w-7 rounded-sm" alt="Algo Insight logo" />
            </summary>
            <a
              href="https://www.tradingview.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="block px-2 pb-2 text-[9px] leading-tight text-muted-foreground hover:text-foreground"
              aria-label="TradingView Lightweight Charts, copyright 2025 TradingView, Inc."
            >
              TradingView Lightweight Charts™
              <span className="block">© 2025 TradingView, Inc.</span>
            </a>
          </details>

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
                candleData={formattedCandlesRef.current}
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
