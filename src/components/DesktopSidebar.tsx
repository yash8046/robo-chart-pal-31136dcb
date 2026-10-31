import { Link, useLocation } from 'react-router-dom';
import { Activity, Bitcoin, CandlestickChart, Briefcase, FlaskConical, Blocks, BarChart3, CreditCard, GitBranch } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useFeatureEnabled } from '@/lib/featureFlags';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

const NAV_ITEMS = [
  { to: '/', label: 'Stocks', icon: Activity, group: 'Markets' },
  { to: '/crypto', label: 'Crypto', icon: Bitcoin, group: 'Markets' },
  { to: '/fno', label: 'F&O', icon: GitBranch, group: 'Markets' },
  { to: '/charts', label: 'Charts', icon: CandlestickChart, group: 'Analysis' },
  { to: '/backtest', label: 'Backtest', icon: FlaskConical, group: 'Analysis' },
  { to: '/portfolio', label: 'Portfolio', icon: Briefcase, group: 'Account' },
  { to: '/sip', label: 'SIP Plans', icon: BarChart3, group: 'Account' },
  { to: '/credits', label: 'Credits', icon: CreditCard, group: 'Account' },
];

export default function DesktopSidebar() {
  const location = useLocation();
  const cryptoEnabled = useFeatureEnabled('crypto_enabled');
  const fnoEnabled = useFeatureEnabled('fno_enabled', true);
  const groups = ['Markets', 'Analysis', 'Account'] as const;

  return (
    <>
      <aside className="group/sidebar w-20 hover:w-[280px] focus-within:w-[280px] flex-shrink-0 h-full flex flex-col bg-sidebar/95 backdrop-blur-xl transition-[width] duration-300 ease-out overflow-hidden">
        {/* Logo */}
        <div className="h-[76px] flex items-center px-5 border-b border-sidebar-border/30">
          <BrandLogo className="h-10 w-10 rounded-xl shadow-[0_0_18px_hsl(var(--primary)/0.18)]" priority />
          <div className="ml-3 flex items-center opacity-0 translate-x-2 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0 transition-all duration-200 whitespace-nowrap">
            <BrandWordmark className="text-base" />
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-5 py-5 space-y-5 scrollbar-thin">
          {groups.map(group => (
            <div key={group} className="space-y-2 border-b border-sidebar-border/25 pb-5 last:border-b-0">
              <div className="space-y-1.5">
                {NAV_ITEMS.filter(i => i.group === group && (cryptoEnabled || i.to !== '/crypto') && (fnoEnabled || i.to !== '/fno')).map(item => {
                  const isActive = item.to === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      title={item.label}
                      className={`relative h-12 w-full flex items-center rounded-full text-[13px] font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-primary/12 text-primary shadow-[0_0_20px_hsl(var(--primary)/0.12)]'
                          : 'text-sidebar-foreground/55 hover:text-sidebar-foreground'
                      }`}
                    >
                      <span className={`w-9 h-9 rounded-[10px] flex items-center justify-center flex-shrink-0 transition-all duration-200 ${
                        isActive
                          ? 'bg-primary/10 shadow-[0_0_18px_hsl(var(--primary)/0.16)]'
                          : 'group-hover/sidebar:bg-transparent hover:bg-sidebar-accent/70 hover:scale-105 hover:shadow-[0_0_16px_hsl(var(--primary)/0.10)]'
                      }`}>
                        <item.icon className="w-[18px] h-[18px]" />
                      </span>
                      <span className="ml-3 opacity-0 translate-x-2 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0 transition-all duration-200 whitespace-nowrap">
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

      </aside>
    </>
  );
}
