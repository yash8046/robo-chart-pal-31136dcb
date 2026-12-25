import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Activity, Bitcoin, Briefcase, Wrench, GitBranch } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { Capacitor } from '@capacitor/core';

// Cache once — Capacitor platform never changes at runtime.
const IS_NATIVE = Capacitor.isNativePlatform();

// Five slots: Charts is grouped under Tools (the Tools hub opens it first), so the
// bar is not crowded on phones. `match` lists every route a tab owns.
const tabs = [
  { to: '/', label: 'Stocks', icon: Activity, match: ['/'] },
  { to: '/crypto', label: 'Crypto', icon: Bitcoin, match: ['/crypto'] },
  { to: '/fno', label: 'F&O', icon: GitBranch, match: ['/fno'] },
  { to: '/tools', label: 'Tools', icon: Wrench, match: ['/tools', '/charts', '/backtest', '/strategy-builder'] },
  { to: '/portfolio', label: 'Portfolio', icon: Briefcase, match: ['/portfolio'] },
];

const tabOwns = (match: string[], pathname: string) =>
  match.some(route => route === '/' ? pathname === '/' : pathname === route || pathname.startsWith(`${route}/`));

export default function MobileBottomNav() {
  const isMobile = useIsMobile();
  const location = useLocation();
  const { user, isGuest } = useAuth();
  const cryptoEnabled = useFeatureEnabled('crypto_enabled');
  const fnoEnabled = useFeatureEnabled('fno_enabled', true);
  const visibleTabs = tabs.filter((tab) => (cryptoEnabled || tab.to !== '/crypto') && (fnoEnabled || tab.to !== '/fno'));

  const hiddenRoutes = ['/login', '/auth', '/reset-password', '/verify-email'];
  const isHidden =
    (!user && !isGuest) ||
    hiddenRoutes.includes(location.pathname) ||
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/stock/') ||
    /^\/crypto\/[^/]+/.test(location.pathname);

  // Hide when charts page enters fullscreen OR a bottom sheet is open
  // (body classes are toggled by ChartsPage and TradeBottomSheet/CryptoTradeBottomSheet).
  const [bodyHidden, setBodyHidden] = useState(false);
  useEffect(() => {
    const check = () => {
      const cls = document.body.classList;
      setBodyHidden(cls.contains('charts-fullscreen') || cls.contains('sheet-open') || cls.contains('fno-terminal-open'));
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  if (!isMobile || isHidden || bodyHidden) return null;

  return (
    <div
      data-mobile-bottom-nav
      // Native ad overlays sit above the WebView: registering the tab bar as a
      // safe zone makes them clip themselves above it, so no ad can ever paint
      // over or swallow taps on the bottom navigation.
      data-ad-safe-zone="bottom-nav"
      className="fixed bottom-0 left-0 right-0 z-[150] flex justify-center px-3 sm:px-5 pointer-events-none"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 10px)' }}
    >
      <nav
        data-tour="bottom-nav"
        className="pointer-events-auto relative w-full max-w-[430px] sm:max-w-[560px] lg:max-w-[620px] rounded-full overflow-hidden"
        style={{
          // On Android WebView, backdrop-filter rasterizes on the main thread
          // every frame the nav is on screen — that's the #1 cause of delayed
          // tap response. Use a solid background on native, glass on web.
          background: IS_NATIVE
            ? 'hsl(var(--card))'
            : 'linear-gradient(180deg, hsl(var(--card) / 0.78) 0%, hsl(var(--background) / 0.9) 100%)',
          backdropFilter: IS_NATIVE ? 'none' : 'blur(36px) saturate(1.8)',
          WebkitBackdropFilter: IS_NATIVE ? 'none' : 'blur(36px) saturate(1.8)',
          border: '1px solid hsl(var(--border) / 0.22)',
          boxShadow: IS_NATIVE
            ? '0 6px 20px hsl(var(--background) / 0.45)'
            : '0 12px 40px hsl(var(--background) / 0.55), 0 2px 12px hsl(var(--background) / 0.35), inset 0 1px 0 hsl(var(--foreground) / 0.06), inset 0 -1px 0 hsl(var(--background) / 0.4)',
        }}
      >
        {/* Subtle top highlight */}
        <div
          className="absolute inset-x-6 top-0 h-px"
          style={{ background: 'linear-gradient(90deg, transparent, hsl(var(--primary) / 0.28), transparent)' }}
        />

        {(() => {
          // -1 on pages no tab owns (Credits, Settings, SIP…): no tab is highlighted.
          const activeIndex = visibleTabs.findIndex((tab) => tabOwns(tab.match, location.pathname));
          const n = visibleTabs.length;
          return (
            <div className="relative flex items-stretch px-1.5 py-1.5 sm:px-2 sm:py-2">
              {/* Sliding active pill — single element that translates between tabs */}
              <div
                aria-hidden
                className="absolute top-1.5 bottom-1.5 sm:top-2 sm:bottom-2 rounded-full pointer-events-none"
                style={{
                  left: 'calc(0.375rem + 0.25rem)',
                  width: `calc((100% - 0.75rem) / ${n} - 0.5rem)`,
                  transform: `translateX(calc((100% + 0.5rem) * ${Math.max(0, activeIndex)}))`,
                  opacity: activeIndex < 0 ? 0 : 1,
                  background:
                    'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--accent) / 0.14) 100%)',
                  boxShadow: IS_NATIVE
                    ? 'inset 0 0 0 1px hsl(var(--primary) / 0.28)'
                    : '0 0 24px hsl(var(--primary) / 0.22), inset 0 1px 0 hsl(var(--foreground) / 0.08), inset 0 0 0 1px hsl(var(--primary) / 0.18)',
                  transition:
                    'transform 300ms cubic-bezier(0.32, 0.72, 0, 1), opacity 200ms var(--ease-out-soft)',
                }}
              />
              {visibleTabs.map((tab) => {
                const isActive = tabOwns(tab.match, location.pathname);
                return (
                  <Link
                    key={tab.to}
                    to={tab.to}
                    aria-current={isActive ? 'page' : undefined}
                    className="relative flex-1 flex flex-col items-center justify-center min-h-[52px] sm:min-h-[58px] group anim-press"
                    style={{ WebkitTapHighlightColor: 'transparent', touchAction: 'manipulation' }}
                  >
                    {/* Icon */}
                    <tab.icon
                      className="relative z-10"
                      style={{
                        width: 20,
                        height: 20,
                        color: isActive ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))',
                        filter:
                          isActive && !IS_NATIVE
                            ? 'drop-shadow(0 0 8px hsl(var(--primary) / 0.55))'
                            : 'none',
                        transform: isActive ? 'translateY(-1px) scale(1.1)' : 'none',
                        transition: IS_NATIVE
                          ? 'color 220ms var(--ease-out-soft), transform 220ms var(--ease-out-soft)'
                          : 'color 300ms cubic-bezier(0.4,0,0.2,1), transform 300ms cubic-bezier(0.4,0,0.2,1), filter 300ms cubic-bezier(0.4,0,0.2,1)',
                      }}
                      strokeWidth={isActive ? 2.3 : 1.8}
                    />

                    {/* Label */}
                    <span
                      className="relative z-10 mt-0.5 text-[10px] sm:text-[10.5px] font-semibold transition-colors duration-300 ease-out"
                      style={{
                        color: isActive ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))',
                        opacity: isActive ? 1 : 0.95,
                        fontFamily:
                          '"Inter", -apple-system, "SF Pro Display", system-ui, sans-serif',
                        letterSpacing: 0,
                      }}
                    >
                      {tab.label}
                    </span>

                    {/* Press feedback */}
                    <div
                      className="absolute inset-1 rounded-full opacity-0 group-active:opacity-100 transition-opacity duration-150"
                      style={{ background: 'hsl(var(--primary) / 0.08)' }}
                    />
                  </Link>
                );
              })}
            </div>
          );
        })()}
      </nav>
    </div>
  );
}
