import { useEffect, useRef, lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ConnectivityProvider } from "@/contexts/ConnectivityContext";
import NoInternetOverlay from "@/components/NoInternetOverlay";
import { GamificationProvider } from "@/contexts/GamificationContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppSkeleton from "@/components/AppSkeleton";
import SplashOverlay from "@/components/SplashOverlay";
import OnboardingGate from "@/components/onboarding/OnboardingGate";
import ForceUpdateGate from "@/components/ForceUpdateGate";
import UpdateGate from "@/components/UpdateGate";
import NativeThemeSync from "@/components/NativeThemeSync";
import PageTransition from "@/components/PageTransition";
import TickerTape from "@/components/TickerTape";
import { textSizeStore } from "@/lib/appPreferences";
import { Capacitor } from "@capacitor/core";

import LimitOrderWatcher from "@/components/LimitOrderWatcher";
import BackButtonExitGuard from "@/components/BackButtonExitGuard";
import GuidedTour from "@/components/GuidedTour";
import CryptoLimitOrderWatcher from "@/components/CryptoLimitOrderWatcher";
import FnoOrderWatcher from "@/components/fno/FnoOrderWatcher";
import UpgradeSyncWatcher from "@/components/UpgradeSyncWatcher";
import MobileBottomNav from "./components/MobileBottomNav";
import AlgoBotBubble from "./components/AlgoBot/AlgoBotBubble";
import RateUsPopup from "./components/RateUsPopup";
import GuestRegionPicker from "./components/GuestRegionPicker";
import PromoPopup from "./components/PromoPopup";
import GlobalPullToRefresh from "./components/GlobalPullToRefresh";
import { startLiveMarket } from "@/lib/liveMarketBootstrap";
import AuthGatePrompt from "@/components/AuthGatePrompt";

import { useAndroidStatusBar } from "@/hooks/useAndroidStatusBar";
import { setupDeepLinkListener, initNativeGoogleAuth } from "@/lib/capacitorAuth";
import { initLocalAiNotifications } from "@/lib/localAiNotifications";
import { refreshAdsForCurrentUser, showStartupAd, trackNavigationForAd, syncNativeAppOpenSuppression } from "@/lib/adService";
import { markRouteTransition } from "@/lib/adLifecycle";
import { useAnalyticsPageViews } from "@/hooks/useAnalyticsPageViews";
import { useTradingStore } from "@/stores/tradingStore";
import { useCryptoStore } from "@/stores/cryptoStore";
import { supabase } from "@/integrations/supabase/client";
import { flagStore, useFeatureEnabled } from "@/lib/featureFlags";
import { startChartUiPrefsSync, hydrateChartUiPrefs } from "@/lib/chartUiPrefsSync";

// Cross-device sync for pinned drawing tools + bottom dock arrangement.
startChartUiPrefsSync();
hydrateChartUiPrefs().catch(() => {});
// OAuth deep links can arrive immediately when Android resumes. Register this
// before the first render rather than behind cold-start idle work.
if (Capacitor.isNativePlatform()) setupDeepLinkListener();

/**
 * Wraps dynamic import() to recover from stale chunk hashes after a redeploy.
 * If the import fails (chunk no longer exists on the server), force a one-time
 * hard reload to fetch the fresh index.html with the new asset hashes.
 */
const lazyWithRetry = <T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) =>
  lazy(async () => {
    try {
      return await factory();
    } catch (err: any) {
      const msg = String(err?.message || err);
      const isChunkError =
        msg.includes("Failed to fetch dynamically imported module") ||
        msg.includes("Importing a module script failed") ||
        msg.includes("error loading dynamically imported module");
      if (isChunkError && typeof window !== "undefined") {
        const KEY = "__chunk_reload_at__";
        const NATIVE_KEY = "__native_chunk_reload_done__";
        const lastReloadAt = Number(sessionStorage.getItem(KEY) || 0);
        const nativeAlreadyReloaded = Capacitor.isNativePlatform() && sessionStorage.getItem(NATIVE_KEY) === "1";
        if (!nativeAlreadyReloaded && Date.now() - lastReloadAt > 10 * 60_000) {
          sessionStorage.setItem(KEY, String(Date.now()));
          if (Capacitor.isNativePlatform()) sessionStorage.setItem(NATIVE_KEY, "1");
          window.location.reload();
          // Return a never-resolving promise while reload happens
          return new Promise(() => {}) as any;
        }
      }
      throw err;
    }
  });

