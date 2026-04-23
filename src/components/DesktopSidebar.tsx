import { Link, useLocation } from 'react-router-dom';
import { Activity, Bitcoin, CandlestickChart, Briefcase, FlaskConical, Blocks, Zap, BarChart3, CreditCard, Settings } from 'lucide-react';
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

  return (
    <>
      <aside className="w-[220px] flex-shrink-0 h-full flex flex-col border-r border-border/10 bg-card/20 backdrop-blur-xl">
        {/* Logo */}
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border/10">
          <div className="p-1.5 rounded-lg bg-primary/10 shadow-[0_0_12px_hsl(172_66%_50%/0.15)]">
            <Zap className="w-5 h-5 text-primary" />
          </div>
          <div>
            <span className="text-base font-bold text-foreground tracking-tight">AlgoInsight</span>
            <div className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse" />
              <span className="text-[9px] text-gain/70 font-mono">Live</span>
              <span className="text-[9px] ml-1 px-1.5 py-0.5 rounded bg-warning/8 text-warning/70 font-semibold">SIM</span>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-4">
          {groups.map(group => (
            <div key={group}>
              <p className="text-[10px] text-muted-foreground/40 font-semibold uppercase tracking-wider px-2 mb-1.5">{group}</p>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter(i => i.group === group).map(item => {
                  const isActive = item.to === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-primary/12 text-primary shadow-[0_0_8px_hsl(172_66%_50%/0.08)]'
                          : 'text-muted-foreground/60 hover:text-foreground hover:bg-accent/20'
                      }`}
                    >
                      <item.icon className={`w-4 h-4 ${isActive ? 'text-primary' : ''}`} />
                      {item.label}
                      {item.to === '/credits' && credits !== null && (
                        <span className={`ml-auto text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                          isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'
                        }`}>
                          {credits}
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
        <div className="border-t border-border/10 p-3">
          <button
            onClick={() => setSidebarOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-accent/20 transition-colors"
          >
            <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${avatarPreset.gradient} flex items-center justify-center flex-shrink-0`}>
              <AchievementIcon name={avatarPreset.icon} className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0 text-left">
              <p className="text-xs font-semibold text-foreground truncate">
                {user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'}
              </p>
              <p className="text-[10px] text-muted-foreground/50 truncate">{user?.email}</p>
            </div>
          </button>
        </div>
      </aside>
      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </>
  );
}
