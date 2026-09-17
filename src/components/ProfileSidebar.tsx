import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { formatMoneyINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useNavigate } from 'react-router-dom';
import {
  Trophy, Wallet, AlertTriangle, Shield, FileText, LogOut, Settings,
  ChevronRight, TrendingUp, TrendingDown, BarChart3, Flame, Crown, Share2
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useDisplayName } from '@/lib/displayName';
import { PLAY_STORE_URL } from '@/lib/shareAsset';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { useSipTransactions } from '@/hooks/useSipData';
import { useCredits } from '@/hooks/useCredits';
import { PLAN_LIMITS, useSubscription } from '@/hooks/useSubscription';
import { useRewardState } from '@/hooks/useRewardState';

function RewardStreakBadge() {
  const { streak } = useRewardState();
  if (streak <= 0) return null;
  return (
    <>
      <span className="text-[8px] text-muted-foreground/40">•</span>
      <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[8px] font-bold">
        <Flame className="w-2.5 h-2.5" fill="currentColor" />
        {streak}d
      </span>
    </>
  );
}
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { countAllTrades } from '@/lib/tradeCounting';
import AchievementIcon from '@/components/AchievementIcon';

interface ProfileSidebarProps {
  open: boolean;
  onClose: () => void;
}

export default function ProfileSidebar({ open, onClose }: ProfileSidebarProps) {
  useActiveCurrency();
  const { user, signOut } = useAuth();
  const { xp, level, tag, progress, xpInLevel, xpToNext, streak } = useGamificationContext();
  const { trades, positions, loadFromDB: loadStockDB } = useTradingStore(useShallow((s) => ({ trades: s.trades, positions: s.positions, loadFromDB: s.loadFromDB })));
  const { trades: cryptoTrades, positions: cryptoPositions, loadFromDB: loadCryptoDB } = useCryptoStore(useShallow((s) => ({ trades: s.trades, positions: s.positions, loadFromDB: s.loadFromDB })));
  const { totals: sipTotals } = useSipHoldingsLive();
  const { data: sipTransactions = [] } = useSipTransactions();
  const { credits } = useCredits();
  const { isAdmin } = useAdminRole();
  const { plan, subscription } = useSubscription();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [signOutConfirm, setSignOutConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Make sure the sidebar never shows a stale/empty book when opened from a
  // page that doesn't hydrate the trading stores (e.g. Home).
  useEffect(() => {
    if (!open || !user) return;
    loadStockDB();
    loadCryptoDB();
  }, [open, user]);

  const isLowCredits = credits !== null && credits <= 4;
  // Every executed order across stocks, crypto and SIP (buys + sells).
  const totalTrades = countAllTrades({ stockTrades: trades, cryptoTrades, sipTransactions });
  const winningTrades =
    trades.filter(t => (t.pnl || 0) > 0).length +
    cryptoTrades.filter(t => (t.pnl || 0) > 0).length;

  // IDENTICAL math to the Portfolio hero ("Total P&L"): current value of every
  // open book minus what's invested in it (stocks + crypto + SIP). Realized
  // P&L from closed trades is deliberately excluded so both screens agree.
  const sumInvested = (ps: { entryPrice: number; quantity: number }[]) =>
    ps.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const sumCurrent = (ps: { currentPrice: number; quantity: number }[]) =>
    ps.reduce((s, p) => s + p.currentPrice * p.quantity, 0);

  const totalInvested =
    sumInvested(positions) + sumInvested(cryptoPositions) + (sipTotals?.invested || 0);
  const totalCurrent =
    sumCurrent(positions) + sumCurrent(cryptoPositions) + (sipTotals?.currentValue || 0);
  const totalPnl = totalCurrent - totalInvested;

  const { displayName: userName } = useDisplayName(user);
  const userEmail = user?.email || '';
  const avatarPresetId = getCurrentAvatarPresetId(user);
  const avatarPreset = getAvatarPreset(avatarPresetId);
  const planLabel = PLAN_LIMITS[plan]?.label || 'Free';
  const planBadgeClass = getPlanBadgeClass(plan);
  const isPaidPlan = plan !== 'starter';
  const billingEnd = subscription?.billing_cycle_end ? new Date(subscription.billing_cycle_end) : null;
  const planExpiryLabel = isPaidPlan && billingEnd
    ? (() => {
        const daysLeft = Math.ceil((billingEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
        const dateStr = billingEnd.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        if (daysLeft <= 0) return `Expired • ${dateStr}`;
        if (daysLeft <= 7) return `Expires in ${daysLeft}d • ${dateStr}`;
        return `Renews ${dateStr}`;
      })()
    : null;
  const expiryIsUrgent = isPaidPlan && billingEnd && (billingEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24) <= 7;

  const go = (to: string) => { onClose(); navigate(to); };

  return (
    <>
      {/* Overlay */}
      <div
        {...(open ? { 'data-native-ad-blocker': '' } : {})}
        className={`fixed inset-0 z-[200] transition-opacity duration-300 ${
          open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{ background: 'rgba(0,0,0,0.55)' }}
        onClick={onClose}
      />

      {/* Floating card */}
      <div
        ref={ref}
        className={`fixed z-[201] w-[80%] max-w-[310px] right-3 transition-all duration-300 ease-out origin-top-right ${
          open ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'
        }`}
        style={{
          top: 'calc(env(safe-area-inset-top, 0px) + 52px)',
          background: 'hsl(var(--card-bg) / 0.94)',
          backdropFilter: 'blur(32px) saturate(1.5)',
          WebkitBackdropFilter: 'blur(32px) saturate(1.5)',
          border: '1px solid hsl(var(--border-color))',
          borderRadius: '18px',
          boxShadow: '0 16px 48px hsl(var(--background) / 0.35), 0 0 0 1px hsl(var(--foreground) / 0.04) inset',
          maxHeight: 'calc(100dvh - env(safe-area-inset-top, 0px) - 120px)',
        }}
      >
        {/* Scrollable content */}
        <div className="overflow-y-auto px-4 py-4 space-y-4 scrollbar-thin" style={{ maxHeight: 'inherit', borderRadius: 'inherit' }}>
          {/* Profile card */}
          <button
            onClick={() => go('/profile')}
            className="w-full text-left rounded-2xl p-4 transition-all active:scale-[0.97] group"
            style={{
              background: 'hsl(var(--bg-secondary) / 0.7)',
              border: '1px solid hsl(var(--border-color))',
            }}
          >
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${avatarPreset.gradient} border border-primary/20 flex items-center justify-center`}>
                  <AchievementIcon name={avatarPreset.icon} className="w-6 h-6 text-primary" />
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary flex items-center justify-center border-2 border-background">
                  <span className="text-[8px] font-extrabold text-primary-foreground">{level}</span>
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">{userName}</p>
                  <span className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[8px] font-extrabold ${planBadgeClass}`}>
                    <Crown className="w-2.5 h-2.5" />
                    {planLabel}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground/50 truncate">{userEmail}</p>
                {planExpiryLabel && (
                  <p className={`mt-0.5 text-[9px] font-semibold truncate ${expiryIsUrgent ? 'text-warning' : 'text-muted-foreground/70'}`}>
                    {planExpiryLabel}
                  </p>
                )}
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="px-1.5 py-0.5 rounded-full bg-primary/12 text-primary text-[8px] font-bold">
                    Level {level}
                  </span>
                  <span className="text-[8px] text-muted-foreground/40">•</span>
                  <span className="text-[8px] text-muted-foreground/50 font-semibold">{tag}</span>
                  <RewardStreakBadge />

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
                <span className="text-[7px] text-muted-foreground/40 font-mono">
                  {Math.max(0, xp).toLocaleString()} / {Math.max(0, xp - xpInLevel + xpToNext).toLocaleString()} XP
                </span>
                <span className="text-[7px] text-muted-foreground/40 font-mono">{`${Math.max(0, Math.round(progress))}%`}</span>
              </div>
            </div>
          </button>

          {/* Quick stats */}
          <div className="grid grid-cols-3 gap-2">
            <QuickStat
              icon={<Wallet className={`w-3 h-3 ${isLowCredits ? 'text-warning' : 'text-primary'}`} strokeWidth={2.5} />}
              label="Credits"
              value={credits === null ? '…' : String(credits)}
              highlight={isLowCredits}
            />
            <QuickStat
              icon={totalPnl >= 0
                ? <TrendingUp className="w-3 h-3 text-gain" />
                : <TrendingDown className="w-3 h-3 text-loss" />}
              label="P&L"
              value={`${totalPnl >= 0 ? '+' : '-'}${formatMoneyINR(Math.abs(totalPnl), { decimals: 0 })}`}
              valueColor={totalPnl >= 0 ? 'text-gain' : 'text-loss'}
            />
            <QuickStat
              icon={<BarChart3 className="w-3 h-3 text-primary" />}
              label="Trades"
              value={String(totalTrades)}
            />
          </div>

          <div
            aria-hidden
            style={{
              height: '1px',
              background: 'hsl(var(--border-color))',
              transform: 'translateZ(0)',
              backfaceVisibility: 'hidden',
            }}
          />

          {/* Menu items */}
          <div className="space-y-0.5">
            <MenuItem icon={Trophy} label="Achievements" color="text-warning" onClick={() => go('/profile')} badge={totalTrades > 0 ? '🔥' : ''} />
            {isAdmin && (
              <MenuItem icon={Shield} label="Admin Panel" color="text-primary" onClick={() => go('/admin')} badge="⚡" />
            )}
            <MenuItem icon={Wallet} label="Credits" color={isLowCredits ? 'text-warning' : 'text-primary'} onClick={() => go('/credits')} />
            <MenuItem icon={Settings} label="Settings" color="text-primary" onClick={() => go('/settings')} />
            <MenuItem icon={Share2} label="Share App" color="text-primary" onClick={() => {
              // Fire-and-forget: invoke the native bridge SYNCHRONOUSLY on tap.
              // Awaiting / dynamic-importing the plugin first added ~1-2s of
              // JS chunk fetch + parse before the share sheet could open. The
              // plugin is statically imported above so the bridge call hits
              // native immediately.
              const title = 'Algo Insight';
              const text = 'Check out Algo Insight — AI-powered market analysis & paper trading. Download:';
              if (Capacitor.isNativePlatform()) {
                Share.share({ title, text, url: PLAY_STORE_URL, dialogTitle: 'Share Algo Insight' }).catch(() => {});
                return;
              }
              if (typeof navigator !== 'undefined' && (navigator as any).share) {
                (navigator as any).share({ title, text, url: PLAY_STORE_URL }).catch(() => {});
                return;
              }
              navigator.clipboard.writeText(`${text} ${PLAY_STORE_URL}`)
                .then(() => toast.success('Link copied to clipboard'))
                .catch(() => {});
            }} />
            <MenuItem icon={AlertTriangle} label="Disclaimer" color="text-warning" onClick={() => go('/disclaimer')} />
            <MenuItem icon={Shield} label="Privacy Policy" color="text-primary" onClick={() => go('/privacy')} />
            <MenuItem icon={FileText} label="Terms of Use" color="text-gain" onClick={() => go('/terms')} />
          </div>

          <div
            aria-hidden
            style={{
              height: '1px',
              background: 'hsl(var(--border-color))',
              transform: 'translateZ(0)',
              backfaceVisibility: 'hidden',
            }}
          />

          {/* Sign out */}
          <button
            onClick={() => setSignOutConfirm(true)}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-loss/70 hover:text-loss hover:bg-loss/8 transition-all active:scale-[0.97]"
          >
            <div className="p-1.5 rounded-lg bg-loss/8">
              <LogOut className="w-3.5 h-3.5" />
            </div>
            <span className="text-[11px] font-semibold">Sign Out</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={signOutConfirm}
        onClose={() => { if (!signingOut) setSignOutConfirm(false); }}
        onConfirm={async () => {
          if (signingOut) return;
          setSigningOut(true);
          try {
            await signOut();
          } finally {
            setSigningOut(false);
            setSignOutConfirm(false);
            onClose();
          }
        }}
        title="Sign out of Algo Insight?"
        description="You'll need to sign in again to access your portfolio, watchlists and trading history."
        confirmLabel="Sign Out"
        cancelLabel="Stay signed in"
        tone="danger"
        loading={signingOut}
        icon={<LogOut className="h-7 w-7" strokeWidth={2.25} />}
      />

    </>
  );
}

function QuickStat({ icon, label, value, highlight, valueColor }: {
  icon: React.ReactNode; label: string; value: string; highlight?: boolean; valueColor?: string;
}) {
  return (
    <div
      className="rounded-xl p-2.5 text-center space-y-1"
      style={{
        background: highlight ? 'hsl(var(--warning) / 0.08)' : 'hsl(var(--bg-secondary) / 0.7)',
        border: `1px solid ${highlight ? 'hsl(var(--warning) / 0.22)' : 'hsl(var(--border-color))'}`,
      }}
    >
      <div className="flex justify-center">{icon}</div>
      <p className={`text-xs font-bold font-mono ${valueColor || 'text-foreground'}`}>{value}</p>
      <p className="text-[7px] text-muted-foreground/50 uppercase tracking-wider">{label}</p>
    </div>
  );
}

function MenuItem({ icon: Icon, label, color, onClick, badge }: {
  icon: React.ElementType; label: string; color: string; onClick: () => void; badge?: string;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl hover:bg-accent/20 transition-all active:scale-[0.97]"
    >
      <Icon className={`w-4 h-4 ${color}`} strokeWidth={2.25} />
      <span className="text-[11px] font-semibold text-foreground flex-1 text-left">{label}</span>
      {badge && <span className="text-xs">{badge}</span>}
      <ChevronRight className="w-3 h-3 text-muted-foreground/30" />
    </button>
  );
}

function getPlanBadgeClass(plan: string) {
  if (plan === 'pro') return 'bg-warning/12 text-warning border-warning/20';
  if (plan === 'trader') return 'bg-gain/12 text-gain border-gain/20';
  if (plan === 'starter_plus') return 'bg-primary/12 text-primary border-primary/20';
  return 'bg-muted/40 text-muted-foreground border-border/70';
}
