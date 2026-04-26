import { Link, useLocation } from 'react-router-dom';
import { Activity, Bitcoin, CandlestickChart, Briefcase, FlaskConical, Blocks, Zap, BarChart3, CreditCard } from 'lucide-react';
import { useCredits } from '@/hooks/useCredits';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { useAuth } from '@/contexts/AuthContext';
import AchievementIcon from '@/components/AchievementIcon';
import { useState } from 'react';
import ProfileSidebar from '@/components/ProfileSidebar';

const NAV_ITEMS = [
  { to: '/', label: 'Stocks', icon: Activity, group: 'Markets' },
  { to: '/crypto', label: 'Crypto', icon: Bitcoin, group: 'Markets' },
  { to: '/charts', label: 'Charts', icon: CandlestickChart, group: 'Analysis' },
  { to: '/backtest', label: 'Backtest', icon: FlaskConical, group: 'Analysis' },
  { to: '/strategy-builder', label: 'Strategy', icon: Blocks, group: 'Analysis' },
  { to: '/portfolio', label: 'Portfolio', icon: Briefcase, group: 'Account' },
  { to: '/sip', label: 'SIP Plans', icon: BarChart3, group: 'Account' },
  { to: '/credits', label: 'Credits', icon: CreditCard, group: 'Account' },
];

export default function DesktopSidebar() {
  const location = useLocation();
  const { credits } = useCredits();
  const isLowCredits = credits !== null && credits <= 4;
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const avatarPresetId = user?.user_metadata?.avatar_preset || 'default';
  const avatarPreset = getAvatarPreset(avatarPresetId);

  const groups = ['Markets', 'Analysis', 'Account'] as const;
  const displayName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User';

  return (
    <>
      <aside className="group/sidebar w-20 hover:w-[280px] focus-within:w-[280px] flex-shrink-0 h-full flex flex-col border-r border-sidebar-border/40 bg-sidebar/95 backdrop-blur-xl transition-[width] duration-300 ease-out overflow-hidden shadow-[8px_0_32px_hsl(var(--background)/0.35)]">
        {/* Logo */}
        <div className="h-[76px] flex items-center px-5 border-b border-sidebar-border/30">
          <div className="w-10 h-10 rounded-xl bg-primary/10 shadow-[0_0_18px_hsl(var(--primary)/0.18)] flex items-center justify-center flex-shrink-0">
            <Zap className="w-5 h-5 text-primary" />
          </div>
          <div className="ml-3 flex items-center gap-2 opacity-0 translate-x-2 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0 transition-all duration-200 whitespace-nowrap">
            <span className="text-base font-bold text-sidebar-foreground tracking-tight">AlgoInsight</span>
            <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse" />
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-5 py-5 space-y-5 scrollbar-thin">
          {groups.map(group => (
            <div key={group} className="space-y-2 border-b border-sidebar-border/25 pb-5 last:border-b-0">
              <div className="space-y-1.5">
                {NAV_ITEMS.filter(i => i.group === group).map(item => {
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
                        <item.icon className="w-4.5 h-4.5" />
                      </span>
                      <span className="ml-3 opacity-0 translate-x-2 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0 transition-all duration-200 whitespace-nowrap">
                        {item.label}
                      </span>
                      {item.label}
                      {item.to === '/credits' && credits !== null && (
                        <span className={`ml-auto mr-3 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full opacity-0 translate-x-2 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0 transition-all duration-200 ${
                          isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
                        }`}>
                          {credits}
                        </span>
                      )}
                      {item.to === '/credits' && credits !== null && (
                        <span className={`absolute right-1.5 top-1.5 min-w-4 h-4 px-1 rounded-full text-[9px] font-mono font-bold flex items-center justify-center group-hover/sidebar:opacity-0 group-focus-within/sidebar:opacity-0 transition-opacity ${
                          isLowCredits ? 'bg-warning text-background' : 'bg-primary text-primary-foreground'
                        }`}>
                          {credits > 99 ? '99+' : credits}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Profile Footer */}
        <div className="border-t border-sidebar-border/30 p-5">
          <button
            onClick={() => setSidebarOpen(true)}
            title={displayName}
            className="relative w-full h-12 flex items-center rounded-full text-sidebar-foreground/70 hover:text-sidebar-foreground transition-colors"
          >
            <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${avatarPreset.gradient} flex items-center justify-center flex-shrink-0 transition-transform duration-200 hover:scale-105`}>
              <AchievementIcon name={avatarPreset.icon} className="w-4 h-4 text-primary" />
            </div>
            <span className="absolute left-7 top-1.5 w-2 h-2 rounded-full bg-gain ring-2 ring-sidebar" />
            <div className="ml-3 min-w-0 text-left opacity-0 translate-x-2 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0 transition-all duration-200">
              <p className="text-sm font-semibold text-sidebar-foreground truncate whitespace-nowrap">
                {displayName}
              </p>
            </div>
          </button>
        </div>
      </aside>
      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </>
  );
}
