import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { setSplashFinished } from '@/lib/adLifecycle';
import { Capacitor } from '@capacitor/core';
import { SplashScreen as CapSplashScreen } from '@capacitor/splash-screen';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import BrandLogo from '@/components/BrandLogo';


const SESSION_KEY = 'algoinsight_splash_shown_v3';
const MIN_VISIBLE_MS = 900;
// Generous safety cap — we'd rather hold the branded splash a bit longer than
// flash a half-loaded dashboard at the user.
const MAX_VISIBLE_MS = 7000;

// Brand palette per theme. Sourced from index.css design tokens.
const PALETTES = {
  dark: {
    bg: '#000000',
    surface: 'rgba(255,255,255,0.04)',
    grid: 'rgba(255,255,255,0.06)',
    teal: '#2DD4BF',
    tealDeep: '#14B8A6',
    tealHaloA: 'rgba(45,212,191,0.40)',
    tealHaloB: 'rgba(45,212,191,0.08)',
    tileBg: 'linear-gradient(135deg, rgba(45,212,191,0.22), rgba(20,184,166,0.10))',
    tileBorder: 'rgba(45,212,191,0.30)',
    title: '#FFFFFF',
    subtitle: 'rgba(255,255,255,0.45)',
    caption: 'rgba(255,255,255,0.40)',
    progressTrack: 'rgba(255,255,255,0.08)',
    gain: '#22C55E',
    loss: '#EF4444',
    bgGradient:
      '#000000',
  },
  light: {
    bg: '#F4F7FB',
    surface: 'rgba(15,23,42,0.04)',
    grid: 'rgba(15,23,42,0.06)',
    teal: '#14B8A6',
    tealDeep: '#0D9488',
    tealHaloA: 'rgba(20,184,166,0.30)',
    tealHaloB: 'rgba(20,184,166,0.06)',
    tileBg: 'linear-gradient(135deg, rgba(20,184,166,0.18), rgba(45,212,191,0.08))',
    tileBorder: 'rgba(20,184,166,0.35)',
    title: '#0F172A',
    subtitle: 'rgba(15,23,42,0.55)',
    caption: 'rgba(15,23,42,0.50)',
    progressTrack: 'rgba(15,23,42,0.08)',
    gain: '#16A34A',
    loss: '#DC2626',
    bgGradient:
      'radial-gradient(circle at 50% 35%, rgba(20,184,166,0.20) 0%, rgba(20,184,166,0) 55%),' +
      'radial-gradient(circle at 50% 78%, rgba(45,212,191,0.10) 0%, rgba(45,212,191,0) 60%),' +
      '#F4F7FB',
  },
} as const;

type Mode = keyof typeof PALETTES;
function readThemeMode(): Mode {
  try {
    const stored = localStorage.getItem('algoinsight-theme'); // 'light' | 'dark' | 'system' | null
    if (stored === 'dark') return 'dark';
    if (stored === 'light') return 'light';
    // No explicit pref (or 'system') — follow the OS, matching MainActivity's
    // explicit runtime launch-theme resolver.
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  } catch {
    return 'light';
  }
}

/**
 * Premium animated splash overlay. Branded to match Algo Insight:
 * deep-navy glassmorphism + teal-cyan primary, animated candlesticks and a
 * sweeping price line, neon glow, fintech progress strip. Uses transform/opacity
 * only so it stays 60fps on low-end Android.
 *
 * The Android native splash uses a transparent icon on a solid brand bg, so
 * when this overlay mounts the user just sees a single brand-colored surface
 * morph into the full branded animation — no logo flash, no jump.
 */
