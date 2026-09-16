// Server-side render entry used ONLY at build time by
// scripts/prerender-seo.ts. It renders each programmatic-SEO route to
// static HTML so Googlebot, Bingbot and JS-less LLM crawlers (GPTBot,
// ClaudeBot, PerplexityBot…) receive real text + head tags instead of an
// empty SPA shell. The browser bundle still hydrates/replaces this markup.

import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { Routes, Route, Navigate } from "react-router-dom";
import { HelmetProvider, type HelmetServerState } from "react-helmet-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

import StockSeoPage from "@/pages/seo/StockSeoPage";
import StockSubAnalysisPage from "@/pages/seo/StockSubAnalysisPage";
import CryptoSeoPage from "@/pages/seo/CryptoSeoPage";
import SeoHomePage from "@/pages/seo/SeoHomePage";
import { IndexSeoPage, EtfSeoPage } from "@/pages/seo/IndexAndEtfSeoPage";
import { IndicatorSeoPage, StrategySeoPage } from "@/pages/seo/EducationalSeoPages";
import {
  MarketSeoPage,
  SectorSeoPage,
  ExchangeSeoPage,
  CompareSeoPage,
} from "@/pages/seo/HubSeoPages";
import { DirectoryIndexPage, DirectoryListPage } from "@/pages/seo/DirectoryPages";
import {
  AboutPage,
  ContactPage,
  EditorialPolicyPage,
  PublicDisclaimerPage,
  PublicPrivacyPage,
  PublicTermsPage,
} from "@/pages/seo/PolicyPages";

// The prerender script installs minimal window/document shims so that modules
// touching browser globals at import time do not crash. react-helmet-async
// sniffs those same globals and, believing it is in a browser, writes tags into
// the fake document and leaves the server context empty — which shipped every
// prerendered page without a title or description. Force server mode.
HelmetProvider.canUseDOM = false;

export interface RenderResult {
  html: string;
  head: string;
}

export function render(url: string): RenderResult {
  const helmetContext: { helmet?: HelmetServerState } = {};
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  const html = renderToString(
    <HelmetProvider context={helmetContext}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <StaticRouter location={url}>
            <Routes>
              <Route path="/stocks/:ticker" element={<StockSeoPage />} />
              <Route path="/stocks/:ticker/:topic" element={<StockSubAnalysisPage />} />
              <Route path="/crypto-asset/:slug" element={<CryptoSeoPage />} />
              <Route path="/etf/:ticker" element={<EtfSeoPage />} />
              <Route path="/indices/:slug" element={<IndexSeoPage />} />
              <Route path="/indicator/:slug" element={<IndicatorSeoPage />} />
              <Route path="/strategy/:slug" element={<StrategySeoPage />} />
              <Route path="/sector/:slug" element={<SectorSeoPage />} />
              <Route path="/exchange/:slug" element={<ExchangeSeoPage />} />
              <Route path="/market/:region" element={<MarketSeoPage />} />
              <Route path="/compare/:pair" element={<CompareSeoPage />} />
              <Route path="/directory" element={<DirectoryIndexPage />} />
              <Route path="/directory/:slug" element={<DirectoryListPage />} />
              <Route path="/directory/:slug/page/:page" element={<DirectoryListPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/editorial-policy" element={<EditorialPolicyPage />} />
              <Route path="/privacy" element={<PublicPrivacyPage />} />
              <Route path="/terms" element={<PublicTermsPage />} />
              <Route path="/disclaimer" element={<PublicDisclaimerPage />} />
              <Route path="/learn" element={<SeoHomePage variant="learn" />} />
              <Route path="/" element={<SeoHomePage variant="home" />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </StaticRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </HelmetProvider>,
  );

  const { helmet } = helmetContext;
  const head = [
    helmet?.title?.toString() ?? "",
    helmet?.meta?.toString() ?? "",
    helmet?.link?.toString() ?? "",
    helmet?.script?.toString() ?? "",
  ]
    .filter(Boolean)
    .join("\n    ");

  return { html, head };
}