// Lazy-load route components to reduce initial JS bundle
const Index = lazyWithRetry(() => import("./pages/Index.tsx"));
const Portfolio = lazyWithRetry(() => import("./pages/Portfolio.tsx"));
const PortfolioPerformancePage = lazyWithRetry(() => import("./pages/PortfolioPerformancePage.tsx"));
const StockPerformancePage = lazyWithRetry(() => import("./pages/StockPerformancePage.tsx"));
const CryptoPerformancePage = lazyWithRetry(() => import("./pages/CryptoPerformancePage.tsx"));
const CryptoPage = lazyWithRetry(() => import("./pages/CryptoPage.tsx"));
const ChartsPage = lazyWithRetry(() => import("./pages/ChartsPage.tsx"));
const BacktestPage = lazyWithRetry(() => import("./pages/BacktestPage.tsx"));
const ToolsPage = lazyWithRetry(() => import("./pages/tools/ToolsPage.tsx"));
const JournalPage = lazyWithRetry(() => import("./pages/tools/JournalPage.tsx"));
const MarginPage = lazyWithRetry(() => import("./pages/tools/MarginPage.tsx"));
const BreadthPage = lazyWithRetry(() => import("./pages/tools/BreadthPage.tsx"));
const FnoSearchPage = lazyWithRetry(() => import("./pages/tools/FnoSearchPage.tsx"));
const DiiFiiPage = lazyWithRetry(() => import("./pages/tools/DiiFiiPage.tsx"));
const HeatmapPage = lazyWithRetry(() => import("./pages/tools/HeatmapPage.tsx"));
const MarketTimingsPage = lazyWithRetry(() => import("./pages/tools/MarketTimingsPage.tsx"));
const TextSizePage = lazyWithRetry(() => import("./pages/tools/TextSizePage.tsx"));
const TickerTapePage = lazyWithRetry(() => import("./pages/tools/TickerTapePage.tsx"));
const GlobalIndicesPage = lazyWithRetry(() => import("./pages/tools/GlobalIndicesPage.tsx"));
const FnoReplayPage = lazyWithRetry(() => import("./pages/FnoReplayPage.tsx"));
const FnoMarketPage = lazyWithRetry(() => import("./pages/FnoMarketPage.tsx"));
const McxPage = lazyWithRetry(() => import("./pages/McxPage.tsx"));
const AdminFnoPage = lazyWithRetry(() => import("./pages/admin/AdminFnoPage.tsx"));
// Legal pages are tiny + critical (linked from app stores, auth flows, deep links).
// Eager-import them so they ship in the main bundle and can never fail with a
// stale "Failed to fetch dynamically imported module" error after redeploy.
import DisclaimerPage from "./pages/DisclaimerPage.tsx";
import PrivacyPolicy from "./pages/PrivacyPolicy.tsx";
import TermsOfService from "./pages/TermsOfService.tsx";
import SupportPage from "./pages/SupportPage.tsx";

