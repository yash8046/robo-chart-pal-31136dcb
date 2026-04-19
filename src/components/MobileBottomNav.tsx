import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Activity, Bitcoin, CandlestickChart, Briefcase, FlaskConical } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/contexts/AuthContext';

const tabs = [
  { to: '/', label: 'Stocks', icon: Activity },
  { to: '/crypto', label: 'Crypto', icon: Bitcoin },
  { to: '/charts', label: 'Charts', icon: CandlestickChart },
  { to: '/backtest', label: 'Backtest', icon: FlaskConical },
  { to: '/portfolio', label: 'Portfolio', icon: Briefcase },
];

export default function MobileBottomNav() {
  const isMobile = useIsMobile();
  const location = useLocation();
  const { user } = useAuth();

  const hiddenRoutes = ['/reset-password'];
  const isHidden =
    !user ||
    hiddenRoutes.includes(location.pathname) ||
    location.pathname.startsWith('/stock/') ||
    /^\/crypto\/[^/]+/.test(location.pathname);

  // Hide when charts page enters fullscreen (body class toggled by ChartsPage)
  const [chartsFullscreen, setChartsFullscreen] = useState(false);
  useEffect(() => {
    const check = () => setChartsFullscreen(document.body.classList.contains('charts-fullscreen'));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  if (!isMobile || isHidden || chartsFullscreen) return null;

  return (
    <div
      data-mobile-bottom-nav
      className="fixed bottom-0 left-0 right-0 z-[150] flex justify-center px-4 pointer-events-none"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 10px)' }}
    >
      <nav
        className="pointer-events-auto relative w-full max-w-[420px] rounded-full overflow-hidden"
        style={{
          background: 'linear-gradient(180deg, rgba(15, 21, 37, 0.78) 0%, rgba(11, 15, 26, 0.88) 100%)',
          backdropFilter: 'blur(36px) saturate(1.8)',
          WebkitBackdropFilter: 'blur(36px) saturate(1.8)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow:
            '0 12px 40px rgba(0, 0, 0, 0.55), 0 2px 12px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.06), inset 0 -1px 0 rgba(0, 0, 0, 0.4)',
        }}
      >
        {/* Subtle top highlight */}
        <div
          className="absolute inset-x-6 top-0 h-px"
          style={{ background: 'linear-gradient(90deg, transparent, rgba(94, 234, 212, 0.25), transparent)' }}
        />

        <div className="flex items-stretch px-1.5 py-1.5">
          {tabs.map((tab) => {
            const isActive = tab.to === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className="relative flex-1 flex flex-col items-center justify-center min-h-[52px] group"
                style={{ WebkitTapHighlightColor: 'transparent' }}
              >
                {/* Active glowing pill */}
                <div
                  className="absolute inset-x-1 inset-y-0.5 rounded-full transition-all duration-300 ease-out"
                  style={{
                    background: isActive
                      ? 'linear-gradient(135deg, rgba(94, 234, 212, 0.18) 0%, rgba(99, 102, 241, 0.14) 50%, rgba(168, 85, 247, 0.12) 100%)'
                      : 'transparent',
                    boxShadow: isActive
                      ? '0 0 24px rgba(94, 234, 212, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.08), inset 0 0 0 1px rgba(94, 234, 212, 0.18)'
                      : 'none',
                    opacity: isActive ? 1 : 0,
                    transform: isActive ? 'scale(1)' : 'scale(0.85)',
                  }}
                />

                {/* Icon */}
                <tab.icon
                  className="relative z-10 transition-all duration-300 ease-out"
                  style={{
                    width: isActive ? 22 : 20,
                    height: isActive ? 22 : 20,
                    color: isActive ? 'rgb(94, 234, 212)' : 'rgba(180, 195, 220, 0.45)',
                    filter: isActive ? 'drop-shadow(0 0 8px rgba(94, 234, 212, 0.55))' : 'none',
                    transform: `translateY(${isActive ? -1 : 0}px)`,
                  }}
                  strokeWidth={isActive ? 2.3 : 1.8}
                />

                {/* Label */}
                <span
                  className="relative z-10 mt-0.5 text-[9.5px] font-semibold tracking-wide transition-all duration-300 ease-out"
                  style={{
                    color: isActive ? 'rgb(94, 234, 212)' : 'rgba(180, 195, 220, 0.4)',
                    opacity: isActive ? 1 : 0.85,
                    fontFamily: '"Inter", -apple-system, "SF Pro Display", system-ui, sans-serif',
                    letterSpacing: '0.02em',
                  }}
                >
                  {tab.label}
                </span>

                {/* Press feedback */}
                <div
                  className="absolute inset-1 rounded-full opacity-0 group-active:opacity-100 transition-opacity duration-150"
                  style={{ background: 'rgba(94, 234, 212, 0.08)' }}
                />
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
