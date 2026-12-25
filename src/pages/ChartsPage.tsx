import { Suspense, useState, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import DesktopLayout from '@/components/DesktopLayout';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import TradingChart from '@/components/TradingChart';
import CryptoChart from '@/components/CryptoChart';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { ChevronDown, Search, Maximize2, Minimize2, RotateCw, X } from 'lucide-react';
import { loadChartType, saveChartType, type ChartType } from '@/lib/chartTypes';
import ExplainChartButton from '@/components/ExplainChartButton';
import ExplainChartChooser from '@/components/ExplainChartChooser';

import { Capacitor } from '@capacitor/core';
import { enterFullscreenStatusBar, exitFullscreenStatusBar } from '@/lib/statusBarHelper';
import { supabase } from '@/integrations/supabase/client';
import { lookupYahooSymbol } from '@/lib/symbolDirectory';
import { chartStockLabel, displayStockSymbol } from '@/lib/displaySymbols';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { lazyWithRetry } from '@/lib/lazyWithRetry';
import AppSkeleton from '@/components/AppSkeleton';

// The replay workspace is as large as this whole page; most visits never open it.
const FnoReplayPage = lazyWithRetry(() => import('@/pages/FnoReplayPage'));

interface MasterStock { symbol: string; name: string; yahoo_symbol: string | null; }
const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianYahooSymbol = (symbol?: string | null) => {
  const yahoo = symbol?.toUpperCase() ?? '';
  return yahoo.endsWith('.NS') || yahoo.endsWith('.BO') || INDIAN_INDICES.includes(yahoo) || yahoo.startsWith('^');
};
const isIndianStockItem = (stock: Pick<MasterStock, 'symbol' | 'yahoo_symbol'>) => {
  const symbol = stock.symbol.toUpperCase();
  return isIndianYahooSymbol(stock.yahoo_symbol) || INDIAN_INDICES.includes(symbol);
};

type ChartMode = 'stocks' | 'crypto';
const CHART_MODE_STORAGE_KEY = 'algo.charts.mode';

const loadPreferredChartMode = (): ChartMode => {
  if (typeof window === 'undefined') return 'stocks';
  return window.localStorage.getItem(CHART_MODE_STORAGE_KEY) === 'crypto' ? 'crypto' : 'stocks';
};

const STOCK_TIMEFRAMES = ['1m','3m','5m','15m','30m','45m','1H','2H','3H','4H','8H','12H','1D','1W','1M','3M','6M','1Y','5Y'];
const CRYPTO_INTERVALS = [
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
  // 5Y uses monthly candles — Binance returns full history with /klines?interval=1M&limit=500.
  // Labelled "5Y" so the user can recognise a multi-year zoomed-out view alongside stocks.
  { label: '5Y',  value: '1M'  },
];

export default function ChartsPage() {
  const [params] = useSearchParams();
  if (params.get('market') === 'fno') return <Suspense fallback={<AppSkeleton />}><FnoReplayPage chartMode /></Suspense>;
  return <SpotChartsPage />;
}

function SpotChartsPage() {
  const location = useLocation();
  const navState = location.state as { mode?: ChartMode; symbol?: string; yahooSymbol?: string; region?: 'IN' | 'US'; timeframe?: string; fullscreen?: boolean } | null;
  const [mode, setMode] = useState<ChartMode>(() => navState?.mode || loadPreferredChartMode());
  const { watchlist, selectedSymbol, setSelectedSymbol, selectedTimeframe, setSelectedTimeframe, marketRegion, setMarketRegion } = useTradingStore(useShallow((s) => ({ watchlist: s.watchlist, selectedSymbol: s.selectedSymbol, setSelectedSymbol: s.setSelectedSymbol, selectedTimeframe: s.selectedTimeframe, setSelectedTimeframe: s.setSelectedTimeframe, marketRegion: s.marketRegion, setMarketRegion: s.setMarketRegion })));
  const { selectedPair, setSelectedPair, selectedInterval, setSelectedInterval } = useCryptoStore(useShallow((s) => ({ selectedPair: s.selectedPair, setSelectedPair: s.setSelectedPair, selectedInterval: s.selectedInterval, setSelectedInterval: s.setSelectedInterval })));
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [masterStocks, setMasterStocks] = useState<MasterStock[]>([]);
  const [mobileNavInset, setMobileNavInset] = useState(0);
  const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  // Multi-chart compare state — persisted so it survives tab navigation away/back.
  const COMPARE_ON_KEY = 'algo.charts.compareOn';
  const [compareOn, setCompareOn] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(COMPARE_ON_KEY) === '1';
  });
  useEffect(() => {
    try { window.localStorage.setItem(COMPARE_ON_KEY, compareOn ? '1' : '0'); } catch {}
  }, [compareOn]);
  
  const [searchTarget, setSearchTarget] = useState<1 | 2>(1);
  const [pane2Symbol, setPane2Symbol] = useState<string>('^BSESN');
  const [pane2Region, setPane2Region] = useState<'IN' | 'US'>('IN');
  const [pane2Timeframe, setPane2Timeframe] = useState<string>('5m');
  const [pane2Pair, setPane2Pair] = useState<string>('ETHUSDT');
  const [pane2Interval, setPane2Interval] = useState<string>('1h');
  const [isPhonePortrait, setIsPhonePortrait] = useState(false);
  const [viewportW, setViewportW] = useState<number>(() => typeof window !== 'undefined' ? window.innerWidth : 1024);
  const SPLIT_RATIO_KEY = 'algo.charts.splitRatio';
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    if (typeof window === 'undefined') return 0.5;
    const v = parseFloat(window.localStorage.getItem(SPLIT_RATIO_KEY) || '');
    return Number.isFinite(v) && v >= 0.2 && v <= 0.8 ? v : 0.5;
  });
  const [chartType, setChartType] = useState<ChartType>(() => loadChartType());
  const handleChartTypeChange = (t: ChartType) => {
    setChartType(t);
    saveChartType(t);
  };
  const { trackFeatureUse } = useGamificationContext();
  useEffect(() => {
    try { window.localStorage.setItem(CHART_MODE_STORAGE_KEY, mode); } catch {}
  }, [mode]);
  useEffect(() => {
    try { window.localStorage.setItem(SPLIT_RATIO_KEY, String(splitRatio)); } catch {}
  }, [splitRatio]);
  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setIsPhonePortrait(w <= 640 && h > w);
      setViewportW(w);
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  // Compare layout mode: stacked in portrait/narrow mobile, fixed adaptive split (768-1100),
  // resizable split with draggable divider (>=1100).
  const compareLayout: 'stacked' | 'fixed' | 'resizable' =
    (isPhonePortrait || viewportW < 768) ? 'stacked'
    : viewportW >= 1100 ? 'resizable'
    : 'fixed';
  // Effective ratio used for rendering. In fixed mode use 0.55 for primary emphasis.
  // In resizable, enforce min chart width of 400px and snap to 30/70/50/70/30.
  const effectiveRatio = (() => {
    if (compareLayout === 'fixed') return 0.55;
    if (compareLayout !== 'resizable') return 0.5;
    const minPx = 400;
    const minR = Math.min(0.5, minPx / Math.max(viewportW, 1));
    const maxR = 1 - minR;
    return Math.min(maxR, Math.max(minR, splitRatio));
  })();
  const dragRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const startDrag = (e: React.PointerEvent) => {
    if (compareLayout !== 'resizable' || !containerRef.current) return;
    e.preventDefault();
    const el = containerRef.current;
    const rect = el.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const x = ev.clientX - rect.left;
      let r = x / rect.width;
      // snap points
      [0.3, 0.5, 0.7].forEach((s) => { if (Math.abs(r - s) < 0.025) r = s; });
      r = Math.max(0.2, Math.min(0.8, r));
      setSplitRatio(r);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Bridge: BottomToolDock dispatches `chart:toggle-compare` to flip split-screen.
  // We mirror current state back via `chart:compare-state` so the dock can
  // highlight the active button.
  useEffect(() => {
    const onToggle = () => setCompareOn((v) => !v);
    window.addEventListener('chart:toggle-compare', onToggle as EventListener);
    return () => window.removeEventListener('chart:toggle-compare', onToggle as EventListener);
  }, []);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('chart:compare-state', { detail: { active: compareOn } }));
  }, [compareOn]);

  // Load full master stock list (NSE + US) when search opens
  useEffect(() => {
    if (!searchOpen || masterStocks.length > 0) return;
    supabase
      .from('watchlist_stocks')
      .select('symbol, name, yahoo_symbol')
      .eq('is_active', true)
      .eq('stock_type', 'stock')
      .order('symbol')
      .then(({ data }) => { if (data) setMasterStocks(data); });
  }, [searchOpen, masterStocks.length]);

  // Toggle fullscreen — hides header, timeframe bar, bottom nav
  const toggleFullscreen = () => {
    setFullscreen((prev) => {
      const next = !prev;
      if (next) {
        document.body.classList.add('charts-fullscreen');
        enterFullscreenStatusBar();
        trackFeatureUse('fullscreen_uses').catch(() => {});
      } else {
        document.body.classList.remove('charts-fullscreen');
        exitFullscreenStatusBar();
        // On Android, if we're still locked to landscape from a prior
        // landscape-enter, unlock back to portrait. Without this the chart
        // container is left at landscape dims but the header/timeframe bar
        // and bottom nav reservations consume the available height, leaving
        // the chart with ~0 px and rendering blank.
        if (isAndroid) {
          (async () => {
            try {
              const { ScreenOrientation } = await import('@capacitor/screen-orientation');
              const cur = await ScreenOrientation.orientation();
              if (cur.type.startsWith('landscape')) {
                await ScreenOrientation.unlock();
                try { await ScreenOrientation.lock({ orientation: 'portrait' }); } catch {}
                // Release lock again so the user can rotate freely afterwards.
                setTimeout(() => { ScreenOrientation.unlock().catch(() => {}); }, 250);
              }
            } catch { /* plugin unavailable — ignore */ }
            // Nudge a resize so lightweight-charts re-measures its container.
            setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
          })();
        } else {
          setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
        }
      }
      return next;
    });
  };

  const toggleLandscape = async () => {
    if (!isAndroid) return;
    try {
      const { ScreenOrientation } = await import('@capacitor/screen-orientation');
      const cur = await ScreenOrientation.orientation();
      if (cur.type.startsWith('landscape')) {
        await ScreenOrientation.unlock();
        // Exit fullscreen too so header/timeframes return.
        setFullscreen(false);
        document.body.classList.remove('charts-fullscreen');
        exitFullscreenStatusBar();
      } else {
        await ScreenOrientation.lock({ orientation: 'landscape' });
        // Enter fullscreen so the chart fills the screen — without this the
        // header + timeframe bar + bottom-nav reservations push the chart
        // off-screen on Android, producing the "black screen" bug.
        setFullscreen(true);
        document.body.classList.add('charts-fullscreen');
        enterFullscreenStatusBar();
      }
    } catch (err) {
      console.warn('[Charts] Orientation failed:', err);
    }
  };

  useEffect(() => {
    if (navState?.symbol) {
      if (navState.mode === 'stocks') {
        setMode('stocks');
        setSelectedSymbol(navState.symbol);
        const nextRegion = navState.region ?? (isIndianYahooSymbol(navState.yahooSymbol || navState.symbol) ? 'IN' : 'US');
        setMarketRegion(nextRegion);
        if (navState.timeframe && STOCK_TIMEFRAMES.includes(navState.timeframe)) setSelectedTimeframe(navState.timeframe);
        if (navState.fullscreen) {
          setFullscreen(true);
          document.body.classList.add('charts-fullscreen');
          enterFullscreenStatusBar();
          trackFeatureUse('fullscreen_uses').catch(() => {});
        }
      }
      else if (navState.mode === 'crypto') {
        setMode('crypto');
        setSelectedPair(navState.symbol);
        if (navState.timeframe) {
          const nextInterval = CRYPTO_INTERVALS.find((i) => i.label === navState.timeframe || i.value === navState.timeframe)?.value;
          if (nextInterval) setSelectedInterval(nextInterval);
        }
      }
    }
  }, [navState, setMarketRegion, setSelectedInterval, setSelectedPair, setSelectedSymbol, setSelectedTimeframe, trackFeatureUse]);

  useEffect(() => {
    if (mode !== 'stocks' || !selectedSymbol) return;
    let cancelled = false;
    // Cached symbol directory — no DB round-trip on every symbol switch.
    lookupYahooSymbol(selectedSymbol)
      .then((yahoo) => {
        if (cancelled || !yahoo) return;
        const resolvedRegion: 'IN' | 'US' = isIndianYahooSymbol(yahoo) ? 'IN' : 'US';
        if (resolvedRegion !== marketRegion) setMarketRegion(resolvedRegion);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [marketRegion, mode, selectedSymbol, setMarketRegion]);

  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('[data-mobile-bottom-nav]');
    if (!nav) {
      setMobileNavInset(0);
      return;
    }

    const update = () => setMobileNavInset(nav.getBoundingClientRect().height);
    update();

    const observer = new ResizeObserver(update);
    observer.observe(nav);
    window.visualViewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);

    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, [fullscreen]);

  // Cleanup body class on unmount
  useEffect(() => {
    return () => {
      document.body.classList.remove('charts-fullscreen');
    };
  }, []);

  // Escape key exits fullscreen — desktop & Android keyboard parity with the
  // floating exit button and the Android back-button handler below.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  // Android hardware-back exits fullscreen first (before navigating away).
  // Uses a high-priority Capacitor backButton listener so it runs before
  // BackButtonExitGuard's root listener.
  useEffect(() => {
    if (!fullscreen) return;
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    let handle: { remove: () => void } | undefined;
    (async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        handle = await CapApp.addListener('backButton', () => {
          toggleFullscreen();
        });
      } catch { /* plugin unavailable — ignore */ }
    })();
    return () => { try { handle?.remove(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  // Suffix display: NIFTY 50 stays bare, US stocks bare, Indian get .NS
  const currentSymbolDisplay = (() => {
    if (mode !== 'stocks') return CRYPTO_PAIRS.find((p) => p.symbol === selectedPair)?.label || selectedPair;
    return chartStockLabel(selectedSymbol, marketRegion);
  })();
  const currentSymbol = currentSymbolDisplay;

  // Search the master DB list (NSE + US tickers). Crypto uses local pairs.
  const q = searchQuery.toLowerCase().trim();
  const usMarketEnabled = useFeatureEnabled('us_market_enabled', false);
  const cryptoEnabled = useFeatureEnabled('crypto_enabled', true);
  const filteredStocks = (q
    ? masterStocks.filter(s => s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
    : masterStocks
  ).filter(s => usMarketEnabled || isIndianStockItem(s)).slice(0, 60);
  const filteredCrypto = cryptoEnabled
    ? CRYPTO_PAIRS.filter((p) => p.label.toLowerCase().includes(q) || p.symbol.toLowerCase().includes(q))
    : [];

  // If US Market gets disabled while a US symbol is selected, fall back to NIFTY 50.
  useEffect(() => {
    if (mode !== 'stocks' || usMarketEnabled) return;
    if (marketRegion === 'US') {
      setMarketRegion('IN');
      setSelectedSymbol('^NSEI');
    }
  }, [usMarketEnabled, mode, marketRegion, setMarketRegion, setSelectedSymbol]);

  useEffect(() => {
    if (!cryptoEnabled && mode === 'crypto') {
      setMode('stocks');
      setSearchQuery('');
    }
  }, [cryptoEnabled, mode]);

  // Active timeframe + setter (depends on mode)
  const timeframes = mode === 'stocks' ? STOCK_TIMEFRAMES : CRYPTO_INTERVALS.map((i) => i.label);
  const activeTf = mode === 'stocks' ? selectedTimeframe : (CRYPTO_INTERVALS.find((i) => i.value === selectedInterval)?.label ?? selectedInterval);
  const setTf = (label: string) => {
    if (label !== activeTf) trackFeatureUse('timeframe_changes').catch(() => {});
    if (mode === 'stocks') setSelectedTimeframe(label);
    else {
      const item = CRYPTO_INTERVALS.find((i) => i.label === label);
      if (item) setSelectedInterval(item.value);
    }
  };

  const renderComparePaneHeader = (pane: 1 | 2) => {
    const paneTimeframes = mode === 'stocks' ? STOCK_TIMEFRAMES : CRYPTO_INTERVALS.map((i) => i.label);
    const paneLabel = pane === 1
      ? currentSymbolDisplay
      : mode === 'stocks'
        ? chartStockLabel(pane2Symbol, pane2Region)
        : (CRYPTO_PAIRS.find((p) => p.symbol === pane2Pair)?.label || pane2Pair);
    const activePaneTf = pane === 1
      ? activeTf
      : mode === 'stocks'
        ? pane2Timeframe
        : (CRYPTO_INTERVALS.find((i) => i.value === pane2Interval)?.label ?? pane2Interval);
    const setPaneTf = (tf: string) => {
      if (pane === 1) return setTf(tf);
      if (mode === 'stocks') setPane2Timeframe(tf);
      else {
        const item = CRYPTO_INTERVALS.find((i) => i.label === tf);
        if (item) setPane2Interval(item.value);
      }
    };

    return (
      <div
        className="h-10 flex-shrink-0 flex items-center gap-1.5 px-2 border-b"
        style={{ background: 'hsl(var(--panel-header))', borderColor: 'hsl(var(--border-color))' }}
      >
        <button
          onClick={() => { setSearchTarget(pane); setSearchOpen(true); }}
          className="flex items-center gap-1 px-2 h-7 rounded-md transition-colors active:scale-95 flex-shrink-0"
          style={{
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          <span className="text-xs font-bold text-foreground truncate max-w-[120px]">
            {paneLabel}
          </span>
          <ChevronDown className="w-3 h-3 text-muted-foreground/70" />
        </button>
        <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto scrollbar-thin">
          {paneTimeframes.map((tf) => {
            const active = activePaneTf === tf;
            return (
              <button
                key={`${pane}-${tf}`}
                onClick={() => setPaneTf(tf)}
                className={`flex-shrink-0 px-2 h-6 rounded text-[10px] font-semibold whitespace-nowrap ${
                  active ? 'text-white' : 'text-muted-foreground/70 hover:text-foreground hover:bg-white/5'
                }`}
                style={active ? { background: 'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(205 78% 47%) 100%)' } : undefined}
              >
                {tf}
              </button>
            );
          })}
        </div>
        {pane === 2 && (
          <button
            onClick={() => setCompareOn(false)}
            className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground/80 hover:text-foreground active:scale-90 flex-shrink-0"
            style={{ background: 'hsl(var(--card-bg))', border: '1px solid hsl(var(--border-color))' }}
            title="Close compare pane"
            aria-label="Close compare pane"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  // Detect landscape on small screens (phone) so we can collapse padding for tool dock visibility
  const [isLandscapeSmall, setIsLandscapeSmall] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const update = () => {
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      setIsLandscapeSmall(width > height && height <= 560);
    };
    update();
    mq.addEventListener('change', update);
    window.visualViewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  // Measure the floating MobileBottomNav so the in-chart dock isn't hidden
  // behind it. Without this padding, the dock lives at the very bottom of
  // the 100dvh container and gets covered by the fixed nav pill.
  const [bottomNavReserve, setBottomNavReserve] = useState(0);
  useEffect(() => {
    if (fullscreen) { setBottomNavReserve(0); return; }
    const measure = () => {
      const nav = document.querySelector('[data-mobile-bottom-nav]') as HTMLElement | null;
      if (!nav) { setBottomNavReserve(0); return; }
      const r = nav.getBoundingClientRect();
      const vh = window.visualViewport?.height ?? window.innerHeight;
      // distance from nav top to viewport bottom = space the nav (incl. its
      // own safe-area padding) occupies.
      setBottomNavReserve(Math.max(0, Math.round(vh - r.top)));
    };
    // A live chart changes the page constantly: measure once per burst of changes, and again when the bar stops moving.
    let pending = 0;
    const schedule = () => { if (!pending) pending = window.setTimeout(() => { pending = 0; measure(); }, 150); };
    measure();
    const ro = new ResizeObserver(schedule);
    const nav = document.querySelector('[data-mobile-bottom-nav]') as HTMLElement | null;
    if (nav) ro.observe(nav);
    document.addEventListener('transitionend', schedule, true);
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.visualViewport?.addEventListener('resize', measure);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(pending);
      ro.disconnect(); mo.disconnect();
      document.removeEventListener('transitionend', schedule, true);
      window.visualViewport?.removeEventListener('resize', measure);
      window.removeEventListener('resize', measure);
    };
  }, [fullscreen]);

  const safeTopInset = 'var(--app-safe-area-inset-top, env(safe-area-inset-top, 0px))';
  const safeRightInset = 'var(--app-safe-area-inset-right, env(safe-area-inset-right, 0px))';
  const safeLeftInset = 'var(--app-safe-area-inset-left, env(safe-area-inset-left, 0px))';

  return (
    <DesktopLayout>
    <h1 className="sr-only">Charts</h1>
    <div
      className="chart-safe-boundary-debug flex flex-col h-[100dvh] overflow-hidden"
      style={{
        boxSizing: 'border-box',
        overscrollBehavior: 'contain',
        paddingTop: fullscreen && isLandscapeSmall ? safeTopInset : (!fullscreen ? safeTopInset : 0),
        // Reserve room for the floating MobileBottomNav so the in-chart
        // bottom tool dock stays visible above it. In fullscreen the nav
        // is hidden, so no reservation needed.
        paddingBottom: bottomNavReserve,
        background: 'hsl(var(--background))',
      }}
    >
      {/* TOP HEADER — 56px, solid dark, NOT floating */}
      {!fullscreen && (
        <div
          className={`${isLandscapeSmall ? 'h-11' : 'h-14'} chart-top-toolbar-debug flex-shrink-0 flex items-center justify-between px-3 ${searchOpen ? 'z-[190]' : 'z-20'} relative border-b`}
          style={{
            background: 'hsl(var(--panel-header))',
            borderColor: 'hsl(var(--border-color))',
            paddingLeft: `calc(0.75rem + ${safeLeftInset})`,
            paddingRight: `calc(0.75rem + ${safeRightInset})`,
          }}
        >
          {/* LEFT: Symbol + dropdown — hidden in side-by-side compare (pane headers own it) */}
          <div className="relative flex items-center h-full">
            {!(compareOn && compareLayout !== 'stacked') && (
              <button
                onClick={() => { setSearchTarget(1); setSearchOpen(!searchOpen); }}
                className="flex items-center gap-1.5 px-2.5 h-9 rounded-lg transition-colors active:scale-95"
                style={{
                  background: searchOpen ? 'rgba(94, 234, 212, 0.08)' : 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.06)',
                  fontFamily: '"Inter", -apple-system, system-ui, sans-serif',
                }}
              >
                <span className="text-sm font-bold text-foreground truncate max-w-[180px] tracking-tight">
                  {currentSymbol}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-muted-foreground/70 flex-shrink-0 transition-transform duration-200 ${searchOpen ? 'rotate-180' : ''}`}
                />
              </button>
            )}

            {/* Dropdown */}
            {searchOpen && (
              <div className="absolute top-full left-0 z-[200] w-72 glass-card-strong rounded-xl mt-1 overflow-hidden animate-fade-slide-up">
                <div className="flex items-center gap-2 px-3 py-3 border-b border-border/20">
                  <Search className="w-3.5 h-3.5 text-muted-foreground/60" />
                  <input aria-label="Search symbol"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search symbol..."
                    className="bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 outline-none flex-1 font-sans"
                  />
                </div>
                <div className="flex border-b border-border/15 px-1 pt-1">
                  <Button asChild variant="ghost" className="min-h-11 flex-1 rounded-none text-[11px]"><Link to="/charts?market=fno&kind=futures">F&O</Link></Button>
                  <button
                    onClick={() => setMode('stocks')}
                    className={`flex-1 px-3 py-2 text-[11px] font-semibold rounded-t-lg transition-all ${
                      mode === 'stocks' ? 'text-primary bg-primary/8 border-b-2 border-primary' : 'text-muted-foreground/60 hover:text-foreground/70'
                    }`}
                  >
                    Stocks
                  </button>
                  {cryptoEnabled && (
                    <button
                      onClick={() => setMode('crypto')}
                      className={`flex-1 px-3 py-2 text-[11px] font-semibold rounded-t-lg transition-all ${
                        mode === 'crypto' ? 'text-primary bg-primary/8 border-b-2 border-primary' : 'text-muted-foreground/60 hover:text-foreground/70'
                      }`}
                    >
                      Crypto
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto scrollbar-thin py-1">
                  {mode === 'stocks' ? (
                    filteredStocks.length > 0 ? (
                      filteredStocks.map((item) => {
                        const isIndian = isIndianStockItem(item);
                        return (
                          <button
                            key={item.symbol}
                            onClick={() => {
                              if (searchTarget === 2) {
                                setPane2Region(isIndian ? 'IN' : 'US');
                                setPane2Symbol(item.symbol);
                              } else {
                                // Auto-switch market region so chart fetches with the right mapping
                                setMarketRegion(isIndian ? 'IN' : 'US');
                                setSelectedSymbol(item.symbol);
                              }
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className={`w-full text-left px-3 py-2.5 text-xs hover:bg-accent/20 transition-colors flex items-center justify-between gap-2 ${
                              selectedSymbol === item.symbol ? 'text-primary bg-primary/5' : 'text-foreground'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-sans font-semibold truncate">{displayStockSymbol(item.symbol)}</div>
                              <div className="text-[10px] text-muted-foreground/60 truncate">{item.name}</div>
                            </div>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold flex-shrink-0 ${
                              isIndian ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
                            }`}>
                              {isIndian ? '🇮🇳 NSE' : '🇺🇸 US'}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <div className="px-3 py-6 text-[11px] text-muted-foreground/40 text-center">
                        {q ? 'No results' : 'Loading symbols…'}
                      </div>
                    )
                  ) : (
                    filteredCrypto.map((p) => (
                      <button
                        key={p.symbol}
                        onClick={() => {
                          if (searchTarget === 2) setPane2Pair(p.symbol);
                          else setSelectedPair(p.symbol);
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className={`w-full text-left px-3 py-3 text-xs hover:bg-accent/20 transition-colors font-sans font-semibold ${
                          selectedPair === p.symbol ? 'text-primary bg-primary/5' : 'text-foreground'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Explain/Compare + Smart + Fullscreen + Split + Landscape */}
          <div className="flex items-center gap-1.5">
            {compareOn ? (
              <ExplainChartChooser
                pane1={{
                  symbol: mode === 'stocks' ? selectedSymbol : selectedPair,
                  mode,
                  timeframe: mode === 'stocks' ? selectedTimeframe : selectedInterval,
                }}
                pane2={{
                  symbol: mode === 'stocks' ? pane2Symbol : pane2Pair,
                  mode,
                  timeframe: mode === 'stocks' ? pane2Timeframe : pane2Interval,
                }}
              />
            ) : (
              <ExplainChartButton
                symbol={mode === 'stocks' ? selectedSymbol : selectedPair}
                mode={mode}
                timeframe={mode === 'stocks' ? selectedTimeframe : selectedInterval}
                compact
              />
            )}
            {/* Smart tools button removed — now lives in the bottom toolbar dock. */}
            <button
              onClick={toggleFullscreen}
              className="w-9 h-9 rounded-xl flex items-center justify-center transition-all active:scale-90"
              style={{
                background: fullscreen ? 'hsl(var(--primary) / 0.18)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${fullscreen ? 'hsl(var(--primary) / 0.45)' : 'rgba(255,255,255,0.08)'}`,
                color: fullscreen ? 'hsl(var(--primary))' : 'hsl(var(--foreground))',
              }}
              title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              aria-label="Toggle fullscreen"
            >
              {fullscreen ? <Minimize2 className="w-4 h-4" strokeWidth={2.2} /> : <Maximize2 className="w-4 h-4" strokeWidth={2.2} />}
            </button>
            {/* Split-screen toggle moved to bottom toolbar dock. */}
            {isAndroid && (
              <button
                onClick={toggleLandscape}
                className="relative w-9 h-9 rounded-xl flex items-center justify-center text-foreground transition-all active:scale-90 group overflow-hidden"
                style={{
                  background: 'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(190 95% 55% / 0.12) 50%, hsl(260 80% 65% / 0.14) 100%)',
                  border: '1px solid hsl(var(--primary) / 0.28)',
                  backdropFilter: 'blur(16px) saturate(160%)',
                  WebkitBackdropFilter: 'blur(16px) saturate(160%)',
                  boxShadow: '0 4px 16px -4px hsl(var(--primary) / 0.35), inset 0 1px 0 hsl(0 0% 100% / 0.08)',
                }}
                title="Rotate to landscape"
                aria-label="Toggle landscape orientation"
              >
                {/* Shimmer sweep on tap */}
                <span
                  className="absolute inset-0 opacity-0 group-active:opacity-100 transition-opacity duration-300 pointer-events-none"
                  style={{
                    background: 'linear-gradient(120deg, transparent 30%, hsl(0 0% 100% / 0.18) 50%, transparent 70%)',
                  }}
                />
                <RotateCw className="relative w-4 h-4 text-primary drop-shadow-[0_0_6px_hsl(var(--primary)/0.6)]" strokeWidth={2.4} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* TIMEFRAME BAR — 44px, docked directly below header.
          Hidden only in landscape fullscreen (immersive). In portrait fullscreen
          we keep it visible so users can still switch timeframes. */}
      {!(fullscreen && isLandscapeSmall) && !(compareOn && compareLayout !== 'stacked') && (
        <div
          className={`${isLandscapeSmall ? 'h-9' : 'h-11'} chart-top-toolbar-debug flex-shrink-0 flex items-center px-2 gap-1 z-10 border-b overflow-x-auto scrollbar-thin`}
          style={{
            background: 'hsl(var(--background))',
            borderColor: 'rgba(255,255,255,0.05)',
            paddingLeft: `calc(0.5rem + ${safeLeftInset})`,
            paddingRight: `calc(0.5rem + ${safeRightInset})`,
            ...(fullscreen && !isLandscapeSmall ? { paddingTop: safeTopInset, height: `calc(${isLandscapeSmall ? '2.25rem' : '2.75rem'} + ${safeTopInset})` } : null),
          }}
        >
          {timeframes.map((tf) => {
            const active = activeTf === tf;
            return (
              <button
                key={tf}
                onClick={() => setTf(tf)}
                className={`flex-shrink-0 px-3 h-7 rounded-md text-[11px] font-semibold transition-colors active:scale-95 whitespace-nowrap ${
                  active ? 'text-white' : 'text-muted-foreground/70 hover:text-foreground hover:bg-white/5'
                }`}
                style={
                  active
                    ? {
                        background: 'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(205 78% 47%) 100%)',
                        fontFamily: '"Inter", -apple-system, system-ui, sans-serif',
                      }
                    : { fontFamily: '"Inter", -apple-system, system-ui, sans-serif' }
                }
              >
                {tf}
              </button>
            );
          })}
          {/* Chart-type lives in the bottom toolbar; fullscreen moved to header. */}
        </div>
      )}

      {/* CHART AREA — fills remaining space. The chart component renders its
          toolbar after the time axis in normal flow, then this page reserves
          the measured mobile nav height so the dock is never covered. */}
      <div
        className="chart-container-debug flex-1 min-h-0 overflow-hidden relative flex flex-col"
        style={{
          overscrollBehavior: 'none',
          paddingBottom: 0,
        }}
      >
        <div
          ref={containerRef}
          className={`flex-1 w-full min-w-0 min-h-0 relative flex ${
            compareOn && compareLayout !== 'stacked' ? 'flex-row' : 'flex-col'
          }`}
          style={{ touchAction: 'none' }}
        >
          {/* Pane 1 (controlled by global header + timeframe bar) */}
          <div
            className={`relative min-w-0 min-h-0 ${compareOn ? 'overflow-hidden flex flex-col' : 'flex-1'}`}
            style={
              compareOn && compareLayout !== 'stacked'
                ? { flex: `${effectiveRatio} 1 0`, minWidth: 0 }
                : compareOn ? { flex: '1 1 0', minWidth: 0, minHeight: 0 } : undefined
            }
          >
            {compareOn && compareLayout !== 'stacked' && renderComparePaneHeader(1)}
            <div className={compareOn ? 'flex-1 min-h-0 relative' : 'h-full'}>
              {mode === 'stocks'
                ? <TradingChart toolbarLeft chartType={chartType} onChartTypeChange={handleChartTypeChange} smartPaneLabel={compareOn ? 'Main chart' : undefined} />
                : <CryptoChart toolbarLeft chartType={chartType} onChartTypeChange={handleChartTypeChange} smartPaneLabel={compareOn ? 'Main chart' : undefined} />}
            </div>
          </div>

          {/* Draggable divider — only in resizable split mode */}
          {compareOn && compareLayout === 'resizable' && (
            <div
              ref={dragRef}
              onPointerDown={startDrag}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize compare panes"
              className="relative flex-shrink-0 w-1.5 cursor-col-resize group flex items-center justify-center"
              style={{ background: 'hsl(var(--border-color))', touchAction: 'none' }}
            >
              <div
                className="absolute inset-y-0 -left-1 -right-1 group-hover:bg-primary/10 group-active:bg-primary/20 transition-colors"
              />
              <div
                className="w-0.5 h-8 rounded-full opacity-60 group-hover:opacity-100"
                style={{ background: 'hsl(var(--foreground) / 0.4)' }}
              />
            </div>
          )}

          {/* Pane 2 — only when compare on */}
          {compareOn && (
            <div
              className={`relative min-w-0 min-h-0 overflow-hidden flex flex-col ${
                compareLayout === 'stacked' ? 'border-t' : compareLayout === 'fixed' ? 'border-l' : ''
              }`}
              style={
                compareLayout !== 'stacked'
                  ? { flex: `${1 - effectiveRatio} 1 0`, minWidth: 0, borderColor: 'hsl(var(--border-color))' }
                  : { flex: '1 1 0', minWidth: 0, minHeight: 0 }
              }
            >
              {renderComparePaneHeader(2)}
              <div className="flex-1 min-h-0 relative">
                {mode === 'stocks' ? (
                  <TradingChart
                    toolbarLeft
                    symbolOverride={pane2Symbol}
                    timeframeOverride={pane2Timeframe}
                    marketRegionOverride={pane2Region}
                    onTimeframeChange={setPane2Timeframe}
                    chartType={chartType}
                    onChartTypeChange={handleChartTypeChange}
                    smartTarget="pane2"
                    smartPaneLabel="Compare pane"
                  />
                ) : (
                  <CryptoChart
                    toolbarLeft
                    pairOverride={pane2Pair}
                    intervalOverride={pane2Interval}
                    onIntervalChange={setPane2Interval}
                    chartType={chartType}
                    onChartTypeChange={handleChartTypeChange}
                    smartTarget="pane2"
                    smartPaneLabel="Compare pane"
                  />
                )}
              </div>
            </div>
          )}
        </div>


        {/* Floating fullscreen exit — visible in EITHER portrait or landscape
            fullscreen so users always have an obvious exit affordance.
            Previously this was only rendered in landscape, leaving portrait
            fullscreen with no visible escape. */}
        {fullscreen && (
          <button
            onClick={toggleFullscreen}
            className="fixed z-[210] w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-90 shadow-lg"
            style={{
              top: `calc(${safeTopInset} + 0.75rem)`,
              right: `calc(${safeRightInset} + 0.75rem)`,
              background: 'hsl(var(--card-bg) / 0.92)',
              border: '1px solid hsl(var(--border-color))',
              color: 'hsl(var(--foreground))',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              boxShadow: '0 4px 14px -2px rgba(0,0,0,0.4)',
            }}
            title="Exit Fullscreen"
            aria-label="Exit fullscreen"
          >
            <Minimize2 className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Search overlay close */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[150] bg-foreground/10"
          onClick={() => {
            setSearchOpen(false);
            setSearchQuery('');
          }}
        />
      )}

    </div>
    </DesktopLayout>
  );
}
