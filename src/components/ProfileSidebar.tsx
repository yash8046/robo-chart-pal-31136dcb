import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Wallet, AlertTriangle, Shield, FileText, LogOut,
  ChevronRight, X, Zap
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';

interface ProfileSidebarProps {
  open: boolean;
  onClose: () => void;
}

export default function ProfileSidebar({ open, onClose }: ProfileSidebarProps) {
  const { user, signOut } = useAuth();
  const { credits } = useCredits();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Trader';
  const userEmail = user?.email || '';
  const userInitial = userName.charAt(0).toUpperCase();

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const go = (to: string) => { onClose(); navigate(to); };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[200]">
      {/* Scrim */}
      <div className="absolute inset-0 bg-black/40 animate-fade-in" />

      {/* Dropdown card */}
      <div
        ref={ref}
        className="absolute right-3 w-[290px] animate-scale-in origin-top-right"
        style={{
          top: 'calc(env(safe-area-inset-top, 0px) + 52px)',
          background: 'rgba(10, 15, 25, 0.88)',
          backdropFilter: 'blur(24px) saturate(1.4)',
          WebkitBackdropFilter: 'blur(24px) saturate(1.4)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '18px',
          boxShadow: '0 16px 48px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.04) inset',
        }}
      >
        {/* Profile header */}
        <button
          onClick={() => go('/profile')}
          className="w-full flex items-center gap-3 p-4 pb-3 active:opacity-80 transition-opacity"
        >
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary/30 to-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
            <span className="text-sm font-bold text-primary">{userInitial}</span>
          </div>
          <div className="flex-1 min-w-0 text-left">
            <p className="text-[13px] font-semibold text-foreground truncate">{userName}</p>
            <p className="text-[10px] text-muted-foreground/50 truncate">{userEmail}</p>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30 flex-shrink-0" />
        </button>

        <Divider />

        {/* Credits row */}
        <button
          onClick={() => go('/credits')}
          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-primary/5 active:bg-primary/8 transition-colors"
        >
          <div className="p-1.5 rounded-lg bg-primary/10">
            <Zap className="w-3.5 h-3.5 text-primary" />
          </div>
          <span className="text-[12px] font-medium text-foreground/90 flex-1 text-left">Credit Balance</span>
          <span className="text-[12px] font-mono font-bold text-primary">{credits ?? '…'}</span>
          <ChevronRight className="w-3 h-3 text-muted-foreground/25 ml-1" />
        </button>

        <Divider />

        {/* Menu */}
        <div className="py-1">
          <DropdownItem icon={AlertTriangle} label="Disclaimer" sub="Risk disclosure" color="text-warning/70" onClick={() => go('/disclaimer')} />
          <DropdownItem icon={Shield} label="Privacy Policy" sub="Data & security" color="text-primary/70" onClick={() => go('/privacy')} />
          <DropdownItem icon={FileText} label="Terms of Service" sub="Usage agreement" color="text-gain/70" onClick={() => go('/terms')} />
        </div>

        <Divider />

        {/* Sign out */}
        <button
          onClick={() => { onClose(); signOut(); }}
          className="w-full flex items-center gap-3 px-4 py-3 text-loss/70 hover:text-loss hover:bg-loss/5 transition-colors rounded-b-[18px] active:opacity-80"
        >
          <div className="p-1.5 rounded-lg bg-loss/8">
            <LogOut className="w-3.5 h-3.5" />
          </div>
          <span className="text-[12px] font-semibold">Sign Out</span>
        </button>
      </div>
    </div>
  );
}

function Divider() {
  return <div className="mx-3 h-px bg-white/[0.06]" />;
}

function DropdownItem({ icon: Icon, label, sub, color, onClick }: {
  icon: React.ElementType; label: string; sub: string; color: string; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-accent/10 active:opacity-80 transition-colors"
    >
      <Icon className={`w-4 h-4 ${color} flex-shrink-0`} />
      <div className="flex-1 text-left min-w-0">
        <p className="text-[12px] font-medium text-foreground/90">{label}</p>
        <p className="text-[9px] text-muted-foreground/40">{sub}</p>
      </div>
      <ChevronRight className="w-3 h-3 text-muted-foreground/25 flex-shrink-0" />
    </button>
  );
}
