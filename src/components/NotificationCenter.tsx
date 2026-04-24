import { Bell, Check, Trash2, TrendingUp, GraduationCap, AlertTriangle, Wallet, Megaphone, Flame, Brain, Newspaper, ArrowUpRight, ArrowDownRight, Sparkles } from 'lucide-react';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useNotifications, type NotificationRow } from '@/hooks/useNotifications';
import { useNavigate } from 'react-router-dom';
import { useMemo, useState } from 'react';

const CATEGORY_META: Record<string, { icon: any; color: string; label: string; glow: string }> = {
  market_insight: { icon: TrendingUp, color: 'text-primary', label: 'Market', glow: 'bg-primary/10 border-primary/20' },
  education: { icon: GraduationCap, color: 'text-info', label: 'Learn', glow: 'bg-info/10 border-info/20' },
  price_alert: { icon: AlertTriangle, color: 'text-warning', label: 'Alert', glow: 'bg-warning/10 border-warning/20' },
  sip: { icon: Wallet, color: 'text-gain', label: 'SIP', glow: 'bg-gain/10 border-gain/20' },
  announcement: { icon: Megaphone, color: 'text-foreground', label: 'News', glow: 'bg-card/50 border-border/20' },
  gainers: { icon: ArrowUpRight, color: 'text-gain', label: 'Gainers', glow: 'bg-gain/10 border-gain/25' },
  losers: { icon: ArrowDownRight, color: 'text-loss', label: 'Losers', glow: 'bg-loss/10 border-loss/25' },
  trending: { icon: Flame, color: 'text-warning', label: 'Trending', glow: 'bg-warning/10 border-warning/25' },
  insight: { icon: Brain, color: 'text-primary', label: 'Insight', glow: 'bg-primary/10 border-primary/25' },
  summary: { icon: Newspaper, color: 'text-info', label: 'Summary', glow: 'bg-info/10 border-info/25' },
};

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'market', label: 'Market' },
  { id: 'insights', label: 'Insights' },
  { id: 'learn', label: 'Learn' },
] as const;

type TabId = typeof TABS[number]['id'];

function timeAgo(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function getNotificationType(n: NotificationRow) {
  return n.data?.type || n.category;
}

function getTab(n: NotificationRow): TabId {
  const type = getNotificationType(n);
  if (n.category === 'education') return 'learn';
  if (type === 'insight' || n.data?.badge === 'Insight') return 'insights';
  if (['market_insight', 'gainers', 'losers', 'trending', 'summary', 'price_alert'].includes(type)) return 'market';
  return 'all';
}

function groupLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (t >= startToday) return 'Today';
  if (t >= startYesterday) return 'Yesterday';
  return 'Earlier';
}

function Sparkline({ values = [], tone }: { values?: number[]; tone: 'gain' | 'loss' | 'info' }) {
  const points = values.length >= 2 ? values : [2, 4, 3, 6, 5, 8];
  const min = Math.min(...points);
  const max = Math.max(...points);
  const path = points.map((v, i) => {
    const x = (i / Math.max(points.length - 1, 1)) * 54;
    const y = 22 - ((v - min) / Math.max(max - min, 1)) * 18;
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
  const stroke = tone === 'gain' ? 'hsl(var(--gain))' : tone === 'loss' ? 'hsl(var(--loss))' : 'hsl(var(--primary))';
  return <svg viewBox="0 0 54 24" className="h-6 w-14" aria-hidden="true"><path d={path} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" /></svg>;
}

export default function NotificationCenter() {
  const { items, unread, markRead, markAllRead, remove } = useNotifications();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  const onClick = (n: NotificationRow) => {
    if (!n.read) markRead(n.id);
    const url = n.data?.url;
    if (typeof url === 'string') { setOpen(false); navigate(url); }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          className="relative flex items-center justify-center w-8 h-8 rounded-full bg-accent/30 hover:bg-accent/50 transition-all duration-200 active:scale-90"
          aria-label="Notifications"
        >
          <Bell className="w-3.5 h-3.5 text-foreground/80" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-[9px] font-bold text-destructive-foreground flex items-center justify-center shadow-[0_0_6px_hsl(0_84%_60%/0.4)]">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      </SheetTrigger>

      <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col bg-background border-border/30">
        <div className="flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-border/15">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-bold text-foreground">Notifications</h2>
            {unread > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary font-bold">{unread} new</span>
            )}
          </div>
          {unread > 0 && (
            <button
              onClick={markAllRead}
              className="text-[10px] font-semibold text-primary hover:text-primary/80 px-2 py-1 rounded-md hover:bg-primary/10 transition-colors flex items-center gap-1"
            >
              <Check className="w-3 h-3" /> Mark all read
            </button>
          )}
        </div>

        <ScrollArea className="flex-1">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
              <div className="w-14 h-14 rounded-full bg-muted/30 flex items-center justify-center mb-3">
                <Bell className="w-6 h-6 text-muted-foreground/60" />
              </div>
              <p className="text-xs font-semibold text-foreground/80">No notifications yet</p>
              <p className="text-[10px] text-muted-foreground/70 mt-1 leading-relaxed">
                Daily market insights and learning tips will show up here.
              </p>
            </div>
          ) : (
            <div className="px-3 py-2 space-y-1.5">
              {items.map((n) => {
                const meta = CATEGORY_META[n.category] || CATEGORY_META.announcement;
                const Icon = meta.icon;
                return (
                  <div
                    key={n.id}
                    className={`group relative rounded-xl p-3 transition-colors cursor-pointer ${
                      n.read ? 'bg-card/40 hover:bg-card/60' : 'bg-primary/5 hover:bg-primary/10 border border-primary/15'
                    }`}
                    onClick={() => onClick(n)}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className={`shrink-0 w-7 h-7 rounded-lg bg-background/60 flex items-center justify-center ${meta.color}`}>
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className={`text-[9px] uppercase tracking-wide font-bold ${meta.color}`}>{meta.label}</span>
                          <span className="text-[9px] text-muted-foreground/60">·</span>
                          <span className="text-[9px] text-muted-foreground/60">{timeAgo(n.created_at)}</span>
                          {!n.read && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" />}
                        </div>
                        <p className="text-[12px] font-semibold text-foreground leading-snug">{n.title}</p>
                        <p className="text-[11px] text-muted-foreground/80 leading-snug mt-0.5">{n.body}</p>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); remove(n.id); }}
                        className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                        aria-label="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
