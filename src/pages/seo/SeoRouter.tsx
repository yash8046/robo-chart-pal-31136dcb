// SEO surface router (BrowserRouter). Mounted by main.tsx when running on
// the WEB build and the incoming path is the site root or matches a public
// prefix. The native Capacitor build never mounts this — HashRouter
// continues to own the app.
//
// Only the retained core pages have real routes. Every retired bulk-SEO URL
// (stocks, crypto-asset, etf, indices, indicator, strategy, sector, exchange,
// market, compare, directory and all sub-analysis pages) falls through to
// GonePage, which carries noindex so the retired URLs leave the index.

import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Suspense, lazy } from "react";
import CookieNotice from "@/components/CookieNotice";

const SeoHomePage = lazy(() => import("./SeoHomePage"));
const GonePage = lazy(() => import("./GonePage"));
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
          <Route path="/about" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/editorial-policy" element={<EditorialPolicyPage />} />
          <Route path="/privacy" element={<PublicPrivacyPage />} />
          <Route path="/terms" element={<PublicTermsPage />} />
          <Route path="/disclaimer" element={<PublicDisclaimerPage />} />
          <Route path="/learn" element={<SeoHomePage variant="learn" />} />
          <Route path="/" element={<SeoHomePage variant="home" />} />
          {/* Every retired bulk-SEO URL → noindex "page removed" screen */}
          <Route path="*" element={<GonePage />} />
        </Routes>
      </Suspense>
      <CookieNotice />
    </BrowserRouter>
  );
}
