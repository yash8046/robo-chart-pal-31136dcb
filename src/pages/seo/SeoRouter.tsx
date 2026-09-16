// SEO surface router (BrowserRouter). Mounted by main.tsx when running on
// the WEB build and the incoming path is the site root or matches an SEO
// prefix. The native Capacitor build never mounts this — HashRouter
// continues to own the app.

import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Suspense, lazy } from "react";
import CookieNotice from "@/components/CookieNotice";

const StockSeoPage = lazy(() => import("./StockSeoPage"));
const StockSubAnalysisPage = lazy(() => import("./StockSubAnalysisPage"));
const CryptoSeoPage = lazy(() => import("./CryptoSeoPage"));
const SeoHomePage = lazy(() => import("./SeoHomePage"));

// Combine multi-export modules through a small wrapper each so lazy() can
// consume them.
const IndexSeoPage = lazy(() =>
  import("./IndexAndEtfSeoPage").then((m) => ({ default: m.IndexSeoPage })),
);
const EtfSeoPage = lazy(() =>
  import("./IndexAndEtfSeoPage").then((m) => ({ default: m.EtfSeoPage })),
);
const IndicatorSeoPage = lazy(() =>
  import("./EducationalSeoPages").then((m) => ({ default: m.IndicatorSeoPage })),
);
const StrategySeoPage = lazy(() =>
  import("./EducationalSeoPages").then((m) => ({ default: m.StrategySeoPage })),
);
const MarketSeoPage = lazy(() =>
  import("./HubSeoPages").then((m) => ({ default: m.MarketSeoPage })),
);
const SectorSeoPage = lazy(() =>
  import("./HubSeoPages").then((m) => ({ default: m.SectorSeoPage })),
);
const ExchangeSeoPage = lazy(() =>
  import("./HubSeoPages").then((m) => ({ default: m.ExchangeSeoPage })),
);
const CompareSeoPage = lazy(() =>
  import("./HubSeoPages").then((m) => ({ default: m.CompareSeoPage })),
);
const DirectoryIndexPage = lazy(() =>
  import("./DirectoryPages").then((m) => ({ default: m.DirectoryIndexPage })),
);
const DirectoryListPage = lazy(() =>
  import("./DirectoryPages").then((m) => ({ default: m.DirectoryListPage })),
);
const AboutPage = lazy(() => import("./PolicyPages").then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import("./PolicyPages").then((m) => ({ default: m.ContactPage })));
const EditorialPolicyPage = lazy(() =>
  import("./PolicyPages").then((m) => ({ default: m.EditorialPolicyPage })),
);
const PublicPrivacyPage = lazy(() =>
  import("./PolicyPages").then((m) => ({ default: m.PublicPrivacyPage })),
);
const PublicTermsPage = lazy(() =>
  import("./PolicyPages").then((m) => ({ default: m.PublicTermsPage })),
);
const PublicDisclaimerPage = lazy(() =>
  import("./PolicyPages").then((m) => ({ default: m.PublicDisclaimerPage })),
);

function LoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground">
      <div className="animate-pulse text-sm">Loading…</div>
    </div>
  );
}

export default function SeoRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingFallback />}>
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
          {/* Any SEO-shell path we don't have a template for yet → home */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <CookieNotice />
    </BrowserRouter>
  );
}
