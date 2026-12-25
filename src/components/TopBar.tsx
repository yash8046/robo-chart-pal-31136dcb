import { Activity, BarChart3, Bitcoin, Wrench, Blocks } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import AccountActions from '@/components/home/AccountActions';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

export default function TopBar() {
  const location = useLocation();
  const isMobile = useIsMobile();
  const mainNavLinks = [
    { to: '/', label: 'Stock', icon: Activity },
    { to: '/crypto', label: 'Crypto', icon: Bitcoin },
    { to: '/portfolio', label: 'Portfolio', icon: BarChart3 },
    { to: '/tools', label: 'Tools', icon: Wrench },
    { to: '/strategy-builder', label: 'Strategy', icon: Blocks },
  ];

  return (
      <header
        data-ad-safe-zone-top="app-header"
        className="flex items-center justify-between px-3 sm:px-5 py-2 sm:py-2.5 glass-card-strong border-0 border-b border-border/15 relative pt-[max(0.5rem,env(safe-area-inset-top))]"
      >
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <BrandLogo className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg" priority />
            <BrandWordmark className="text-base sm:text-lg" />
          </div>

          {!isMobile && (
            <>
              <nav className="flex items-center gap-0.5 ml-2">
                {mainNavLinks.map(link => (
                  <Link key={link.to} to={link.to}
                    className={`text-xs px-3 py-1.5 rounded-lg transition-all duration-200 flex items-center gap-1.5 ${
                      location.pathname === link.to
                        ? 'bg-primary/10 text-primary font-semibold shadow-[0_0_8px_hsl(172_66%_50%/0.1)]'
                        : 'text-muted-foreground/60 hover:text-foreground hover:bg-accent/30'
                    }`}>
                    {link.icon && <link.icon className="w-3 h-3" />}
                    {link.label}
                  </Link>
                ))}
              </nav>
              <span className="text-[11px] text-muted-foreground">Practice money</span>
            </>
          )}
        </div>

        <AccountActions />
      </header>
  );
}