export default function SplashOverlay() {
  const { loading, user } = useAuth();
  // Splash + preload pipeline is a NATIVE-only experience. On the web build
  // the boot is already fast (no Chromium cold start to bridge), and the
  // eager asset/route preload was occasionally hanging behind a stuck font
  // or network resource — pinning the splash indefinitely. Skip it entirely.
  const isNative = typeof window !== 'undefined' && Capacitor.isNativePlatform();
  const [show, setShow] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (!isNative) return false;
    return !sessionStorage.getItem(SESSION_KEY);
  });
  // Start where the inline boot-splash progress bar left off (~62%) so the
  // loading bar feels already-in-motion — no reset when React takes over.
  const [progress, setProgress] = useState(62);
  const [mountedAt] = useState(() => Date.now());
  const [mode] = useState<Mode>(() => readThemeMode());
  const C = PALETTES[mode];

  // Seamless boot: hold the splash until EVERYTHING the landing UI needs is
  // warm — logos decoded, fonts ready, landing route chunks fetched. Then we
  // drop the curtain to a fully-rendered dashboard, never to a loading state.
  const [assetsReady, setAssetsReady] = useState(false);

  // Banners are only ever allowed once the splash is completely gone.
  useEffect(() => {
    if (!show) setSplashFinished(true);
  }, [show]);

  useEffect(() => {
    // Web build: nothing to bridge — mark assets ready immediately so any
    // legacy dismiss path that still depends on this flag resolves.
    if (!isNative) { setAssetsReady(true); return; }
    let cancelled = false;

    const preload = async () => {
      const tasks: Promise<unknown>[] = [];

      // Wait for web fonts so wordmarks/numbers don't FOUT after dismiss.
      if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
        tasks.push((document as any).fonts.ready.catch(() => {}));
      }

      // COLD-START SAFETY: On low-RAM Android, parallel-importing 20+ route
      // chunks while AdMob/Billing/StatusBar plugins are still initialising
      // overwhelms the WebView renderer and the OS kills the process right
      // after splash ("crashes on first few opens, then stabilises once the
      // chunks are in the HTTP cache"). Eagerly warm ONLY what the very first
      // screen the user sees needs — everything else is warmed lazily after
      // first paint via the idle warmup below.
      tasks.push(
        import('@/components/AppSkeleton').catch(() => {}),
        import('@/pages/Index').catch(() => {}),
      );

      // Cap the preload pipeline so a single hung asset can't pin the splash
      // — the MAX_VISIBLE_MS safety net is still in play below.
      const timeout = new Promise<void>((r) => setTimeout(r, 2500));
      await Promise.race([Promise.allSettled(tasks), timeout]);
      if (!cancelled) setAssetsReady(true);
    };

    preload();

    // After-dismiss idle warmup: trickle the remaining route chunks into the
    // chunk cache one at a time, only when the main thread is idle. This keeps
    // the cold-start memory peak low (fixes the first-few-opens crash) while
    // still making subsequent navigation feel instant.
    const idleWarmup = () => {
      const chunks: Array<() => Promise<unknown>> = [
        () => import('@/pages/Portfolio'),
        () => import('@/pages/CryptoPage'),
        () => import('@/pages/ChartsPage'),
        () => import('@/pages/StockDetailPage'),
        () => import('@/pages/StockListPage'),
        () => import('@/pages/CryptoDetailPage'),
        () => import('@/pages/CryptoListPage'),
        () => import('@/pages/BacktestPage'),
        () => import('@/pages/SipPage'),
        () => import('@/pages/ProfilePage'),
        () => import('@/pages/CreditsPage'),
        () => import('@/pages/PortfolioPerformancePage'),
        () => import('@/pages/StockPerformancePage'),
        () => import('@/pages/CryptoPerformancePage'),
        () => import('@/pages/DisclaimerPage'),
        () => import('@/pages/PrivacyPolicy'),
        () => import('@/pages/TermsOfService'),
        () => import('@/pages/NotFound'),
      ];
      const ric: (cb: () => void, opts?: { timeout: number }) => number =
        (window as any).requestIdleCallback ||
        ((cb: () => void) => window.setTimeout(cb, 600));
      let i = 0;
      const step = () => {
        if (cancelled || i >= chunks.length) return;
        chunks[i++]().catch(() => {}).finally(() => ric(step, { timeout: 1500 }));
      };
      // Wait 1.5s after splash dismiss before starting — lets the dashboard
      // settle and the GC reclaim splash-overlay memory first.
      window.setTimeout(() => ric(step, { timeout: 2000 }), 1500);
    };
    idleWarmup();

    return () => {
      cancelled = true;
    };
  }, []);

  // Pre-warm the user's watchlist + live prices BEFORE the home page renders.
  // Splash dismiss is GATED on this so the dashboard never paints stale cached
  // values then flicker to fresh ones. If no user is signed in, mark ready
  // immediately so the auth screen isn't held behind a data preload it
  // doesn't need.
  const pricesPrefetched = useRef(false);
  const [pricesReady, setPricesReady] = useState(false);
  useEffect(() => {
    if (!isNative) { setPricesReady(true); return; }
    if (loading) return;
    if (pricesPrefetched.current) return;
    pricesPrefetched.current = true;
    if (!user) { setPricesReady(true); return; }
    let cancelled = false;

    // Hard ceiling — never hold the splash for prices longer than 3.5s even
    // on a slow network. The dashboard's own refresh loop will fill the gap.
    const ceiling = window.setTimeout(() => {
      if (!cancelled) setPricesReady(true);
    }, 3500);

    (async () => {
      try {
        const store = useTradingStore.getState();
        if (!store.watchlistLoaded) {
          await store.loadUserWatchlist();
        }
        const watchlist = useTradingStore.getState().watchlist;
        if (!watchlist.length) { if (!cancelled) setPricesReady(true); return; }

        // Fetch in parallel batches of 5 — same shape as the live Watchlist
        // refresh loop, so we hit the same Yahoo edge function cache.
        for (let i = 0; i < watchlist.length; i += 5) {
          if (cancelled) return;
          const batch = watchlist.slice(i, i + 5);
          await Promise.allSettled(
            batch.map(async (item) => {
              try {
                const data = await fetchYahooFinanceData(item.symbol, '1D');
                if (data?.regularMarketPrice) {
                  useTradingStore.getState().updatePrice(
                    item.symbol,
                    data.regularMarketPrice,
                    data.previousClose || data.regularMarketPrice
                  );
                }
              } catch {
                /* silent — Watchlist will retry on mount */
              }
            })
          );
        }
      } catch (e) {
        console.warn('Watchlist price prefetch failed:', e);
      } finally {
        if (!cancelled) setPricesReady(true);
      }
    })();

    return () => { cancelled = true; window.clearTimeout(ceiling); };
  }, [loading, user, isNative]);

  // Release the native solid-colour shield only after the React splash has
  // painted. Waiting for two frames prevents native auto-hide from briefly
  // exposing the inline boot logo before the matching React surface is ready.
  const hideDone = useRef(false);
  useEffect(() => {
    if (hideDone.current) return;
    hideDone.current = true;
    if (!Capacitor.isNativePlatform()) return;

    const firstFrame = requestAnimationFrame(() => {
      const secondFrame = requestAnimationFrame(() => {
        CapSplashScreen.hide({ fadeOutDuration: 250 }).catch((e) =>
          console.error('Splash hide failed:', e)
        );
      });
      (window as any).__nativeSplashSecondFrame = secondFrame;
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame((window as any).__nativeSplashSecondFrame || 0);
    };
  }, []);

  // Tear down the inline #boot-splash AFTER React has painted its first frame
  // of the animated overlay. Double-rAF guarantees the overlay is on screen
  // before we fade the boot layer — no flash of native dark frame between them.
  useEffect(() => {
    const boot = document.getElementById('boot-splash');
    if (!boot) return;
    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => {
        boot.classList.add('hide');
        window.setTimeout(() => boot.remove(), 420);
      });
      (window as any).__bs_r2 = r2;
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame((window as any).__bs_r2 || 0);
    };
  }, []);

  // Smooth eased fake-progress — creeps to 90% while we preload, then jumps to
  // 100% when everything is ready. The bar is a true progress signal, not fake.
  useEffect(() => {
    if (!show) return;
    const ceiling = assetsReady && !loading && pricesReady ? 99 : 90;
    const id = setInterval(() => {
      setProgress((p) => (p < ceiling ? p + (ceiling - p) * 0.08 : p));
    }, 90);
    return () => clearInterval(id);
  }, [show, assetsReady, loading]);

  // Dismiss only once auth + asset preload BOTH resolve (plus min visible).
  // Hard max-timeout safety net guarantees we never trap the user on splash.
  useEffect(() => {
    if (!show) return;
    const elapsed = Date.now() - mountedAt;
    let dismissTimer: number | undefined;
    if (!loading && assetsReady && pricesReady) {
      const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);
      dismissTimer = window.setTimeout(() => {
        setProgress(100);
        sessionStorage.setItem(SESSION_KEY, '1');
        window.setTimeout(() => setShow(false), 220);
      }, remaining);
    }
    const safety = window.setTimeout(() => {
      sessionStorage.setItem(SESSION_KEY, '1');
      setShow(false);
    }, Math.max(MAX_VISIBLE_MS - elapsed, 800));
    return () => {
      if (dismissTimer) clearTimeout(dismissTimer);
      clearTimeout(safety);
    };
  }, [loading, assetsReady, pricesReady, mountedAt, show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="fixed inset-0 z-[2147483647] flex flex-col items-center justify-center overflow-hidden"
          style={{
            background: C.bgGradient,
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          {/* Subtle grid backdrop — TradingView vibe. Pure CSS, zero JS cost. */}
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none opacity-[0.18]"
            style={{
              backgroundImage:
                `linear-gradient(${C.grid} 1px, transparent 1px),` +
                `linear-gradient(90deg, ${C.grid} 1px, transparent 1px)`,
              backgroundSize: '40px 40px',
              maskImage: 'radial-gradient(ellipse at center, #000 30%, transparent 75%)',
              WebkitMaskImage: 'radial-gradient(ellipse at center, #000 30%, transparent 75%)',
            }}
          />

          {/* Animated candlestick + price line band */}
          <svg
            className="absolute inset-x-0 w-full pointer-events-none"
            style={{ top: '58%', height: '160px' }}
            viewBox="0 0 400 120"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="ai-line" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor={C.teal} stopOpacity="0" />
                <stop offset="50%" stopColor={C.teal} stopOpacity="1" />
                <stop offset="100%" stopColor={C.tealDeep} stopOpacity="0" />
              </linearGradient>
              <linearGradient id="ai-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={C.teal} stopOpacity="0.32" />
                <stop offset="100%" stopColor={C.teal} stopOpacity="0" />
              </linearGradient>
            </defs>

            {[
              { x: 30,  o: 80, c: 62, h: 56, l: 86, up: true  },
              { x: 70,  o: 62, c: 70, h: 58, l: 76, up: false },
              { x: 110, o: 70, c: 52, h: 48, l: 74, up: true  },
              { x: 150, o: 52, c: 58, h: 48, l: 64, up: false },
              { x: 190, o: 58, c: 40, h: 34, l: 62, up: true  },
              { x: 230, o: 40, c: 48, h: 34, l: 54, up: false },
              { x: 270, o: 48, c: 28, h: 22, l: 52, up: true  },
              { x: 310, o: 28, c: 36, h: 22, l: 42, up: false },
              { x: 350, o: 36, c: 18, h: 12, l: 40, up: true  },
            ].map((cs, i) => {
              const color = cs.up ? C.gain : C.loss;
              const top = Math.min(cs.o, cs.c);
              const h = Math.abs(cs.c - cs.o);
              return (
                <motion.g
                  key={i}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 0.55, y: 0 }}
                  transition={{ delay: 0.25 + i * 0.05, duration: 0.4 }}
                >
                  <line x1={cs.x} x2={cs.x} y1={cs.h} y2={cs.l} stroke={color} strokeWidth="1" opacity="0.7" />
                  <rect x={cs.x - 4} y={top} width="8" height={Math.max(h, 2)} fill={color} rx="1" />
                </motion.g>
              );
            })}

            <motion.path
              d="M0,90 L40,72 L80,80 L120,55 L160,66 L200,40 L240,52 L280,28 L320,40 L360,16 L400,28 L400,120 L0,120 Z"
              fill="url(#ai-fill)"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1.1, delay: 0.3 }}
            />
            <motion.path
              d="M0,90 L40,72 L80,80 L120,55 L160,66 L200,40 L240,52 L280,28 L320,40 L360,16 L400,28"
              fill="none"
              stroke="url(#ai-line)"
              strokeWidth="2"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.6, ease: 'easeInOut' }}
              style={{ filter: `drop-shadow(0 0 6px ${C.teal})` }}
            />
          </svg>

          {/* Soft halo behind the logo */}
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: [0, 0.65, 0.45], scale: [0.7, 1.25, 1.1] }}
            transition={{ duration: 1.8, ease: 'easeOut', repeat: Infinity, repeatType: 'reverse' }}
            className="absolute w-[320px] h-[320px] rounded-full pointer-events-none"
            style={{
              background: `radial-gradient(circle, ${C.tealHaloA} 0%, ${C.tealHaloB} 45%, transparent 70%)`,
              filter: 'blur(28px)',
              willChange: 'transform, opacity',
            }}
          />

          {/* Logo — enters at the *exact* resting state of the inline
              boot-splash logo so the handoff is invisible. No fade-in. */}
          <motion.div
            initial={{ opacity: 1, scale: 1, y: 0 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0 }}
            className="relative flex flex-col items-center gap-4"
          >
            <motion.div
              animate={{
                boxShadow: [
                  `0 0 0px ${C.tealHaloB}`,
                  `0 0 56px ${C.tealHaloA}`,
                  `0 0 32px ${C.tealHaloB}`,
                ],
              }}
              transition={{ duration: 1.8, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse' }}
              className="rounded-[22px] overflow-hidden"
              style={{ willChange: 'transform, box-shadow' }}
            >
              <BrandLogo className="h-24 w-24" priority />
            </motion.div>
            <motion.div
              initial={{ opacity: 1, y: 0 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0 }}
              className="flex flex-col items-center gap-1.5"
            >
              <span
                className="text-[26px] font-bold tracking-tight"
                style={{ fontFamily: 'Poppins, system-ui, sans-serif', color: C.title }}
              >
                Algo<span style={{ color: C.teal }}>Insight</span>
              </span>
              <span className="text-[10.5px] uppercase tracking-[0.28em]" style={{ color: C.subtitle }}>
                AI Market Analysis
              </span>
            </motion.div>
          </motion.div>

          {/* Progress strip */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.4 }}
            className="absolute bottom-[16%] w-[180px] h-[3px] rounded-full overflow-hidden"
            style={{ background: C.progressTrack }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress}%`,
                background: `linear-gradient(90deg, ${C.teal}, ${C.tealDeep})`,
                boxShadow: `0 0 10px ${C.teal}`,
                transition: 'width 200ms ease-out',
                willChange: 'width',
              }}
            />
          </motion.div>

          <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
            className="absolute bottom-[10.5%] text-[10.5px] tracking-[0.18em] uppercase"
            style={{ color: C.caption }}
          >
            Loading market intelligence
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
