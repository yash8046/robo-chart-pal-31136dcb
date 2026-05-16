import { useEffect, useLayoutEffect, useRef, lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Route, Routes, useLocation } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { GamificationProvider } from "@/contexts/GamificationContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppSkeleton from "@/components/AppSkeleton";
import SplashOverlay from "@/components/SplashOverlay";

import LimitOrderWatcher from "@/components/LimitOrderWatcher";
import MobileBottomNav from "./components/MobileBottomNav";
import AlgoBotBubble from "./components/AlgoBot/AlgoBotBubble";
import { DailyRewardPopup } from "@/components/DailyRewardSystem";
import { useAndroidStatusBar } from "@/hooks/useAndroidStatusBar";
import { setupDeepLinkListener, initNativeGoogleAuth } from "@/lib/capacitorAuth";
import { refreshAdsForCurrentUser, showStartupInterstitialAd, trackNavigationForAd } from "@/lib/adService";
import { useAnalyticsPageViews } from "@/hooks/useAnalyticsPageViews";
import { useTradingStore } from "@/stores/tradingStore";
import { useCryptoStore } from "@/stores/cryptoStore";
import { supabase } from "@/integrations/supabase/client";
import { flagStore, useFeatureEnabled } from "@/lib/featureFlags";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";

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
        const lastReloadAt = Number(sessionStorage.getItem(KEY) || 0);
        if (Date.now() - lastReloadAt > 10_000) {
          sessionStorage.setItem(KEY, String(Date.now()));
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
const DisclaimerPage = lazyWithRetry(() => import("./pages/DisclaimerPage.tsx"));
const PrivacyPolicy = lazyWithRetry(() => import("./pages/PrivacyPolicy.tsx"));
const TermsOfService = lazyWithRetry(() => import("./pages/TermsOfService.tsx"));

const SipPage = lazyWithRetry(() => import("./pages/SipPage.tsx"));
const StockDetailPage = lazyWithRetry(() => import("./pages/StockDetailPage.tsx"));
const CryptoDetailPage = lazyWithRetry(() => import("./pages/CryptoDetailPage.tsx"));
const CreditsPage = lazyWithRetry(() => import("./pages/CreditsPage.tsx"));
const ProfilePage = lazyWithRetry(() => import("./pages/ProfilePage.tsx"));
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
  credits: () => import("./pages/admin/AdminCreditsPage.tsx"),
  revenue: () => import("./pages/admin/AdminRevenuePage.tsx"),
  health: () => import("./pages/admin/AdminHealthPage.tsx"),
  ads: () => import("./pages/admin/AdminAdsPage.tsx"),
  apiKeys: () => import("./pages/admin/AdminApiKeysPage.tsx"),
  notifications: () => import("./pages/admin/AdminNotificationsPage.tsx"),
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
const AdminCreditsPage = lazyWithRetry(adminImports.credits);
const AdminRevenuePage = lazyWithRetry(adminImports.revenue);
const AdminHealthPage = lazyWithRetry(adminImports.health);
const AdminAdsPage = lazyWithRetry(adminImports.ads);
const AdminApiKeysPage = lazyWithRetry(adminImports.apiKeys);
const AdminNotificationsPage = lazyWithRetry(adminImports.notifications);
const ResetPasswordPage = lazyWithRetry(() => import("./pages/ResetPasswordPage.tsx"));
const AuthCallbackPage = lazyWithRetry(() => import("./pages/AuthCallbackPage.tsx"));
const NativeAuthRelay = lazyWithRetry(() => import("./pages/NativeAuthRelay.tsx"));
const StockListPage = lazyWithRetry(() => import("./pages/StockListPage.tsx"));
const CryptoListPage = lazyWithRetry(() => import("./pages/CryptoListPage.tsx"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound.tsx"));
const BannedPage = lazyWithRetry(() => import("./pages/BannedPage.tsx"));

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
} as const;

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
      .then(() => showStartupInterstitialAd())
      .catch(() => {});
  }, [loading, location.pathname, user]);

  // Show interstitial ad every 3rd authenticated route change
  useEffect(() => {
    if (!loading && user && location.pathname !== prevPathRef.current) {
      prevPathRef.current = location.pathname;
      trackNavigationForAd();
    }
  }, [loading, location.pathname, user]);

  useEffect(() => {
    const channel = supabase
      .channel('global-paper-trades-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'paper_trades' }, (payload) => {
        const market = typeof payload.new === 'object' && payload.new && 'market' in payload.new
          ? (payload.new as { market?: string }).market
          : typeof payload.old === 'object' && payload.old && 'market' in payload.old
            ? (payload.old as { market?: string }).market
            : undefined;

        if (market === 'crypto') {
          if (cryptoEnabled) loadCryptoDB();
        }
        else if (market === 'stock') loadStockDB();
        else {
          loadStockDB();
          if (cryptoEnabled) loadCryptoDB();
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [cryptoEnabled, loadCryptoDB, loadStockDB]);

  return null;
}

const App = () => {
  useEffect(() => {
    document.title = "AlgoInsight v4.1 — AI Market Analysis";
    setupDeepLinkListener();
    initNativeGoogleAuth();

    // Intercept OAuth error fragments that HashRouter would treat as routes
    const hash = window.location.hash;
    if (hash && hash.includes('error=')) {
      const params = new URLSearchParams(hash.replace(/^#/, ''));
      const errorDesc = params.get('error_description');
      if (errorDesc) {
        // Dynamically import to avoid circular deps
        import('sonner').then(({ toast }) => {
          toast.error(errorDesc.replace(/\+/g, ' '));
        });
      }
      // Clear the error hash and go to root
      window.location.hash = '/';
    }
  }, []);

  useLayoutEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    const hideNativeSplash = () => {
      if (cancelled) return;
      SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
    };

    // Do NOT wait for requestAnimationFrame here. On Android 12+, Capacitor's
    // launch splash uses a native pre-draw gate while launchAutoHide is false;
    // waiting for rAF can deadlock because WebView drawing is blocked until the
    // splash is hidden. At this point React has committed the DOM, so the first
    // WebView frame after native release already contains the branded splash.
    hideNativeSplash();
    const retries = [80, 250, 800, 1600].map((delay) =>
      window.setTimeout(hideNativeSplash, delay)
    );

    return () => {
      cancelled = true;
      retries.forEach(window.clearTimeout);
    };
  }, []);

  const standaloneRoute = standaloneRouteMap[window.location.pathname as keyof typeof standaloneRouteMap];

  return (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="algoinsight-theme">
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <AuthProvider>
          <SplashOverlay />
          <GamificationProvider>
        
        <LimitOrderWatcher />
        {!standaloneRoute && <DailyRewardPopup />}
        {standaloneRoute ? (
          <Suspense fallback={<AppSkeleton />}>{standaloneRoute}</Suspense>
        ) : (
        <HashRouter>
          <StatusBarGuard />
          
          <Suspense fallback={<AppSkeleton />}>
            <Routes>
              <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
              <Route path="/portfolio" element={<ProtectedRoute><Portfolio /></ProtectedRoute>} />
              <Route path="/portfolio/performance" element={<ProtectedRoute><PortfolioPerformancePage /></ProtectedRoute>} />
              <Route path="/portfolio/stocks/performance" element={<ProtectedRoute><StockPerformancePage /></ProtectedRoute>} />
              <Route path="/portfolio/crypto/performance" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoPerformancePage /></FeatureGate></ProtectedRoute>} />
              <Route path="/crypto" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoPage /></FeatureGate></ProtectedRoute>} />
              <Route path="/charts" element={<ProtectedRoute><ChartsPage /></ProtectedRoute>} />
              <Route path="/backtest" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              <Route path="/strategy-builder" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              
              <Route path="/sip" element={<ProtectedRoute><SipPage /></ProtectedRoute>} />
              <Route path="/stock/:symbol" element={<ProtectedRoute><StockDetailPage /></ProtectedRoute>} />
              <Route path="/recommendations" element={<ProtectedRoute><StockListPage mode="recommendations" /></ProtectedRoute>} />
              <Route path="/gainers" element={<ProtectedRoute><StockListPage mode="gainers" /></ProtectedRoute>} />
              <Route path="/losers" element={<ProtectedRoute><StockListPage mode="losers" /></ProtectedRoute>} />
              <Route path="/us-market" element={<ProtectedRoute><FeatureGate flag="us_market_enabled"><StockListPage mode="us-market" /></FeatureGate></ProtectedRoute>} />
              <Route path="/crypto/:pair" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoDetailPage /></FeatureGate></ProtectedRoute>} />
              <Route path="/crypto-recommendations" element={<ProtectedRoute><FeatureGate flag="crypto_enabled"><CryptoListPage /></FeatureGate></ProtectedRoute>} />
              <Route path="/credits" element={<ProtectedRoute><CreditsPage /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
              <Route path="/admin" element={<AdminGuard><AdminLayout /></AdminGuard>}>
                <Route index element={<AdminDashboardPage />} />
                <Route path="users" element={<AdminUsersPage />} />
                <Route path="flags" element={<AdminFlagsPage />} />
                <Route path="ai" element={<AdminAIPage />} />
                 <Route path="credits" element={<AdminGuard require="admin"><AdminCreditsPage /></AdminGuard>} />
                 <Route path="revenue" element={<AdminGuard require="admin"><AdminRevenuePage /></AdminGuard>} />
                 <Route path="experiments" element={<AdminExperimentsPage />} />
                 <Route path="notifications" element={<AdminGuard require="admin"><AdminBroadcastsPage /></AdminGuard>} />
                 <Route path="security" element={<AdminGuard require="admin"><AdminSecurityPage /></AdminGuard>} />
                <Route path="health" element={<AdminGuard require="admin"><AdminHealthPage /></AdminGuard>} />
                <Route path="ads" element={<AdminGuard require="admin"><AdminAdsPage /></AdminGuard>} />
                <Route path="api-keys" element={<AdminGuard require="super_admin"><AdminApiKeysPage /></AdminGuard>} />
                <Route path="notification-schedules" element={<AdminGuard require="super_admin"><AdminNotificationsPage /></AdminGuard>} />
                <Route path="ai-models" element={<AdminGuard require="super_admin"><AdminAIModelsPage /></AdminGuard>} />
                <Route path="diagnostics" element={<AdminDiagnosticsPage />} />
              </Route>
              <Route path="/disclaimer" element={<ProtectedRoute><DisclaimerPage /></ProtectedRoute>} />
              <Route path="/privacy" element={<ProtectedRoute><PrivacyPolicy /></ProtectedRoute>} />
              <Route path="/terms" element={<ProtectedRoute><TermsOfService /></ProtectedRoute>} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route path="/banned" element={<BannedPage />} />
              {/* OAuth relay page for native Capacitor → opens here in system browser, handles OAuth, redirects back via deep link */}
              <Route path="/native-auth" element={<NativeAuthRelay />} />
              {/* Catch-all: redirect unknown routes to home */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          <MobileBottomNav />
          <AlgoBotBubble />
        </HashRouter>
        )}
          </GamificationProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
  );
};

export default App;