const SipPage = lazyWithRetry(() => import("./pages/SipPage.tsx"));
const StockDetailPage = lazyWithRetry(() => import("./pages/StockDetailPage.tsx"));
const CryptoDetailPage = lazyWithRetry(() => import("./pages/CryptoDetailPage.tsx"));
const CreditsPage = lazyWithRetry(() => import("./pages/CreditsPage.tsx"));
const ShareRedirectPage = lazyWithRetry(() => import("./pages/ShareRedirectPage.tsx"));
const ProfilePage = lazyWithRetry(() => import("./pages/ProfilePage.tsx"));
const SettingsPage = lazyWithRetry(() => import("./pages/SettingsPage.tsx"));
// Admin chunks: bundled together via webpackChunkName-style magic comment
// and preloaded eagerly when any /admin route is hit (see preloadAdminChunks).
const adminImports = {
  diagnostics: () => import("./pages/AdminDiagnosticsPage.tsx"),
  layout: () => import("./components/admin/AdminLayout.tsx"),
  guard: () => import("./components/admin/AdminGuard.tsx"),
  dashboard: () => import("./pages/admin/AdminDashboardPage.tsx"),
  users: () => import("./pages/admin/AdminUsersPage.tsx"),
  flags: () => import("./pages/admin/AdminFlagsPage.tsx"),
  experiments: () => import("./pages/admin/AdminExperimentsPage.tsx"),
  placeholder: () => import("./pages/admin/AdminPlaceholderPage.tsx"),
  ai: () => import("./pages/admin/AdminAIPage.tsx"),
  aiModels: () => import("./pages/admin/AdminAIModelsPage.tsx"),
  broadcasts: () => import("./pages/admin/AdminBroadcastsPage.tsx"),
  security: () => import("./pages/admin/AdminSecurityPage.tsx"),
  deletions: () => import("./pages/admin/AdminDeletionsPage.tsx"),
  credits: () => import("./pages/admin/AdminCreditsPage.tsx"),
  revenue: () => import("./pages/admin/AdminRevenuePage.tsx"),
  health: () => import("./pages/admin/AdminHealthPage.tsx"),
  ads: () => import("./pages/admin/AdminAdsPage.tsx"),
  apiKeys: () => import("./pages/admin/AdminApiKeysPage.tsx"),
  notifications: () => import("./pages/admin/AdminNotificationsPage.tsx"),
  statistics: () => import("./pages/admin/AdminStatisticsPage.tsx"),
  analytics: () => import("./pages/admin/AdminAnalyticsPage.tsx"),
  promos: () => import("./pages/admin/AdminPromosPage.tsx"),
  
  pricing: () => import("./pages/admin/AdminPricingPage.tsx"),
  updates: () => import("./pages/admin/AdminUpdatesPage.tsx"),
};

let adminPreloaded = false;
export function preloadAdminChunks() {
  if (adminPreloaded) return;
  adminPreloaded = true;
  // Fire all imports in parallel; browser will cache them.
  Object.values(adminImports).forEach((fn) => { fn().catch(() => { adminPreloaded = false; }); });
}

