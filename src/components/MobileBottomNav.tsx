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
    <nav className="fixed bottom-0 left-0 right-0 z-[150] glass-card-strong border-0 border-t border-border/15 safe-area-bottom">
      <div className="flex items-stretch">
        {tabs.map((tab) => {
          const isActive = tab.to === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(tab.to);
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 py-2.5 min-h-[56px] transition-all duration-200 active:scale-90 ${
                isActive
                  ? 'text-primary'
                  : 'text-muted-foreground/40'
              }`}
            >
              {isActive && (
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-[3px] rounded-b-full bg-primary shadow-[0_0_8px_hsl(172_66%_50%/0.5)]" />
              )}
              <tab.icon className={`w-5 h-5 transition-transform duration-200 ${isActive ? 'scale-110' : ''}`} />
              <span className={`text-[10px] font-semibold tracking-wide ${isActive ? 'text-primary' : ''}`}>
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
