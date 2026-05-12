import { useEffect, useRef, lazy, Suspense } from "react";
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
const AdminDiagnosticsPage = lazyWithRetry(() => import("./pages/AdminDiagnosticsPage.tsx"));
const AdminLayout = lazyWithRetry(() => import("./components/admin/AdminLayout.tsx"));
const AdminGuard = lazyWithRetry(() => import("./components/admin/AdminGuard.tsx"));
const AdminDashboardPage = lazyWithRetry(() => import("./pages/admin/AdminDashboardPage.tsx"));
const AdminUsersPage = lazyWithRetry(() => import("./pages/admin/AdminUsersPage.tsx"));
const AdminFlagsPage = lazyWithRetry(() => import("./pages/admin/AdminFlagsPage.tsx"));
const AdminPlaceholderPage = lazyWithRetry(() => import("./pages/admin/AdminPlaceholderPage.tsx"));
const ResetPasswordPage = lazyWithRetry(() => import("./pages/ResetPasswordPage.tsx"));
const AuthCallbackPage = lazyWithRetry(() => import("./pages/AuthCallbackPage.tsx"));
const NativeAuthRelay = lazyWithRetry(() => import("./pages/NativeAuthRelay.tsx"));
const StockListPage = lazyWithRetry(() => import("./pages/StockListPage.tsx"));
const CryptoListPage = lazyWithRetry(() => import("./pages/CryptoListPage.tsx"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound.tsx"));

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

function normalizeHashRoute(pathname: string) {
  if (pathname.startsWith('/admin')) return pathname;
  return null;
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

  useEffect(() => {
    loadStockDB();
    loadCryptoDB();
  }, [loadCryptoDB, loadStockDB]);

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

        if (market === 'crypto') loadCryptoDB();
        else if (market === 'stock') loadStockDB();
        else {
          loadStockDB();
          loadCryptoDB();
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadCryptoDB, loadStockDB]);

  return null;
}

const App = () => {
  useEffect(() => {
    document.title = "AlgoInsight v4.1 — AI Market Analysis";
    setupDeepLinkListener();
    initNativeGoogleAuth();

    // The app intentionally uses HashRouter for Capacitor compatibility.
    // Normalize clean admin deep links (/admin/...) so preview/published URLs do not render a blank auth bridge page.
    const hashRoute = normalizeHashRoute(window.location.pathname);
    if (hashRoute && !window.location.hash) {
      window.history.replaceState(null, '', `/#${hashRoute}${window.location.search}`);
    }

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

  const standaloneRoute = standaloneRouteMap[window.location.pathname as keyof typeof standaloneRouteMap];

  return (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="algoinsight-theme">
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <AuthProvider>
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
              <Route path="/portfolio/crypto/performance" element={<ProtectedRoute><CryptoPerformancePage /></ProtectedRoute>} />
              <Route path="/crypto" element={<ProtectedRoute><CryptoPage /></ProtectedRoute>} />
              <Route path="/charts" element={<ProtectedRoute><ChartsPage /></ProtectedRoute>} />
              <Route path="/backtest" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              <Route path="/strategy-builder" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              
              <Route path="/sip" element={<ProtectedRoute><SipPage /></ProtectedRoute>} />
              <Route path="/stock/:symbol" element={<ProtectedRoute><StockDetailPage /></ProtectedRoute>} />
              <Route path="/recommendations" element={<ProtectedRoute><StockListPage mode="recommendations" /></ProtectedRoute>} />
              <Route path="/gainers" element={<ProtectedRoute><StockListPage mode="gainers" /></ProtectedRoute>} />
              <Route path="/losers" element={<ProtectedRoute><StockListPage mode="losers" /></ProtectedRoute>} />
              <Route path="/us-market" element={<ProtectedRoute><StockListPage mode="us-market" /></ProtectedRoute>} />
              <Route path="/crypto/:pair" element={<ProtectedRoute><CryptoDetailPage /></ProtectedRoute>} />
              <Route path="/crypto-recommendations" element={<ProtectedRoute><CryptoListPage /></ProtectedRoute>} />
              <Route path="/credits" element={<ProtectedRoute><CreditsPage /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
              <Route path="/admin" element={<ProtectedRoute><AdminGuard><AdminLayout /></AdminGuard></ProtectedRoute>}>
                <Route index element={<AdminDashboardPage />} />
                <Route path="users" element={<AdminUsersPage />} />
                <Route path="flags" element={<AdminFlagsPage />} />
                <Route path="ai" element={<AdminPlaceholderPage title="AI Control Center" description="Model routing, cost monitor, token usage, kill switch." />} />
                <Route path="credits" element={<AdminPlaceholderPage title="Credit Management" description="Grant, refund, bonus, abuse detection." />} />
                <Route path="revenue" element={<AdminPlaceholderPage title="Revenue & Subscriptions" description="MRR, ARR, plans, coupons, churn." />} />
                <Route path="experiments" element={<AdminPlaceholderPage title="Experiments & A/B Tests" description="Variants, rollouts, sticky cohorts, conversion." />} />
                <Route path="notifications" element={<AdminPlaceholderPage title="Broadcasts" description="Send push to cohorts, schedule announcements." />} />
                <Route path="security" element={<AdminPlaceholderPage title="Security & Audit" description="Audit logs, abuse reports, bans, rate limits." />} />
                <Route path="health" element={<AdminPlaceholderPage title="System Health" description="API, DB, edge functions, push delivery." />} />
                <Route path="diagnostics" element={<AdminDiagnosticsPage />} />
              </Route>
              <Route path="/disclaimer" element={<ProtectedRoute><DisclaimerPage /></ProtectedRoute>} />
              <Route path="/privacy" element={<ProtectedRoute><PrivacyPolicy /></ProtectedRoute>} />
              <Route path="/terms" element={<ProtectedRoute><TermsOfService /></ProtectedRoute>} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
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
