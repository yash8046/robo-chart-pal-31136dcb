// Shown for every retired programmatic-SEO URL (~1,005 bulk-generated asset,
// directory and sub-analysis pages removed after the AdSense low-value-content
// review). The hosting platform serves the SPA with HTTP 200 for unknown
// paths and offers no redirect/edge rules, so a real 410/404 status is not
// possible here; this page carries `noindex,follow` so search engines drop
// the retired URLs from the index instead of treating them as live content.

import { Link } from "react-router-dom";
import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";

export default function GonePage() {
  return (
    <SeoLayout>
      <SeoHead
        title="This page has been removed — AlgoInsight"
        description="This page was part of an older automatically generated section of AlgoInsight and has been permanently removed."
        pathname={typeof window !== "undefined" ? window.location.pathname : "/"}
        noindex
      />
      <div className="py-16 sm:py-24 max-w-2xl">
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight">This page has been removed</h1>
        <p className="mt-4 text-muted-foreground leading-relaxed">
          This page was part of an older automatically generated section of the website. We removed that
          collection because it did not meet our quality bar — every page we keep is written to be genuinely
          useful, not just to exist.
        </p>
        <p className="mt-3 text-muted-foreground leading-relaxed">
          The AlgoInsight app itself — live charts, paper trading, AI insights and backtesting — is fully
          available and unchanged.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            to="/"
            className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            Go to the homepage
          </Link>
          <Link
            to="/learn"
            className="inline-flex h-12 items-center justify-center rounded-full border border-border px-6 text-sm font-medium transition-colors hover:bg-muted/60"
          >
            Browse the Learn hub
          </Link>
          <a
            href="/?app=1#/"
            className="inline-flex h-12 items-center justify-center rounded-full border border-border px-6 text-sm font-medium transition-colors hover:bg-muted/60"
          >
            Open the app
          </a>
        </div>
      </div>
    </SeoLayout>
  );
}
