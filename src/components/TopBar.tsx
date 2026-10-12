import { useState } from 'react';
import { Activity, Zap, BarChart3, Bitcoin, FlaskConical, Blocks, Newspaper } from 'lucide-react';
import { promptAuth } from '@/lib/guestMode';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { useCredits } from '@/hooks/useCredits';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import AchievementIcon from '@/components/AchievementIcon';
import ProfileSidebar from '@/components/ProfileSidebar';
import NotificationCenter from '@/components/NotificationCenter';
import DailyMissionsButton from '@/components/DailyMissionsButton';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

export default function TopBar() {
  const location = useLocation();
  const { user, signOut, isGuest } = useAuth();
  const isMobile = useIsMobile();
  const { credits } = useCredits();
  const isLowCredits = credits !== null && credits <= 4;
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const mainNavLinks = [
    { to: '/', label: 'Stock', icon: Activity },
    { to: '/crypto', label: 'Crypto', icon: Bitcoin },
    { to: '/portfolio', label: 'Portfolio', icon: BarChart3 },
    { to: '/backtest', label: 'Backtest', icon: FlaskConical },
    { to: '/strategy-builder', label: 'Strategy', icon: Blocks },
    { to: '/news', label: 'News', icon: Newspaper },
  ];

  const avatarPresetId = getCurrentAvatarPresetId(user);
  const avatarPreset = getAvatarPreset(avatarPresetId);

  return (
    <>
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
              <span className="text-[9px] px-2 py-0.5 rounded-full bg-warning/8 text-warning/70 font-semibold">
                SIM
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          {!isMobile && (
            <div className="flex items-center gap-1.5 text-[10px] text-gain/70">
              <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
              <span className="font-mono">Live</span>
            </div>
          )}

          {/* Daily Missions button */}
          <DailyMissionsButton />

          {/* Credit pill */}
          <Link to="/credits" className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full transition-all duration-200 ${
            isLowCredits
              ? 'bg-warning/10 text-warning shadow-[0_0_8px_hsl(38_92%_50%/0.15)]'
              : 'bg-primary/10 text-primary hover:bg-primary/15 hover:shadow-[0_0_8px_hsl(172_66%_50%/0.1)]'
          }`}>
            {isLowCredits && (
              <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
            )}
            <Zap className={`shrink-0 w-3 h-3 ${isLowCredits ? 'text-warning' : 'text-primary'}`} />
            <span className="text-[11px] font-mono font-bold leading-none">
              {credits === null ? '…' : credits}
            </span>
          </Link>

          {/* Notification bell + center */}
          <NotificationCenter />

          {/* Profile button - opens sidebar or auth prompt */}
          <button
            onClick={() => {
              if (!user || isGuest) {
                promptAuth('Profile', 'Sign in to view your profile, track your progress, and manage settings.');
                return;
              }
              setSidebarOpen(true);
            }}
            className="relative flex items-center justify-center w-8 h-8 rounded-full active:scale-90 transition-all duration-200"
            style={{
              background: 'hsl(var(--primary) / 0.15)',
            }}
          >
            <div className={`w-full h-full rounded-full bg-gradient-to-br ${avatarPreset.gradient} flex items-center justify-center`}>
              <AchievementIcon name={avatarPreset.icon} className="w-4 h-4 text-primary" />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-background shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
          </button>
        </div>
      </header>

      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </>
  );
}
