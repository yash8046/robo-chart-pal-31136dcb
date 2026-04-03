import { useState } from 'react';
import { Activity, Zap, BarChart3, Bitcoin, LogOut, FlaskConical, Info, Shield, FileText, MoreHorizontal, Blocks, User, Coins, Wallet, AlertTriangle } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { useCredits } from '@/hooks/useCredits';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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

  const moreLinks = [
    { to: '/disclaimer', label: 'Disclaimer', icon: Info },
    { to: '/privacy', label: 'Privacy', icon: Shield },
    { to: '/terms', label: 'Terms', icon: FileText },
  ];

  const isMoreActive = moreLinks.some(link => link.to === location.pathname);

  return (
    <header className="flex items-center justify-between px-3 sm:px-5 py-2 sm:py-2.5 bg-card border-b border-border relative">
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
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className={`text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1 outline-none ${isMoreActive ? 'bg-primary/15 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-accent'}`}>
                    <MoreHorizontal className="w-3 h-3" />
                    More
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {moreLinks.map(link => (
                    <DropdownMenuItem key={link.to} asChild>
                      <Link to={link.to} className={`flex items-center gap-2 ${location.pathname === link.to ? 'text-primary font-semibold' : ''}`}>
                        <link.icon className="w-3.5 h-3.5" />
                        {link.label}
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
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

        {/* Credit badge - always visible */}
        <Link to="/credits" className={`relative flex items-center gap-1 px-2 py-1 rounded-md border transition-colors hover:bg-accent ${isLowCredits ? 'border-warning/40 bg-warning/10' : 'border-primary/20 bg-primary/5'}`}>
          {isLowCredits && (
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-warning pulse" />
          )}
          <Coins className={`w-3.5 h-3.5 ${isLowCredits ? 'text-warning animate-pulse' : 'text-primary'}`} />
          <span className={`text-[11px] font-mono font-bold ${isLowCredits ? 'text-warning' : 'text-primary'}`}>
            {credits === null ? '...' : credits}
          </span>
        </Link>

        {/* Profile icon with full menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 hover:bg-primary/20 transition-colors outline-none">
              <User className="w-4 h-4 text-primary" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[200px]">
            {user && (
              <div className="px-3 py-2 border-b border-border">
                <p className="text-xs font-medium text-foreground truncate">{user.email}</p>
              </div>
            )}

            {/* Credits / Wallet */}
            <DropdownMenuItem asChild className="cursor-pointer">
              <Link to="/credits" className="flex items-center justify-between w-full">
                <span className="flex items-center gap-2">
                  <Wallet className="w-3.5 h-3.5" />
                  Credits
                </span>
                <span className={`text-[11px] font-mono font-bold ${(credits ?? 0) <= 4 ? 'text-warning' : 'text-primary'}`}>
                  {credits === null ? '...' : credits}
                </span>
              </Link>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {/* Disclaimer */}
            <DropdownMenuItem asChild className="cursor-pointer">
              <Link to="/disclaimer" className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5" />
                Disclaimer
              </Link>
            </DropdownMenuItem>

            {/* Privacy */}
            <DropdownMenuItem asChild className="cursor-pointer">
              <Link to="/privacy" className="flex items-center gap-2">
                <Shield className="w-3.5 h-3.5" />
                Privacy Policy
              </Link>
            </DropdownMenuItem>

            {/* Terms */}
            <DropdownMenuItem asChild className="cursor-pointer">
              <Link to="/terms" className="flex items-center gap-2">
                <FileText className="w-3.5 h-3.5" />
                Terms of Service
              </Link>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            <DropdownMenuItem onClick={signOut} className="text-loss cursor-pointer">
              <LogOut className="w-3.5 h-3.5 mr-2" />
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
