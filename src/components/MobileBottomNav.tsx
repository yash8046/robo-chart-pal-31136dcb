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
  const isHidden = !user || hiddenRoutes.includes(location.pathname) || location.pathname.startsWith('/stock/');

  if (!isMobile || isHidden) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-[150] px-3 safe-area-bottom" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 8px)' }}>
      <nav
        className="mx-auto max-w-md rounded-2xl overflow-hidden"
        style={{
          background: 'hsl(222 41% 9% / 0.7)',
          backdropFilter: 'blur(28px) saturate(1.6)',
          WebkitBackdropFilter: 'blur(28px) saturate(1.6)',
          border: '1px solid hsl(222 30% 100% / 0.08)',
          boxShadow: '0 8px 32px hsl(0 0% 0% / 0.35), 0 2px 8px hsl(0 0% 0% / 0.2), inset 0 1px 0 hsl(0 0% 100% / 0.04)',
        }}
      >
        <div className="flex items-stretch">
          {tabs.map((tab) => {
            const isActive = tab.to === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className="relative flex-1 flex flex-col items-center justify-center py-2 min-h-[54px] group"
                style={{ WebkitTapHighlightColor: 'transparent' }}
              >
                {/* Active glow pill behind icon */}
                <div
                  className="absolute inset-x-1.5 top-1 bottom-1 rounded-xl transition-all duration-300 ease-out"
                  style={{
                    background: isActive
                      ? 'linear-gradient(135deg, hsl(172 66% 50% / 0.12), hsl(190 70% 50% / 0.08))'
                      : 'transparent',
                    boxShadow: isActive
                      ? '0 0 16px hsl(172 66% 50% / 0.12), inset 0 1px 0 hsl(172 66% 50% / 0.06)'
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
                    color: isActive ? 'hsl(172 66% 55%)' : 'hsl(215 15% 40%)',
                    filter: isActive ? 'drop-shadow(0 0 6px hsl(172 66% 50% / 0.4))' : 'none',
                    transform: `scale(${isActive ? 1 : 1}) translateY(${isActive ? -1 : 0}px)`,
                  }}
                  strokeWidth={isActive ? 2.2 : 1.8}
                />

                {/* Label */}
                <span
                  className="relative z-10 mt-0.5 text-[10px] font-semibold tracking-wide transition-all duration-300 ease-out"
                  style={{
                    color: isActive ? 'hsl(172 66% 60%)' : 'hsl(215 15% 35%)',
                    opacity: isActive ? 1 : 0.7,
                    transform: `translateY(${isActive ? -0.5 : 0}px)`,
                  }}
                >
                  {tab.label}
                </span>

                {/* Press feedback overlay */}
                <div className="absolute inset-0 rounded-xl opacity-0 group-active:opacity-100 transition-opacity duration-150"
                  style={{ background: 'hsl(172 66% 50% / 0.06)' }}
                />
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