const AdminDiagnosticsPage = lazyWithRetry(adminImports.diagnostics);
const AdminLayout = lazyWithRetry(adminImports.layout);
const AdminGuard = lazyWithRetry(adminImports.guard);
const AdminDashboardPage = lazyWithRetry(adminImports.dashboard);
const AdminUsersPage = lazyWithRetry(adminImports.users);
const AdminFlagsPage = lazyWithRetry(adminImports.flags);
const AdminExperimentsPage = lazyWithRetry(adminImports.experiments);
const AdminPlaceholderPage = lazyWithRetry(adminImports.placeholder);
const AdminAIPage = lazyWithRetry(adminImports.ai);
const AdminAIModelsPage = lazyWithRetry(adminImports.aiModels);
const AdminBroadcastsPage = lazyWithRetry(adminImports.broadcasts);
const AdminSecurityPage = lazyWithRetry(adminImports.security);
const AdminDeletionsPage = lazyWithRetry(adminImports.deletions);
const AdminCreditsPage = lazyWithRetry(adminImports.credits);
const AdminRevenuePage = lazyWithRetry(adminImports.revenue);
const AdminHealthPage = lazyWithRetry(adminImports.health);
const AdminAdsPage = lazyWithRetry(adminImports.ads);
const AdminApiKeysPage = lazyWithRetry(adminImports.apiKeys);
const AdminNotificationsPage = lazyWithRetry(adminImports.notifications);
const AdminStatisticsPage = lazyWithRetry(adminImports.statistics);
const AdminAnalyticsPage = lazyWithRetry(adminImports.analytics);
const AdminPromosPage = lazyWithRetry(adminImports.promos);
const AdminPricingPage = lazyWithRetry(adminImports.pricing);
const AdminUpdatesPage = lazyWithRetry(adminImports.updates);
const ResetPasswordPage = lazyWithRetry(() => import("./pages/ResetPasswordPage.tsx"));
const VerifyEmailPage = lazyWithRetry(() => import("./pages/VerifyEmailPage.tsx"));
const AuthCallbackPage = lazyWithRetry(() => import("./pages/AuthCallbackPage.tsx"));
const NativeAuthRelay = lazyWithRetry(() => import("./pages/NativeAuthRelay.tsx"));
const UnsubscribePage = lazyWithRetry(() => import("./pages/UnsubscribePage.tsx"));
const StockListPage = lazyWithRetry(() => import("./pages/StockListPage.tsx"));
const CryptoListPage = lazyWithRetry(() => import("./pages/CryptoListPage.tsx"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound.tsx"));
const BannedPage = lazyWithRetry(() => import("./pages/BannedPage.tsx"));
const AuthPageRoute = lazyWithRetry(() => import("./pages/AuthPage.tsx"));

/**
 * Map of every user-facing route → its dynamic import factory.
 * Used by `preloadAllRouteChunks` to warm chunks during idle time so subsequent
 * navigations are instant (no Suspense fallback, no PageTransition flash).
 */
const routeImports: Record<string, () => Promise<unknown>> = {
  "/": () => import("./pages/Index.tsx"),
  "/portfolio": () => import("./pages/Portfolio.tsx"),
  "/portfolio/performance": () => import("./pages/PortfolioPerformancePage.tsx"),
  "/portfolio/stocks/performance": () => import("./pages/StockPerformancePage.tsx"),
  "/portfolio/crypto/performance": () => import("./pages/CryptoPerformancePage.tsx"),
  "/crypto": () => import("./pages/CryptoPage.tsx"),
  "/charts": () => import("./pages/ChartsPage.tsx"),
  "/tools": () => import("./pages/tools/ToolsPage.tsx"),
  "/sip": () => import("./pages/SipPage.tsx"),
  "/stock-detail": () => import("./pages/StockDetailPage.tsx"),
  "/crypto-detail": () => import("./pages/CryptoDetailPage.tsx"),
  "/credits": () => import("./pages/CreditsPage.tsx"),
  "/profile": () => import("./pages/ProfilePage.tsx"),
  "/stock-list": () => import("./pages/StockListPage.tsx"),
  "/crypto-list": () => import("./pages/CryptoListPage.tsx"),
};

let allRoutesPreloaded = false;
function preloadAllRouteChunks() {
  if (allRoutesPreloaded) return;
  allRoutesPreloaded = true;
  const schedule: (cb: () => void) => void =
    (window as any).requestIdleCallback?.bind(window) ??
    ((cb: () => void) => setTimeout(cb, 300));
  const factories = Object.values(routeImports);
  // Warm in small batches so we don't saturate the WebView's HTTP/2 pipe.
  let i = 0;
  const step = () => {
    schedule(() => {
      const batch = factories.slice(i, i + 3);
      batch.forEach((fn) => { fn().catch(() => {}); });
      i += 3;
      if (i < factories.length) step();
    });
  };
  step();
}

function isOAuthHash(hash: string) {
  return Boolean(
    hash &&
      (hash.includes('error=') ||
        hash.includes('access_token=') ||
        hash.includes('provider_token=') ||
        hash.includes('refresh_token='))
  );
}

function cleanOAuthUrl() {
  try { window.history.replaceState(null, '', '/#/'); } catch {}
}


function FeatureGate({ flag, children }: { flag: string; children: React.ReactNode }) {
  const enabled = useFeatureEnabled(flag);
  return enabled ? <>{children}</> : <NotFound />;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 3 * 60_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      retry: 1,
    },
  },
});

const standaloneRouteMap = {
  '/auth/callback': <AuthCallbackPage />,
  '/native-auth': <NativeAuthRelay />,
  '/unsubscribe': <UnsubscribePage />,
  '/privacy': <PrivacyPolicy />,
  '/terms': <TermsOfService />,
  '/disclaimer': <DisclaimerPage />,
  '/support': <SupportPage />,
} as const;

/**
 * Screens that display trades, positions, balances or orders and therefore need
 * the live paper_trades subscription. Everything else (Settings, Credits,
 * Admin, market lists, backtest) does not.
 */
function tradeSyncRoute(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/portfolio' ||
    pathname.startsWith('/portfolio/') ||
    pathname === '/crypto' ||
    pathname.startsWith('/crypto/') ||
    pathname.startsWith('/stock/') ||
    pathname === '/charts' ||
    pathname === '/sip' ||
    pathname === '/profile'
  );
}

