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
    <header className="flex items-center justify-between px-3 sm:px-5 py-2 sm:py-2.5 bg-card border-b border-border relative pt-[max(0.5rem,env(safe-area-inset-top))]">
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="p-1 sm:p-1.5 rounded-md bg-primary/20">
            <Zap className="w-4 sm:w-5 h-4 sm:h-5 text-primary" />
          </div>
          <span className="text-base sm:text-lg font-bold text-foreground tracking-tight">AlgoInsight</span>
        </div>

        {!isMobile && (
          <>
            <nav className="flex items-center gap-1 ml-2">
              {mainNavLinks.map(link => (
                <Link key={link.to} to={link.to}
                  className={`text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1 ${location.pathname === link.to ? 'bg-primary/15 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-accent'}`}>
                  {link.icon && <link.icon className="w-3 h-3" />}
                  {link.label}
                </Link>
              ))}
            </nav>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-warning/10 text-warning font-medium border border-warning/20">
              SIMULATION MODE
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {!isMobile && (
          <div className="flex items-center gap-1.5 text-[11px] text-gain">
            <Activity className="w-3.5 h-3.5" />
            <span className="font-mono">Live Data</span>
          </div>
        )}

        {/* Credit badge */}
        <Link to="/credits" className={`relative flex items-center gap-1 px-2 py-1 rounded-md border transition-colors hover:bg-accent ${isLowCredits ? 'border-warning/40 bg-warning/10' : 'border-primary/20 bg-primary/5'}`}>
          {isLowCredits && (
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-warning pulse" />
          )}
          <Wallet className={`w-3.5 h-3.5 ${isLowCredits ? 'text-warning animate-pulse' : 'text-primary'}`} />
          <span className={`text-[11px] font-mono font-bold ${isLowCredits ? 'text-warning' : 'text-primary'}`}>
            {credits === null ? '...' : credits}
          </span>
        </Link>

        {/* Profile menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="relative flex items-center justify-center w-9 h-9 rounded-full bg-gradient-to-br from-primary/30 to-primary/10 border border-primary/20 hover:border-primary/40 hover:from-primary/40 hover:to-primary/20 transition-all duration-200 outline-none ring-0 focus:ring-2 focus:ring-primary/30">
              <span className="text-sm font-bold text-primary">{userInitial}</span>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-card" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={8}
            className="w-[280px] sm:w-[300px] p-0 rounded-xl border border-border/60 bg-card/95 backdrop-blur-xl shadow-2xl shadow-black/40 overflow-hidden"
          >
            {/* Profile header */}
            <div className="relative px-5 pt-5 pb-4 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent">
              <div className="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-full -translate-y-8 translate-x-8 blur-2xl" />
              <div className="flex items-center gap-3 relative">
                <div className="flex items-center justify-center w-11 h-11 rounded-full bg-gradient-to-br from-primary to-primary/60 shadow-lg shadow-primary/20">
                  <span className="text-lg font-bold text-primary-foreground">{userInitial}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {user?.email?.split('@')[0] || 'User'}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">{user?.email}</p>
                </div>
              </div>
            </div>

            {/* Credits card */}
            <div className="px-3 py-2">
              <Link
                to="/credits"
                className={`group flex items-center justify-between w-full px-3.5 py-3 rounded-xl border transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] ${
                  isLowCredits
                    ? 'border-warning/30 bg-gradient-to-r from-warning/10 to-warning/5 hover:border-warning/50'
                    : 'border-primary/20 bg-gradient-to-r from-primary/10 to-primary/5 hover:border-primary/40'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${isLowCredits ? 'bg-warning/15' : 'bg-primary/15'}`}>
                    <Wallet className={`w-4 h-4 ${isLowCredits ? 'text-warning' : 'text-primary'}`} />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-foreground">Credit Balance</p>
                    <p className="text-[10px] text-muted-foreground">
                      {isLowCredits ? 'Running low — top up now' : 'Tap to manage credits'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`text-base font-bold font-mono ${isLowCredits ? 'text-warning' : 'text-primary'}`}>
                    {credits === null ? '...' : credits}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>
            </div>

            {/* Menu items */}
            <div className="px-3 pb-2 space-y-0.5">
              <ProfileMenuItem
                to="/disclaimer"
                icon={AlertTriangle}
                label="Disclaimer"
                sublabel="Risk & liability info"
                iconColor="text-warning"
                iconBg="bg-warning/10"
              />
              <ProfileMenuItem
                to="/privacy"
                icon={Shield}
                label="Privacy Policy"
                sublabel="Data & security"
                iconColor="text-primary"
                iconBg="bg-primary/10"
              />
              <ProfileMenuItem
                to="/terms"
                icon={FileText}
                label="Terms of Service"
                sublabel="Usage conditions"
                iconColor="text-gain"
                iconBg="bg-gain/10"
              />
            </div>

            {/* Logout */}
            <div className="px-3 pb-3 pt-1">
              <div className="border-t border-border/40 pt-2">
                <button
                  onClick={signOut}
                  className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-loss/80 hover:text-loss hover:bg-loss/10 transition-all duration-200 active:scale-[0.98]"
                >
                  <div className="p-1.5 rounded-lg bg-loss/10">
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
  to,
  icon: Icon,
  label,
  sublabel,
  iconColor,
  iconBg,
}: {
  to: string;
  icon: React.ElementType;
  label: string;
  sublabel: string;
  iconColor: string;
  iconBg: string;
}) {
  return (
    <Link
      to={to}
      className="group flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl hover:bg-accent/60 transition-all duration-200 active:scale-[0.98]"
    >
      <div className={`p-1.5 rounded-lg ${iconBg}`}>
        <Icon className={`w-4 h-4 ${iconColor}`} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-foreground">{label}</p>
        <p className="text-[10px] text-muted-foreground">{sublabel}</p>
      </div>
      <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-muted-foreground group-hover:translate-x-0.5 transition-all" />
    </Link>
  );
}