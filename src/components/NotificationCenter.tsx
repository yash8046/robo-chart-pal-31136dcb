import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, Brain, ClipboardCheck, CreditCard, GraduationCap, Megaphone, Repeat, ShieldAlert, Target, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import SwipeableNotification from '@/components/SwipeableNotification';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useNotifications, type NotificationRow } from '@/hooks/useNotifications';
import { notificationLink } from '@/lib/deepLink';
import { exitFullscreenStatusBar } from '@/lib/statusBarHelper';
import { cn } from '@/lib/utils';
import { notificationChannel } from '../../supabase/functions/_shared/notifications/policy';

const KINDS: Record<string, { icon: LucideIcon; label: string }> = {
  limit_filled: { icon: ClipboardCheck, label: 'Order' },
  stop_loss_hit: { icon: ShieldAlert, label: 'Stop-loss' },
  take_profit_hit: { icon: Target, label: 'Target' },
  sip: { icon: Repeat, label: 'SIP' },
  sip_update: { icon: Repeat, label: 'SIP' },
  price_alert: { icon: BellRing, label: 'Price alert' },
  ai_analysis: { icon: Brain, label: 'AI analysis' },
  portfolio_update: { icon: Wallet, label: 'Holdings' },
  watchlist: { icon: TrendingUp, label: 'Watchlist' },
  education: { icon: GraduationCap, label: 'Learning' },
  announcement: { icon: Megaphone, label: 'News' },
};
const MARKET = { icon: TrendingUp, label: 'Market' };
const ACCOUNT = { icon: CreditCard, label: 'Your plan' };
const kindOf = (n: NotificationRow) => (notificationChannel(n.category, n.data) === 'account' ? ACCOUNT : KINDS[n.category] ?? MARKET);

function timeAgo(iso: string) {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

function dayOf(iso: string): 'Today' | 'Yesterday' | 'Earlier' {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const t = Date.parse(iso);
  if (t >= start.getTime()) return 'Today';
  start.setDate(start.getDate() - 1);
  return t >= start.getTime() ? 'Yesterday' : 'Earlier';
}

/** A link that leads somewhere else than the start page. */
function linkOf(n: NotificationRow): string | null {
  const url = notificationLink(n.data)?.trim();
  return url && !['/', '#', '#/'].includes(url) ? url : null;
}

/** Memoised: marking one message as read must not draw the whole list again. */
const Item = memo(function Item({ n, onOpen, onRemove }: { n: NotificationRow; onOpen: (n: NotificationRow) => void; onRemove: (id: string) => void }) {
  const [full, setFull] = useState(false);
  const { icon: Icon, label } = kindOf(n);
  const link = linkOf(n);
  return (
    <SwipeableNotification onDelete={() => onRemove(n.id)}>
      <button
        type="button" onClick={() => { onOpen(n); if (!link) setFull((v) => !v); }}
        onKeyDown={(e) => { if (e.key === 'Delete') onRemove(n.id); }}
        className="flex w-full items-start gap-3 bg-background px-4 py-3 text-left transition-colors active:bg-accent/60"
      >
        <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-full', n.read ? 'bg-muted/60 text-muted-foreground' : 'bg-primary/10 text-primary')}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm leading-snug text-foreground', n.read ? 'font-normal' : 'font-semibold')}>{n.title}</span>
          <span className={cn('mt-0.5 block whitespace-pre-line text-[13px] leading-snug text-muted-foreground', !full && 'line-clamp-3')}>{n.body}</span>
          <span className="mt-1 block text-xs text-muted-foreground/80">{label} · {timeAgo(n.created_at)}</span>
        </span>
        {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary"><span className="sr-only">New</span></span>}
      </button>
    </SwipeableNotification>
  );
});

const FIRST = 20;

export default function NotificationCenter() {
  const { items, unread, loading, failed, markRead, markAllRead, remove, refetch } = useNotifications();
  const { trackFeatureUse } = useGamificationContext();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    exitFullscreenStatusBar();
    trackFeatureUse('notifications_opened').catch(() => {});
  }, [open, trackFeatureUse]);

  // The handlers change with every message; the rows must not.
  const actions = useRef({ markRead, remove, navigate });
  useEffect(() => { actions.current = { markRead, remove, navigate }; }, [markRead, remove, navigate]);
  const onOpen = useCallback((n: NotificationRow) => {
    if (!n.read) void actions.current.markRead(n.id);
    const link = linkOf(n);
    if (!link) return;
    setOpen(false);
    actions.current.navigate(link);
  }, []);
  const onRemove = useCallback((id: string) => { void actions.current.remove(id); }, []);

  const days = useMemo(() => {
    const groups = new Map<string, NotificationRow[]>();
    for (const n of all ? items : items.slice(0, FIRST)) {
      const day = dayOf(n.created_at);
      groups.set(day, [...(groups.get(day) ?? []), n]);
    }
    return [...groups];
  }, [items, all]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          className="relative flex items-center justify-center w-8 h-8 rounded-full bg-accent/30 hover:bg-accent/50 transition-all duration-200 active:scale-90"
          aria-label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
        >
          <Bell className="w-3.5 h-3.5 text-foreground/80" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      </SheetTrigger>

      <SheetContent side="right" className="flex w-full flex-col border-border/30 bg-background p-0 sm:max-w-md" style={{ touchAction: 'pan-y' }}>
        <div className="flex min-h-14 items-center justify-between gap-3 border-b border-border/60 pb-2 pl-4 pr-14 pt-[max(0.75rem,calc(env(safe-area-inset-top)+0.5rem))]">
          <SheetTitle className="text-base font-semibold">Notifications</SheetTitle>
          {unread > 0 && <button type="button" onClick={() => void markAllRead()} className="min-h-9 px-2 text-xs font-medium text-primary">Mark all as read</button>}
        </div>

        {failed && items.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
            <span>New messages could not be loaded.</span>
            <button type="button" onClick={() => void refetch()} className="min-h-9 px-2 font-medium text-primary">Try again</button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+5.5rem)]">
          {items.length ? (
            <>
              {days.map(([day, list]) => (
                <section key={day} aria-label={day}>
                  <h3 className="px-4 pb-1 pt-4 text-xs font-medium text-muted-foreground">{day}</h3>
                  <div className="divide-y divide-border/50">{list.map((n) => <Item key={n.id} n={n} onOpen={onOpen} onRemove={onRemove} />)}</div>
                </section>
              ))}
              {items.length > FIRST && !all && (
                <div className="p-4"><Button variant="outline" className="w-full" onClick={() => setAll(true)}>Show {items.length - FIRST} older</Button></div>
              )}
              <p className="px-4 pt-4 text-center text-xs text-muted-foreground">Messages are kept for 7 days. Swipe left to delete one.</p>
            </>
          ) : loading ? (
            <div className="space-y-5 p-4" aria-label="Loading">
              {[0, 1, 2, 3].map((i) => <div key={i} className="flex gap-3"><Skeleton className="h-9 w-9 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-full" /></div></div>)}
            </div>
          ) : (
            <div className="px-8 py-20 text-center">
              <p className="text-sm font-medium text-foreground">{failed ? 'Notifications could not be loaded' : 'Nothing new'}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {failed ? 'Check your connection and try again.' : 'Filled orders, price alerts and SIPs show up here.'}
              </p>
              <Button variant="outline" size="sm" className="mt-4" onClick={() => { if (failed) void refetch(); else { setOpen(false); navigate('/settings'); } }}>
                {failed ? 'Try again' : 'Choose notifications'}
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
