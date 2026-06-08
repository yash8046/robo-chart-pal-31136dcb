import { useEffect, useState } from 'react';
import { Activity, Zap, BarChart3, Bitcoin, FlaskConical, Blocks, Target } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { useCredits } from '@/hooks/useCredits';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import AchievementIcon from '@/components/AchievementIcon';
import ProfileSidebar from '@/components/ProfileSidebar';
import NotificationCenter from '@/components/NotificationCenter';
import DailyMissionsPopup from '@/components/DailyMissionsPopup';

export default function TopBar() {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const isMobile = useIsMobile();
  const { credits } = useCredits();
  const { missions } = useGamificationContext();
  const isLowCredits = credits !== null && credits <= 4;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [missionsOpen, setMissionsOpen] = useState(false);

  // Auto-show daily missions popup once per local day
  useEffect(() => {
    if (!user || missions.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const key = `missions_popup_shown:${user.id}:${today}`;
    if (localStorage.getItem(key)) return;
    const t = setTimeout(() => {
      setMissionsOpen(true);
      localStorage.setItem(key, '1');
    }, 1200);
    return () => clearTimeout(t);
  }, [user, missions.length]);

  const pendingMissions = missions.filter(m => !m.completed).length;

  const mainNavLinks = [
    { to: '/', label: 'Stock', icon: Activity },
    { to: '/crypto', label: 'Crypto', icon: Bitcoin },
    { to: '/portfolio', label: 'Portfolio', icon: BarChart3 },
    { to: '/backtest', label: 'Backtest', icon: FlaskConical },
    { to: '/strategy-builder', label: 'Strategy', icon: Blocks },
  ];

  const avatarPresetId = user?.user_metadata?.avatar_preset || 'default';
  const avatarPreset = getAvatarPreset(avatarPresetId);

  return (
    <>
      <header className="flex items-center justify-between px-3 sm:px-5 py-2 sm:py-2.5 glass-card-strong border-0 border-b border-border/15 relative pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="p-1 sm:p-1.5 rounded-lg bg-primary/10 shadow-[0_0_12px_hsl(172_66%_50%/0.15)]">
              <Zap className="w-4 sm:w-5 h-4 sm:h-5 text-primary" />
            </div>
            <span className="text-base sm:text-lg font-bold text-foreground tracking-tight">AlgoInsight</span>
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
          {user && missions.length > 0 && (
            <button
              onClick={() => setMissionsOpen(true)}
              className="relative flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 hover:bg-primary/15 transition-all active:scale-90"
              aria-label="Daily missions"
              title="Daily missions"
            >
              <Target className="w-3.5 h-3.5 text-primary" />
              {pendingMissions > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full bg-warning text-[8px] font-bold text-warning-foreground flex items-center justify-center border border-background">
                  {pendingMissions}
                </span>
              )}
            </button>
          )}

          {/* Credit pill */}
          <Link to="/credits" className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full transition-all duration-200 ${
            isLowCredits
              ? 'bg-warning/10 text-warning shadow-[0_0_8px_hsl(38_92%_50%/0.15)]'
              : 'bg-primary/10 text-primary hover:bg-primary/15 hover:shadow-[0_0_8px_hsl(172_66%_50%/0.1)]'
          }`}>
            {isLowCredits && (
              <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
            )}
            <Zap className={`w-3 h-3 ${isLowCredits ? 'text-warning' : 'text-primary'}`} />
            <span className="text-[11px] font-mono font-bold">
              {credits === null ? '…' : credits}
            </span>
          </Link>

          {/* Notification bell + center */}
          <NotificationCenter />

          {/* Profile button - opens sidebar */}
          <button
            onClick={() => setSidebarOpen(true)}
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
      <DailyMissionsPopup open={missionsOpen} onOpenChange={setMissionsOpen} missions={missions} />
    </>
  );
}
