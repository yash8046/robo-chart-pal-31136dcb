// SEO shell — the minimal provider tree the pSEO surface needs. Kept
// separate from src/App.tsx so it doesn't drag in AuthProvider, the
// gamification/live-market bootstrap, the mobile bottom nav, ad SDKs,
// or any Capacitor-only code. This is what web crawlers and public
// visitors see for any /stocks/*, /crypto-asset/*, etc. URL.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Suspense, lazy } from "react";

const SeoRouter = lazy(() => import("./SeoRouter"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false } },
});

export default function SeoShellApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="algoinsight-theme">
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <Suspense fallback={null}>
            <SeoRouter />
          </Suspense>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
