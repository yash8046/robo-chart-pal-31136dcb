import { useEffect, lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppSkeleton from "@/components/AppSkeleton";
import { DisclaimerBanner, FirstUseDisclaimer } from "@/components/DisclaimerBanner";
import MobileBottomNav from "./components/MobileBottomNav";
import { useAndroidStatusBar } from "@/hooks/useAndroidStatusBar";

// Lazy-load route components to reduce initial JS bundle
const Index = lazy(() => import("./pages/Index.tsx"));
const Portfolio = lazy(() => import("./pages/Portfolio.tsx"));
const CryptoPage = lazy(() => import("./pages/CryptoPage.tsx"));
const ChartsPage = lazy(() => import("./pages/ChartsPage.tsx"));
const BacktestPage = lazy(() => import("./pages/BacktestPage.tsx"));
// StrategyBuilderPage merged into BacktestPage
const DisclaimerPage = lazy(() => import("./pages/DisclaimerPage.tsx"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy.tsx"));
const TermsOfService = lazy(() => import("./pages/TermsOfService.tsx"));
const MorePage = lazy(() => import("./pages/MorePage.tsx"));
const SipPage = lazy(() => import("./pages/SipPage.tsx"));
const StockDetailPage = lazy(() => import("./pages/StockDetailPage.tsx"));
const CreditsPage = lazy(() => import("./pages/CreditsPage.tsx"));
const PricingPage = lazy(() => import("./pages/PricingPage.tsx"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 3 * 60_000,      // data stays fresh 3 min
      gcTime: 30 * 60_000,        // cache lives 30 min
      refetchOnWindowFocus: false, // no refetch on tab focus
      refetchOnMount: false,       // no refetch on mount if fresh
      retry: 1,
    },
  },
});

/** Re-applies native status bar config on every route change */
function StatusBarGuard() {
  useAndroidStatusBar(false);
  return null;
}

const App = () => {
  useEffect(() => {
    document.title = "AlgoInsight v1.1 — AI Market Analysis";
  }, []);

  return (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <AuthProvider>
        <FirstUseDisclaimer />
        <BrowserRouter>
          <StatusBarGuard />
          
          <Suspense fallback={<AppSkeleton />}>
            <Routes>
              <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
              <Route path="/portfolio" element={<ProtectedRoute><Portfolio /></ProtectedRoute>} />
              <Route path="/crypto" element={<ProtectedRoute><CryptoPage /></ProtectedRoute>} />
              <Route path="/charts" element={<ProtectedRoute><ChartsPage /></ProtectedRoute>} />
              <Route path="/backtest" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              <Route path="/strategy-builder" element={<ProtectedRoute><BacktestPage /></ProtectedRoute>} />
              <Route path="/more" element={<ProtectedRoute><MorePage /></ProtectedRoute>} />
              <Route path="/sip" element={<ProtectedRoute><SipPage /></ProtectedRoute>} />
              <Route path="/stock/:symbol" element={<ProtectedRoute><StockDetailPage /></ProtectedRoute>} />
              <Route path="/credits" element={<ProtectedRoute><CreditsPage /></ProtectedRoute>} />
              <Route path="/pricing" element={<ProtectedRoute><PricingPage /></ProtectedRoute>} />
              <Route path="/disclaimer" element={<ProtectedRoute><DisclaimerPage /></ProtectedRoute>} />
              <Route path="/privacy" element={<ProtectedRoute><PrivacyPolicy /></ProtectedRoute>} />
              <Route path="/terms" element={<ProtectedRoute><TermsOfService /></ProtectedRoute>} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              {/* Let Lovable Cloud handle OAuth callback — render nothing so it doesn't 404 */}
              <Route path="/~oauth" element={null} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          <MobileBottomNav />
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
  );
};

export default App;
