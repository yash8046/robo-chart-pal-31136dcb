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
  ctaHref = "/?app=1#/",
  ctaLabel = "Open Algo Insight app",
}: SeoLayoutProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Liquid-glass floating header: a translucent, blurred capsule that sits
          above the content instead of a flat bordered bar. On mobile the nav
          collapses into a horizontally scrollable pill row. */}
      <header className="sticky top-0 z-40 px-2 pt-2 sm:px-4 sm:pt-3">
        <div className="mx-auto max-w-6xl">
          <div className="glass-nav grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 rounded-[18px] px-2.5 py-2 sm:flex sm:gap-4 sm:rounded-full sm:px-4 sm:py-2.5">
            <Link to="/" className="flex min-w-0 items-center gap-2">
              <BrandLogo className="h-8 w-8 shrink-0 rounded-[9px]" priority />
              <BrandWordmark className="truncate text-[15px] sm:text-base" />
            </Link>

            <nav
              aria-label="Primary"
              className="glass-scroll order-3 col-span-2 -mx-0.5 grid min-w-0 grid-cols-4 items-center gap-1 border-t border-border/50 px-0.5 pt-2 text-[11.5px] sm:order-none sm:col-auto sm:mx-0 sm:flex sm:flex-1 sm:justify-center sm:border-0 sm:px-0 sm:pt-0 sm:text-[13px]"
            >
              {[
                { to: "/market/india", label: "India" },
                { to: "/market/us", label: "US market" },
                { to: "/market/crypto", label: "Crypto" },
                { to: "/learn", label: "Learn" },
                { to: "/directory", label: "Directory", desktopOnly: true },
                { to: "/about", label: "About", desktopOnly: true },
              ].map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  className={`${l.desktopOnly ? "hidden sm:block" : "block"} min-w-0 whitespace-nowrap rounded-full px-1.5 py-2 text-center font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground sm:shrink-0 sm:px-2.5 sm:py-1.5`}
                >
                  {l.label}
                </Link>
              ))}
            </nav>

            <a
              href={ctaHref}
              className="glass-cta hidden min-h-10 shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold text-primary-foreground sm:order-none sm:inline-flex"
            >
              {ctaLabel}
            </a>
            <a
              href={ctaHref}
              aria-label={ctaLabel}
              className="glass-cta order-2 inline-flex min-h-10 shrink-0 items-center rounded-full px-4 py-2 text-[12.5px] font-semibold text-primary-foreground sm:hidden"
            >
              Open app
            </a>
          </div>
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
          © {new Date().getFullYear()} Algo Insight. Algo Insight is not a SEBI-registered investment advisor or SEC-registered broker-dealer. All content is for research and educational purposes only.
        </div>
      </footer>
    </div>
  );
}
