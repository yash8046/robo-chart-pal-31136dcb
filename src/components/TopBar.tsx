import { Activity, Zap, BarChart3, Bitcoin, LogOut, FlaskConical, Shield, FileText, Blocks, User, Wallet, AlertTriangle, ChevronRight, Sparkles } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { useCredits } from '@/hooks/useCredits';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export default function TopBar() {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const isMobile = useIsMobile();
  const { credits } = useCredits();
  const isLowCredits = credits !== null && credits <= 4;

  const mainNavLinks = [
    { to: '/', label: 'Stock', icon: Activity },
    { to: '/crypto', label: 'Crypto', icon: Bitcoin },
    { to: '/portfolio', label: 'Portfolio', icon: BarChart3 },
    { to: '/backtest', label: 'Backtest', icon: FlaskConical },
    { to: '/strategy-builder', label: 'Strategy', icon: Blocks },
  ];

  const userInitial = user?.email?.charAt(0).toUpperCase() || 'U';

  return (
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

        {/* Credit pill */}
        <Link to="/credits" className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full transition-all duration-200 ${
          isLowCredits
            ? 'bg-warning/10 text-warning shadow-[0_0_8px_hsl(38_92%_50%/0.15)]'
            : 'bg-primary/10 text-primary hover:bg-primary/15 hover:shadow-[0_0_8px_hsl(172_66%_50%/0.1)]'
        }`}>
          {isLowCredits && (
            <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
          )}
          <Wallet className={`w-3 h-3 ${isLowCredits ? 'text-warning' : 'text-primary'}`} />
          <span className="text-[11px] font-mono font-bold">
            {credits === null ? '…' : credits}
          </span>
        </Link>

        {/* Profile menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="relative flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 hover:bg-primary/15 transition-all duration-200 outline-none ring-0 focus:ring-2 focus:ring-primary/20">
              <span className="text-xs font-bold text-primary">{userInitial}</span>
              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-gain border-2 border-background shadow-[0_0_4px_hsl(142_71%_45%/0.4)]" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={8}
            className="w-[280px] sm:w-[300px] p-0 rounded-2xl border border-border/20 glass-card-strong shadow-2xl shadow-black/50 overflow-hidden"
          >
            {/* Profile header */}
            <div className="relative px-5 pt-5 pb-4 bg-gradient-to-br from-primary/8 via-transparent to-transparent">
              <div className="flex items-center gap-3 relative">
                <div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/15">
                  <span className="text-base font-bold text-primary">{userInitial}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {user?.email?.split('@')[0] || 'User'}
                  </p>
                  <p className="text-[11px] text-muted-foreground/50 truncate">{user?.email}</p>
                </div>
              </div>
            </div>

            {/* Credits card */}
            <div className="px-3 py-2">
              <Link
                to="/credits"
                className={`group flex items-center justify-between w-full px-3.5 py-3 rounded-xl transition-all duration-200 active:scale-[0.99] ${
                  isLowCredits
                    ? 'bg-warning/8 hover:bg-warning/12'
                    : 'bg-primary/5 hover:bg-primary/10'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${isLowCredits ? 'bg-warning/10' : 'bg-primary/10'}`}>
                    <Wallet className={`w-4 h-4 ${isLowCredits ? 'text-warning' : 'text-primary'}`} />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-foreground">Credit Balance</p>
                    <p className="text-[10px] text-muted-foreground/50">
                      {isLowCredits ? 'Running low — top up now' : 'Tap to manage credits'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`text-base font-bold font-mono ${isLowCredits ? 'text-warning' : 'text-primary'}`}>
                    {credits === null ? '…' : credits}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>
            </div>

            {/* Menu items */}
            <div className="px-3 pb-2 space-y-0.5">
              <ProfileMenuItem to="/disclaimer" icon={AlertTriangle} label="Disclaimer" sublabel="Risk & liability info" iconColor="text-warning" iconBg="bg-warning/8" />
              <ProfileMenuItem to="/privacy" icon={Shield} label="Privacy Policy" sublabel="Data & security" iconColor="text-primary" iconBg="bg-primary/8" />
              <ProfileMenuItem to="/terms" icon={FileText} label="Terms of Service" sublabel="Usage conditions" iconColor="text-gain" iconBg="bg-gain/8" />
            </div>

            {/* Logout */}
            <div className="px-3 pb-3 pt-1">
              <div className="border-t border-border/15 pt-2">
                <button
                  onClick={signOut}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-loss/70 hover:text-loss hover:bg-loss/8 transition-all duration-200 active:scale-[0.98]"
                >
                  <div className="p-1.5 rounded-lg bg-loss/8">
                    <LogOut className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold">Sign Out</span>
                </button>
              </div>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

function ProfileMenuItem({
  to, icon: Icon, label, sublabel, iconColor, iconBg,
}: {
  to: string; icon: React.ElementType; label: string; sublabel: string; iconColor: string; iconBg: string;
}) {
  return (
    <Link
      to={to}
      className="group flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl hover:bg-accent/30 transition-all duration-200 active:scale-[0.98]"
    >
      <div className={`p-1.5 rounded-lg ${iconBg}`}>
        <Icon className={`w-4 h-4 ${iconColor}`} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-foreground">{label}</p>
        <p className="text-[10px] text-muted-foreground/40">{sublabel}</p>
      </div>
      <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30 group-hover:text-muted-foreground/50 group-hover:translate-x-0.5 transition-all" />
    </Link>
  );
}
