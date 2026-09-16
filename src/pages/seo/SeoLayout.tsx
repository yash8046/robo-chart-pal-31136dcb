// Shared visual shell for every SEO landing page. Lightweight — no auth, no
// heavy widgets — so pages hydrate quickly on cold visits from Google.
// The header CTAs funnel visitors into the authenticated app (which lives
// on the HashRouter surface at "/#/…").

import { Link } from "react-router-dom";
import { ReactNode } from "react";
import type { BreadcrumbCrumb } from "@/lib/seo/schema";
import BrandLogo from "@/components/BrandLogo";
import BrandWordmark from "@/components/BrandWordmark";

interface SeoLayoutProps {
  children: ReactNode;
  breadcrumbs?: BreadcrumbCrumb[];
  ctaHref?: string;      // deep link to the authenticated app (defaults to /#/)
  ctaLabel?: string;
}

export function SeoLayout({
  children,
  breadcrumbs = [],
  ctaHref = "/#/",
  ctaLabel = "Open AlgoInsight app",
}: SeoLayoutProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/60 bg-background/80 backdrop-blur sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2">
            <BrandLogo className="h-7 w-7 rounded-md" priority />
            <BrandWordmark />
          </Link>
          <nav aria-label="Primary" className="hidden md:flex items-center gap-5 text-sm text-muted-foreground">
            <Link to="/market/india" className="hover:text-foreground">Indian market</Link>
            <Link to="/market/us" className="hover:text-foreground">US market</Link>
            <Link to="/market/crypto" className="hover:text-foreground">Crypto</Link>
            <Link to="/learn" className="hover:text-foreground">Learn</Link>
            <Link to="/directory" className="hover:text-foreground">Directory</Link>
            <Link to="/about" className="hover:text-foreground">About</Link>
          </nav>
          <a
            href={ctaHref}
            className="inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            {ctaLabel}
          </a>
        </div>
      </header>

      {breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="max-w-6xl mx-auto px-4 pt-4 text-xs text-muted-foreground">
          <ol className="flex flex-wrap gap-1.5">
            {breadcrumbs.map((c, i) => {
              const isLast = i === breadcrumbs.length - 1;
              const relative = c.url.startsWith("http")
                ? c.url.replace(/^https?:\/\/[^/]+/, "") || "/"
                : c.url;
              return (
                <li key={c.url} className="flex items-center gap-1.5">
                  {isLast ? (
                    <span aria-current="page" className="text-foreground">{c.name}</span>
                  ) : (
                    <Link to={relative} className="hover:text-foreground">{c.name}</Link>
                  )}
                  {!isLast && <span>›</span>}
                </li>
              );
            })}
          </ol>
        </nav>
      )}

      <main className="max-w-6xl mx-auto px-4 py-6">{children}</main>

      <footer className="mt-12 border-t border-border/60 py-8 text-sm text-muted-foreground">
        <div className="max-w-6xl mx-auto px-4 grid gap-6 md:grid-cols-4">
          <div>
            <BrandWordmark className="mb-2" />
            <p className="max-w-xs text-xs">AI-powered market research and paper trading for stocks, ETFs, indices and crypto. Not investment advice.</p>
          </div>
          <div>
            <div className="font-semibold text-foreground mb-2">Markets</div>
            <ul className="space-y-1 text-xs">
              <li><Link to="/market/us">US market</Link></li>
              <li><Link to="/market/india">Indian market</Link></li>
              <li><Link to="/market/crypto">Crypto</Link></li>
            </ul>
          </div>
          <div>
            <div className="font-semibold text-foreground mb-2">Learn & browse</div>
            <ul className="space-y-1 text-xs">
              <li><Link to="/learn">Learn hub</Link></li>
              <li><Link to="/directory">Full directory</Link></li>
              <li><Link to="/directory/stocks-india">All Indian stocks</Link></li>
              <li><Link to="/directory/stocks-us">All US stocks</Link></li>
              <li><Link to="/directory/crypto">All cryptocurrencies</Link></li>
              <li><Link to="/indicator/rsi">RSI</Link></li>
              <li><Link to="/strategy/golden-cross">Golden Cross</Link></li>
            </ul>
          </div>
          <div>
            <div className="font-semibold text-foreground mb-2">Company</div>
            <ul className="space-y-1 text-xs">
              <li><Link to="/about">About us</Link></li>
              <li><Link to="/contact">Contact</Link></li>
              <li><Link to="/editorial-policy">Editorial & AI policy</Link></li>
              <li><Link to="/disclaimer">Disclaimer</Link></li>
              <li><Link to="/privacy">Privacy policy</Link></li>
              <li><Link to="/terms">Terms of service</Link></li>
              <li><a href="/sitemap.xml">Sitemap</a></li>
            </ul>
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 mt-6 text-[11px] text-muted-foreground/80">
          © {new Date().getFullYear()} AlgoInsight. AlgoInsight is not a SEBI-registered investment advisor or SEC-registered broker-dealer. All content is for research and educational purposes only.
        </div>
      </footer>
    </div>
  );
}
