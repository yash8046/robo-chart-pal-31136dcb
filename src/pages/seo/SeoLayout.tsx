// Shared visual shell for every SEO landing page. Lightweight — no auth, no
// heavy widgets — so pages hydrate quickly on cold visits from Google.
// The header CTAs funnel visitors into the authenticated app (which lives
// on the HashRouter surface at "/#/…").

import { Link } from "react-router-dom";
import { ReactNode, useState } from "react";
import { Menu, X, Sun, Moon } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { StoreLinks } from "@/components/landing/StoreLinks";
import { WEB_APP_URL } from "@/lib/storeLinks";
import "@/styles/website.css";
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
  ctaHref = WEB_APP_URL,
  ctaLabel = "Open AlgoInsight",
}: SeoLayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const navigation = [
    { to: '/market/india', label: 'India' }, { to: '/market/us', label: 'US Market' },
    { to: '/market/crypto', label: 'Crypto' }, { to: '/learn', label: 'Learn' },
    { to: '/directory', label: 'Directory' }, { to: '/about', label: 'About' },
  ];
  return (
    <div className="website min-h-screen bg-background text-foreground">
      {/* Liquid-glass floating header: a translucent, blurred capsule that sits
          above the content instead of a flat bordered bar. On mobile the nav
          collapses into a horizontally scrollable pill row. */}
      <header className="website-header sticky top-0 z-40">
        <div className="website-container">
          <div className="flex h-[76px] items-center gap-3 lg:gap-6">
            <Link to="/" className="flex min-w-0 items-center gap-2">
              <BrandLogo className="h-9 w-9 shrink-0 rounded-lg" priority />
              <BrandWordmark className="truncate text-lg" />
            </Link>

            <nav
              aria-label="Primary"
              className="hidden lg:flex flex-1 justify-center gap-5 text-[13px]"
            >
              {navigation.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  className="py-3 font-medium text-muted-foreground hover:text-foreground"
                >
                  {l.label}
                </Link>
              ))}
            </nav>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button variant="ghost" size="icon" className="h-11 w-11 hidden sm:inline-flex" aria-label={resolvedTheme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}><Sun className="hidden dark:block" /><Moon className="dark:hidden" /></Button>
              <Button asChild className="website-button h-11 px-4 text-xs sm:text-sm"><a href={ctaHref}><span className="hidden sm:inline">{ctaLabel}</span><span className="sm:hidden">Open app</span></a></Button>
              <Button variant="ghost" size="icon" className="h-11 w-11 lg:hidden" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="website-menu" onClick={() => setMenuOpen(!menuOpen)} onKeyDown={event => { if (event.key === 'Escape') setMenuOpen(false); }}>{menuOpen ? <X /> : <Menu />}</Button>
            </div>
          </div>
          {menuOpen && <nav id="website-menu" aria-label="Mobile navigation" className="grid grid-cols-2 border-t border-border py-3 lg:hidden">{navigation.map(item => <Link key={item.to} to={item.to} onClick={() => setMenuOpen(false)} className="py-3 text-sm text-muted-foreground hover:text-foreground">{item.label}</Link>)}<Button variant="ghost" className="justify-start px-0 h-11" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>{resolvedTheme === 'dark' ? <Sun /> : <Moon />} {resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}</Button></nav>}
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

      <main className="website-container py-6">{children}</main>

      <footer className="mt-12 border-t border-border/60 py-8 text-sm text-muted-foreground">
        <div className="website-container grid gap-8 md:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <BrandWordmark className="mb-2" />
            <p className="max-w-xs text-xs">AI-powered market research and paper trading for stocks, ETFs, indices and crypto. Not investment advice.</p>
            <div className="mt-5"><StoreLinks /></div>
          </div>
          <div>
            <div className="font-semibold text-foreground mb-2">Product</div>
            <ul className="space-y-1 text-xs">
              <li><Link to="/learn">Learn hub</Link></li>
              <li><a href="/?app=1#/">Open the app</a></li>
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
        <div className="website-container mt-8 text-[11px] text-muted-foreground">
          © {new Date().getFullYear()} AlgoInsight. AlgoInsight is not a SEBI-registered investment advisor or SEC-registered broker-dealer. All content is for research and educational purposes only.
        </div>
      </footer>
    </div>
  );
}
