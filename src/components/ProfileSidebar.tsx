import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Trophy, Wallet, AlertTriangle, Shield, FileText, LogOut,
  ChevronRight, Star, TrendingUp, BarChart3, X
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCredits } from '@/hooks/useCredits';
import AnimatedNumber from '@/components/AnimatedNumber';

interface ProfileSidebarProps {
  open: boolean;
  onClose: () => void;
}

export default function ProfileSidebar({ open, onClose }: ProfileSidebarProps) {
  const { user, signOut } = useAuth();
  const { xp, level, tag, progress } = useGamificationContext();
  const { trades, positions } = useTradingStore();
  const { credits } = useCredits();
  const navigate = useNavigate();
  const isLowCredits = credits !== null && credits <= 4;

  const totalTrades = trades.length;
  const winningTrades = trades.filter(t => (t.pnl || 0) > 0).length;
  const winRate = totalTrades > 0 ? Math.round((winningTrades / totalTrades) * 100) : 0;
  const realizedPnl = trades.reduce((sum, t) => sum + (t.pnl || 0), 0);
  const unrealizedPnl = positions.reduce((sum, p) => sum + (p.currentPrice - p.entryPrice) * p.quantity, 0);
  const totalPnl = realizedPnl + unrealizedPnl;

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Trader';
  const userEmail = user?.email || '';
  const userInitial = userName.charAt(0).toUpperCase();

  const handleProfileClick = () => {
    onClose();
    navigate('/profile');
  };

  const handleSignOut = () => {
    onClose();
    signOut();
  };

  const handleNavLink = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <>
      {/* Overlay */}
      <div
        className={`fixed inset-0 z-[200] transition-opacity duration-300 ${
          open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{ background: 'hsl(0 0% 0% / 0.55)' }}
        onClick={onClose}
      />

      {/* Sidebar */}
      <div
        className={`fixed top-0 right-0 bottom-0 z-[201] w-[80%] max-w-[320px] flex flex-col transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        style={{
          background: 'hsl(222 41% 7% / 0.85)',
          backdropFilter: 'blur(32px) saturate(1.5)',
          WebkitBackdropFilter: 'blur(32px) saturate(1.5)',
          borderLeft: '1px solid hsl(222 30% 100% / 0.07)',
          boxShadow: '-12px 0 48px hsl(0 0% 0% / 0.4)',
        }}
      >
        {/* Close */}
        <div className="flex justify-end p-3 safe-area-top">
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-muted/20 active:scale-90 transition-all"
          >
            <X className="w-5 h-5 text-muted-foreground/60" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-4 scrollbar-thin">
          {/* Profile card - clickable */}
          <button
            onClick={handleProfileClick}
            className="w-full text-left rounded-2xl p-4 transition-all active:scale-[0.97] group"
            style={{
              background: 'hsl(222 30% 100% / 0.04)',
              border: '1px solid hsl(222 30% 100% / 0.06)',
            }}
          >
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary/30 to-primary/5 border border-primary/20 flex items-center justify-center">
                  <span className="text-lg font-bold text-primary">{userInitial}</span>
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary flex items-center justify-center border-2 border-background">
                  <span className="text-[8px] font-extrabold text-primary-foreground">{level}</span>
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-foreground truncate">{userName}</p>
                <p className="text-[10px] text-muted-foreground/50 truncate">{userEmail}</p>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="px-1.5 py-0.5 rounded-full bg-primary/12 text-primary text-[8px] font-bold">
                    Level {level}
                  </span>
                  <span className="text-[8px] text-muted-foreground/40">•</span>
                  <span className="text-[8px] text-muted-foreground/50 font-semibold">{tag}</span>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-primary/40 transition-colors" />
            </div>

            {/* XP bar */}
            <div className="mt-3">
              <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-primary to-primary/60 transition-all duration-700"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="flex justify-between mt-0.5">
                <span className="text-[7px] text-muted-foreground/40 font-mono">{xp.toLocaleString()} XP</span>
                <span className="text-[7px] text-muted-foreground/40 font-mono">
                  {level < 100 ? `${Math.round(progress)}%` : 'MAX'}
                </span>
              </div>
            </div>
          </button>

          {/* Quick stats */}
          <div className="grid grid-cols-3 gap-2">
            <QuickStat
              icon={<Wallet className={`w-3 h-3 ${isLowCredits ? 'text-warning' : 'text-primary'}`} />}
              label="Credits"
              value={credits === null ? '…' : String(credits)}
              highlight={isLowCredits}
            />
            <QuickStat
              icon={<TrendingUp className={`w-3 h-3 ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`} />}
              label="P&L"
              value={`${totalPnl >= 0 ? '+' : ''}₹${Math.abs(totalPnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
              valueColor={totalPnl >= 0 ? 'text-gain' : 'text-loss'}
            />
            <QuickStat
              icon={<BarChart3 className="w-3 h-3 text-primary" />}
              label="Trades"
              value={String(totalTrades)}
            />
          </div>

          {/* Divider */}
          <div className="h-px bg-border/10" />

          {/* Menu items */}
          <div className="space-y-0.5">
            <MenuItem icon={Trophy} label="Achievements" color="text-warning" onClick={() => handleNavLink('/profile')} badge={`${trades.length > 0 ? '🔥' : ''}`} />
            <MenuItem icon={Wallet} label="Credits" color={isLowCredits ? 'text-warning' : 'text-primary'} onClick={() => handleNavLink('/credits')} />
            <MenuItem icon={AlertTriangle} label="Disclaimer" color="text-warning" onClick={() => handleNavLink('/disclaimer')} />
            <MenuItem icon={Shield} label="Privacy Policy" color="text-primary" onClick={() => handleNavLink('/privacy')} />
            <MenuItem icon={FileText} label="Terms of Service" color="text-gain" onClick={() => handleNavLink('/terms')} />
          </div>

          {/* Divider */}
          <div className="h-px bg-border/10" />

          {/* Sign out */}
          <button
            onClick={handleSignOut}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-loss/70 hover:text-loss hover:bg-loss/8 transition-all active:scale-[0.97]"
          >
            <div className="p-1.5 rounded-lg bg-loss/8">
              <LogOut className="w-3.5 h-3.5" />
            </div>
            <span className="text-[11px] font-semibold">Sign Out</span>
          </button>
        </div>
      </div>
    </>
  );
}

function QuickStat({
  icon, label, value, highlight, valueColor,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
  valueColor?: string;
}) {
  return (
    <div
      className="rounded-xl p-2.5 text-center space-y-1"
      style={{
        background: highlight ? 'hsl(38 92% 50% / 0.06)' : 'hsl(222 30% 100% / 0.03)',
        border: `1px solid ${highlight ? 'hsl(38 92% 50% / 0.12)' : 'hsl(222 30% 100% / 0.05)'}`,
      }}
    >
      <div className="flex justify-center">{icon}</div>
      <p className={`text-xs font-bold font-mono ${valueColor || 'text-foreground'}`}>{value}</p>
      <p className="text-[7px] text-muted-foreground/50 uppercase tracking-wider">{label}</p>
    </div>
  );
}

function MenuItem({
  icon: Icon, label, color, onClick, badge,
}: {
  icon: React.ElementType;
  label: string;
  color: string;
  onClick: () => void;
  badge?: string;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl hover:bg-accent/20 transition-all active:scale-[0.97]"
    >
      <Icon className={`w-4 h-4 ${color}`} />
      <span className="text-[11px] font-semibold text-foreground flex-1 text-left">{label}</span>
      {badge && <span className="text-xs">{badge}</span>}
      <ChevronRight className="w-3 h-3 text-muted-foreground/30" />
    </button>
  );
}