/** Re-applies native status bar config on every route change */
function StatusBarGuard() {
  useAndroidStatusBar(false);
  useAnalyticsPageViews();
  const location = useLocation();
  const prevPathRef = useRef(location.pathname);
  const startupAdScheduledForUserRef = useRef<string | null>(null);
  const loadStockDB = useTradingStore((state) => state.loadFromDB);
  const loadCryptoDB = useCryptoStore((state) => state.loadFromDB);
  const { user, loading } = useAuth();
  const cryptoEnabled = useFeatureEnabled('crypto_enabled');

  useEffect(() => {
    if (!loading) flagStore.load(true).then(() => flagStore.startRealtime()).catch(() => {});
  }, [loading, user?.id]);

  useEffect(() => {
    loadStockDB();
    if (cryptoEnabled) loadCryptoDB();
  }, [cryptoEnabled, loadCryptoDB, loadStockDB]);

  // Show one startup ad only after the authenticated dashboard is actually loaded.
  useEffect(() => {
    if (loading || !user || location.pathname !== '/') return;
    if (startupAdScheduledForUserRef.current === user.id) return;
    startupAdScheduledForUserRef.current = user.id;

    refreshAdsForCurrentUser()
      .then(() => showStartupAd({ ignoreTimedSuppression: true }))
      .catch(() => {});
  }, [loading, location.pathname, user]);

  // Show interstitial ad every 3rd authenticated route change.
  // Defer to after the new route has painted — running synchronously on
  // pathname change blocks the first frame of the new screen on Android WebView.
  // Re-evaluate banner gates on navigation (tears down instantly on blocked
  // routes such as /login; does not recreate banners on allowed routes).
  useEffect(() => {
    markRouteTransition();
  }, [location.pathname]);

  useEffect(() => {
    if (!loading && user && location.pathname !== prevPathRef.current) {
      prevPathRef.current = location.pathname;
      syncNativeAppOpenSuppression().catch(() => {});
      const schedule: (cb: () => void) => void =
        (window as any).requestIdleCallback?.bind(window) ??
        ((cb: () => void) => setTimeout(cb, 200));
      schedule(() => { trackNavigationForAd(); });
    }
  }, [loading, location.pathname, user]);

  // Live trade sync is only needed on screens that actually display trades,
  // positions, balances or orders. Screens like Settings, Credits, Admin and
  // the market lists used to hold the same subscription open for the whole
  // session and reload the full portfolio dataset on every event.
  const needsTradeSync = tradeSyncRoute(location.pathname);

  useEffect(() => {
    if (!user || !needsTradeSync) return;

    let cancelled = false;
    let stockTimer: number | undefined;
    let cryptoTimer: number | undefined;

    // Coalesce bursts (a bracket fill writes several rows) into one reload.
    const reloadStock = () => {
      window.clearTimeout(stockTimer);
      stockTimer = window.setTimeout(() => { if (!cancelled) loadStockDB(); }, 400);
    };
    const reloadCrypto = () => {
      if (!cryptoEnabled) return;
      window.clearTimeout(cryptoTimer);
      cryptoTimer = window.setTimeout(() => { if (!cancelled) loadCryptoDB(); }, 400);
    };

    // Catch up on anything that changed while this screen had no subscription.
    loadStockDB();
    reloadCrypto();

    const channel = supabase
      .channel('paper-trades-sync')
      .on(
        'postgres_changes',
        // No server-side user filter on purpose: paper_trades uses the default
        // replica identity, so DELETE payloads carry only the primary key and a
        // user_id filter would silently drop them. Row visibility is already
        // limited to the signed-in user by RLS.
        { event: '*', schema: 'public', table: 'paper_trades' },
        (payload) => {
          const market = typeof payload.new === 'object' && payload.new && 'market' in payload.new
            ? (payload.new as { market?: string }).market
            : typeof payload.old === 'object' && payload.old && 'market' in payload.old
              ? (payload.old as { market?: string }).market
              : undefined;

          if (market === 'crypto') reloadCrypto();
          else if (market === 'stock') reloadStock();
          else {
            reloadStock();
            reloadCrypto();
          }
        }
      )
      .subscribe();

    // Realtime can drop delivery while the app is backgrounded on mobile;
    // resync once on return instead of polling.
    const onVisible = () => {
      if (document.hidden) return;
      reloadStock();
      reloadCrypto();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(stockTimer);
      window.clearTimeout(cryptoTimer);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [cryptoEnabled, loadCryptoDB, loadStockDB, needsTradeSync, user?.id]);

  return null;
}

// Page transitions are handled by <PageTransition /> from PageTransition.tsx.

/** /fno/market?… (old deep links, push notifications) → the single F&O screen. */
function FnoMarketRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/fno${search}`} replace />;
}

function AuthRoute() {
  const { user, loading } = useAuth();

  if (loading) return <AppSkeleton />;
  if (user) return <Navigate to="/" replace />;

  return <AuthPageRoute />;
}

const App = () => {
  const initialHash = typeof window !== 'undefined' ? ((window as any).__algoOAuthHash || window.location.hash) : '';
  if (isOAuthHash(initialHash)) cleanOAuthUrl();

  useEffect(() => {
    // Apply the user's saved text size as early as possible so the first
    // paint uses the correct rem baseline (prevents a flash of default-size
    // UI on cold start).
    try { textSizeStore.apply(); } catch {}
    document.title = "Algo Insight";

    // COLD-START SAFETY (Android): the very first app open (or after the user
    // clears app data / browser cache) is the WebView's worst memory moment —
    // SDKs are JIT-compiling, fonts/icons/route chunks are streaming in, and
    // Splash + AdMob + Billing are warming on the native side. Firing more
    // dynamic imports synchronously from App-mount used to push low-RAM
    // Android devices over the OOM line and the OS would kill the renderer
    // right while the user was looking at the login screen ("crashes on first
    // open, fine after"). Defer every non-critical bootstrap until the main
    // thread is idle so cold-start has all the headroom it needs.
    const ric: (cb: () => void, opts?: { timeout: number }) => number =
      (window as any).requestIdleCallback ||
      ((cb: () => void) => window.setTimeout(cb, 1500));

    const runBootstrap = () => {
      try { initNativeGoogleAuth(); } catch (e) { console.warn('initNativeGoogleAuth failed (ignored):', e); }
      try { initLocalAiNotifications(); } catch (e) { console.warn('initLocalAiNotifications failed (ignored):', e); }
      // Start the ONE and ONLY live market data pipeline (Binance WS + Yahoo poll).
      try { startLiveMarket(); } catch (e) { console.warn('startLiveMarket failed (ignored):', e); }
      // On native, SplashOverlay's own serialized idle warmup handles route
      // chunks one-at-a-time. Running the App-level batch in parallel on top
      // of it is what historically OOM'd the cold-start WebView. Web build
      // has no such constraint — warm aggressively there.
      if (!Capacitor.isNativePlatform()) {
        try { preloadAllRouteChunks(); } catch {}
      }
    };

    if (Capacitor.isNativePlatform()) {
      // Hard floor 1500ms so we never race the React first-paint on cold start.
      window.setTimeout(() => ric(runBootstrap, { timeout: 4000 }), 1500);
    } else {
      runBootstrap();
    }

    // Intercept OAuth response fragments that HashRouter would treat as routes.
    // Preview can return to /index.html#access_token=..., so complete the
    // session ourselves, then normalize back to the real HashRouter home route.
    const hash = initialHash || window.location.hash;
    if (isOAuthHash(hash)) {
      const finishOAuthRedirect = async () => {
        const params = new URLSearchParams(hash.replace(/^#\/?/, '').replace(/^#/, ''));
        const errorDesc = params.get('error_description');
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');

        if (errorDesc) {
          import('sonner').then(({ toast }) => {
            toast.error(errorDesc.replace(/\+/g, ' '));
          });
        }

        cleanOAuthUrl();

        if (accessToken && refreshToken) {
          try {
            await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          } catch (error) {
            console.warn('OAuth session handoff failed:', error);
          }
        }
      };

      finishOAuthRedirect();
    }

  }, []);

  const standaloneRoute = standaloneRouteMap[window.location.pathname as keyof typeof standaloneRouteMap];

  return (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem={true} storageKey="algoinsight-theme">
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <RateUsPopup />
        <GuestRegionPicker />
        <AuthProvider>
          <ConnectivityProvider>
          {Capacitor.isNativePlatform() && <SplashOverlay />}
          {Capacitor.isNativePlatform() && <ForceUpdateGate />}
          <NativeThemeSync />
          <GamificationProvider>
        
        <LimitOrderWatcher />
        <CryptoLimitOrderWatcher />
        <FnoOrderWatcher />
        <UpgradeSyncWatcher />
        {!standaloneRoute && <GlobalPullToRefresh />}
        
        
        {standaloneRoute ? (
          <BrowserRouter>
            <Suspense fallback={<AppSkeleton />}>{standaloneRoute}</Suspense>
          </BrowserRouter>
        ) : (
        <HashRouter>
          <StatusBarGuard />
          <TickerTape />
          <Suspense fallback={null}>
            <PageTransition>
              <Routes>
              <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
              <Route path="/portfolio" element={<ProtectedRoute><Portfolio /></ProtectedRoute>} />
              <Route path="/portfolio/performance" element={<ProtectedRoute><PortfolioPerformancePage /></ProtectedRoute>} />
              <Route path="/portfolio/stocks/performance" element={<ProtectedRoute><StockPerformancePage /></ProtectedRoute>} />
              <Route path="/portfolio/crypto/performance" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoPerformancePage /></FeatureGate></ProtectedRoute>} />
              <Route path="/crypto" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoPage /></FeatureGate></ProtectedRoute>} />
              <Route path="/charts" element={<ProtectedRoute><ChartsPage /></ProtectedRoute>} />
              <Route path="/backtest" element={<Navigate to="/tools" replace />} />
              <Route path="/tools" element={<ProtectedRoute><ToolsPage /></ProtectedRoute>} />
              <Route path="/tools/journal" element={<ProtectedRoute><JournalPage /></ProtectedRoute>} />
              <Route path="/tools/margin" element={<ProtectedRoute><MarginPage /></ProtectedRoute>} />
              <Route path="/tools/breadth" element={<ProtectedRoute><BreadthPage /></ProtectedRoute>} />
              <Route path="/tools/fno-search" element={<ProtectedRoute><FnoSearchPage /></ProtectedRoute>} />
              <Route path="/tools/dii-fii" element={<ProtectedRoute><DiiFiiPage /></ProtectedRoute>} />
              <Route path="/tools/heatmap" element={<ProtectedRoute><HeatmapPage /></ProtectedRoute>} />
              <Route path="/tools/market-timings" element={<ProtectedRoute><MarketTimingsPage /></ProtectedRoute>} />
              <Route path="/tools/text-size" element={<ProtectedRoute><TextSizePage /></ProtectedRoute>} />
              <Route path="/tools/ticker-tape" element={<ProtectedRoute><TickerTapePage /></ProtectedRoute>} />
              <Route path="/tools/global-indices" element={<ProtectedRoute><GlobalIndicesPage /></ProtectedRoute>} />
              <Route path="/tools/custom-backtest" element={<ProtectedRoute><BacktestPage key="custom" toolMode="custom" /></ProtectedRoute>} />
              <Route path="/tools/preset-backtest" element={<ProtectedRoute><BacktestPage key="templates" toolMode="templates" /></ProtectedRoute>} />
              <Route path="/fno" element={<ProtectedRoute><FnoMarketPage /></ProtectedRoute>} />
              <Route path="/fno/market" element={<FnoMarketRedirect />} />
              <Route path="/fno/:kind" element={<ProtectedRoute><FnoReplayPage /></ProtectedRoute>} />
              <Route path="/mcx" element={<ProtectedRoute><McxPage /></ProtectedRoute>} />
              <Route path="/strategy-builder" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              
              <Route path="/sip" element={<ProtectedRoute><SipPage /></ProtectedRoute>} />
              <Route path="/stock/:symbol" element={<ProtectedRoute><StockDetailPage /></ProtectedRoute>} />
              <Route path="/recommendations" element={<ProtectedRoute><FeatureGate flag="india_market_enabled"><StockListPage mode="recommendations" /></FeatureGate></ProtectedRoute>} />
              <Route path="/gainers" element={<ProtectedRoute><FeatureGate flag="india_market_enabled"><StockListPage mode="gainers" /></FeatureGate></ProtectedRoute>} />
              <Route path="/losers" element={<ProtectedRoute><FeatureGate flag="india_market_enabled"><StockListPage mode="losers" /></FeatureGate></ProtectedRoute>} />
              <Route path="/us-market" element={<ProtectedRoute><FeatureGate flag="us_market_enabled"><StockListPage mode="us-market" /></FeatureGate></ProtectedRoute>} />
              <Route path="/crypto/:pair" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoDetailPage /></FeatureGate></ProtectedRoute>} />
              <Route path="/crypto-recommendations" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoListPage /></FeatureGate></ProtectedRoute>} />
              <Route path="/credits" element={<ProtectedRoute><CreditsPage /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
              <Route path="/admin" element={<AdminGuard><AdminLayout /></AdminGuard>}>
                <Route index element={<AdminDashboardPage />} />
                <Route path="statistics" element={<AdminGuard require={["admin", "analyst"]}><AdminStatisticsPage /></AdminGuard>} />
                <Route path="analytics" element={<AdminGuard require={["admin", "analyst"]}><AdminAnalyticsPage /></AdminGuard>} />
                <Route path="users" element={<AdminGuard require={["admin", "moderator", "support"]}><AdminUsersPage /></AdminGuard>} />
                <Route path="user-regions" element={<AdminGuard require={["admin", "moderator", "support"]}><AdminUsersPage /></AdminGuard>} />
                <Route path="pricing" element={<AdminGuard require="admin"><AdminPricingPage /></AdminGuard>} />
                <Route path="flags" element={<AdminGuard require="admin"><AdminFlagsPage /></AdminGuard>} />
                <Route path="fno" element={<AdminGuard require="admin"><AdminFnoPage /></AdminGuard>} />
                <Route path="ai" element={<AdminGuard require={["admin", "analyst"]}><AdminAIPage /></AdminGuard>} />
                <Route path="credits" element={<AdminGuard require="admin"><AdminCreditsPage /></AdminGuard>} />
                <Route path="revenue" element={<AdminGuard require={["admin", "analyst"]}><AdminRevenuePage /></AdminGuard>} />
                <Route path="experiments" element={<AdminGuard require={["admin", "analyst"]}><AdminExperimentsPage /></AdminGuard>} />
                <Route path="notifications" element={<AdminGuard require={["admin", "moderator"]}><AdminBroadcastsPage /></AdminGuard>} />
                <Route path="security" element={<AdminGuard require={["admin", "moderator"]}><AdminSecurityPage /></AdminGuard>} />
                <Route path="deletions" element={<AdminGuard require={["admin", "moderator", "support"]}><AdminDeletionsPage /></AdminGuard>} />
                <Route path="health" element={<AdminGuard require={["admin", "analyst"]}><AdminHealthPage /></AdminGuard>} />
                <Route path="ads" element={<AdminGuard require="admin"><AdminAdsPage /></AdminGuard>} />
                <Route path="promos" element={<AdminGuard require="admin"><AdminPromosPage /></AdminGuard>} />
                <Route path="api-keys" element={<AdminGuard require="super_admin"><AdminApiKeysPage /></AdminGuard>} />
                <Route path="notification-schedules" element={<AdminGuard require="super_admin"><AdminNotificationsPage /></AdminGuard>} />
                <Route path="ai-models" element={<AdminGuard require="super_admin"><AdminAIModelsPage /></AdminGuard>} />
                <Route path="updates" element={<AdminGuard require="admin"><AdminUpdatesPage /></AdminGuard>} />
                <Route path="diagnostics" element={<AdminGuard require={["admin", "support"]}><AdminDiagnosticsPage /></AdminGuard>} />
              </Route>
              <Route path="/disclaimer" element={<DisclaimerPage />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsOfService />} />
              <Route path="/support" element={<SupportPage />} />
              <Route path="/login" element={<AuthRoute />} />
              <Route path="/auth" element={<AuthRoute />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route path="/banned" element={<BannedPage />} />
              {/* Public share redirect — tries app deep link, falls back to web */}
              <Route path="/r/:kind/:id" element={<ShareRedirectPage />} />
              {/* OAuth relay page for native Capacitor → opens here in system browser, handles OAuth, redirects back via deep link */}
              <Route path="/native-auth" element={<NativeAuthRelay />} />
              {/* Catch-all: redirect unknown routes to home */}
              <Route path="*" element={<NotFound />} />
              </Routes>
            </PageTransition>
          </Suspense>
          <MobileBottomNav />
          <AlgoBotBubble />
          <OnboardingGate />
          <PromoPopup />
          <AuthGatePrompt />
          <GuidedTour />
          <UpdateGate />
          <BackButtonExitGuard />
        </HashRouter>
        )}
          </GamificationProvider>
          <NoInternetOverlay />
          </ConnectivityProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
  );
};

export default App;
