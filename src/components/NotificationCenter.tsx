import { Bell, Check, TrendingUp, GraduationCap, AlertTriangle, Wallet, Megaphone, Flame, Brain, Newspaper, ArrowUpRight, ArrowDownRight, ChevronDown } from 'lucide-react';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useNotifications, type NotificationRow } from '@/hooks/useNotifications';
import { useNavigate } from 'react-router-dom';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { exitFullscreenStatusBar } from '@/lib/statusBarHelper';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useAuth } from '@/contexts/AuthContext';
import { IS_NATIVE } from '@/lib/isNative';
import SwipeableNotification from '@/components/SwipeableNotification';

function deriveFirstName(user: any): string {
  const meta = (user?.user_metadata ?? {}) as { full_name?: string; name?: string };
  const raw = (meta.full_name || meta.name || user?.email?.split('@')[0] || 'there').toString().trim();
  return raw.split(/\s+/)[0] || 'there';
}

function stripName(text: string | null | undefined, name: string): string {
  if (!text) return text ?? '';
  return text.replace(/\{\s*name\s*\}/gi, name);
}

/**
 * Ensure every notification feels personal: if the title doesn't already
 * mention the user, prepend "{Name}, ..." (lowercasing the first letter of
 * the original title for natural flow).
 */
function personalizeTitle(title: string | null | undefined, name: string): string {
  const t = stripName(title, name).trim();
  if (!t) return `Hi ${name}`;
  if (!name || name === 'there') return t;
  // Skip if name already appears anywhere in title (case-insensitive).
  if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t)) return t;
  const head = t.charAt(0);
  const rest = t.slice(1);
  // Only lowercase the lead char when the word isn't an acronym/proper noun
  // (e.g. "RSI", "NIFTY", "SIP"). Heuristic: lowercase only if the first
  // word isn't fully uppercase.
  const firstWord = t.split(/\s+/)[0] || '';
  const lead = firstWord === firstWord.toUpperCase() && firstWord.length > 1 ? head : head.toLowerCase();
  return `${name}, ${lead}${rest}`;
}

const CATEGORY_META: Record<string, { icon: any; color: string; label: string; glow: string }> = {
  market_insight: { icon: TrendingUp, color: 'text-primary', label: 'Market', glow: 'bg-primary/10 border-primary/20' },
  education: { icon: GraduationCap, color: 'text-info', label: 'Learn', glow: 'bg-info/10 border-info/20' },
  price_alert: { icon: AlertTriangle, color: 'text-warning', label: 'Alert', glow: 'bg-warning/10 border-warning/20' },
  sip: { icon: Wallet, color: 'text-gain', label: 'SIP', glow: 'bg-gain/10 border-gain/20' },
  announcement: { icon: Megaphone, color: 'text-foreground', label: 'News', glow: 'bg-card/50 border-border/20' },
  portfolio_update: { icon: Wallet, color: 'text-primary', label: 'Portfolio', glow: 'bg-primary/10 border-primary/25' },
  gainers: { icon: ArrowUpRight, color: 'text-gain', label: 'Gainers', glow: 'bg-gain/10 border-gain/25' },
  losers: { icon: ArrowDownRight, color: 'text-loss', label: 'Losers', glow: 'bg-loss/10 border-loss/25' },
  trending: { icon: Flame, color: 'text-warning', label: 'Trending', glow: 'bg-warning/10 border-warning/25' },
  insight: { icon: Brain, color: 'text-primary', label: 'Insight', glow: 'bg-primary/10 border-primary/25' },
  summary: { icon: Newspaper, color: 'text-info', label: 'Summary', glow: 'bg-info/10 border-info/25' },
  ai_analysis: { icon: Brain, color: 'text-primary', label: 'AI Analysis', glow: 'bg-primary/10 border-primary/25' },
};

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

function isActionableUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed === '/' || trimmed === '#' || trimmed === '#/') return false;
  return true;
}

/**
 * Single notification row. Memoized so re-rendering the parent (e.g. when a
 * different row is expanded or marked read) does NOT re-render every row.
 * On Android we drop the heavy glow shadow + scale transitions that the
 * WebView re-paints on every scroll frame — replaced with a static accent
 * border that costs zero per-frame work.
 */
const NotificationItem = memo(function NotificationItem({
  n,
  firstName,
  expanded,
  onClick,
  onToggleExpand,
  onRemove,
}: {
  n: NotificationRow;
  firstName: string;
  expanded: boolean;
  onClick: (n: NotificationRow) => void;
  onToggleExpand: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const type = getNotificationType(n);
  const meta = CATEGORY_META[type] || CATEGORY_META[n.category] || CATEGORY_META.announcement;
  const Icon = meta.icon;
  const change = typeof n.data?.change === 'number' ? n.data.change : null;
  const badge = n.data?.badge || (n.data?.importance && n.data.importance >= 85 ? 'Hot' : meta.label);

  // Native: static accent on unread (no animated shadow), no hover scale, no fade-in flash.
  // Web: keep the premium glow + micro-interaction.
  const unreadCardClass = IS_NATIVE
    ? `${meta.glow} border-l-2 border-l-primary`
    : `${meta.glow} shadow-[0_10px_30px_-18px_hsl(var(--primary)/0.65)]`;
  const readCardClass = IS_NATIVE
    ? 'bg-card/35 border-border/15'
    : 'bg-card/35 border-border/15 hover:bg-card/55';
  // No `animate-fade-in` and no scale transitions on native — each row would
  // re-animate as the list re-renders, costing GPU per-frame raster.
  const interactionClass = IS_NATIVE
    ? ''
    : 'transition-all duration-200 animate-fade-in active:scale-[0.98] hover:scale-[1.01]';

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border p-3 cursor-pointer ${interactionClass} ${
        n.read ? readCardClass : unreadCardClass
      }`}
      style={IS_NATIVE ? { contain: 'layout paint', transform: 'translateZ(0)' } : undefined}
      onClick={() => onClick(n)}
    >
      {!n.read && !IS_NATIVE && <div className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
      <div className="flex items-start gap-2.5">
        <div className={`shrink-0 w-9 h-9 rounded-xl bg-background/70 flex items-center justify-center ${meta.color}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <span className={`text-[9px] uppercase tracking-wide font-black ${meta.color}`}>{badge}</span>
            <span className="text-[9px] text-muted-foreground/60">·</span>
            <span className="text-[9px] text-muted-foreground/60">{timeAgo(n.created_at)}</span>
            <div className="ml-auto flex items-center gap-1.5">
              {change !== null && <span className={`text-[10px] font-black ${change >= 0 ? 'text-gain' : 'text-loss'}`}>{change >= 0 ? '+' : ''}{change.toFixed(1)}%</span>}
              {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
              <button
                onClick={(e) => { e.stopPropagation(); onToggleExpand(n.id); }}
                className="-mr-1 -my-0.5 p-0.5 rounded-full text-muted-foreground/60 hover:text-foreground hover:bg-foreground/5 transition-colors"
                aria-label={expanded ? 'Collapse' : 'Expand'}
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>
          <p className={`text-[13px] font-black text-foreground leading-snug ${expanded ? '' : 'line-clamp-1'}`}>{personalizeTitle(n.title, firstName)}</p>
          <p className={`text-[11px] text-muted-foreground/85 leading-snug mt-0.5 ${expanded ? 'whitespace-pre-wrap' : 'line-clamp-1'}`}>{stripName(n.body, firstName)}</p>
          {isActionableUrl(n.data?.url) && (
            <p className="mt-1.5 text-[10px] font-bold text-primary truncate">{n.data?.cta || 'Tap to view full analysis'}</p>
          )}
        </div>

      </div>
    </div>
  );
});

export default function NotificationCenter() {
  const { items, unread, markRead, markAllRead, remove } = useNotifications();
  const { user } = useAuth();
  const firstName = useMemo(() => deriveFirstName(user), [user]);
  const { trackFeatureUse } = useGamificationContext();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      exitFullscreenStatusBar();
      trackFeatureUse('notifications_opened').catch(() => {});
    }
  }, [open, trackFeatureUse]);

  // Stable-reference handlers via refs so memoised NotificationItem rows do
  // NOT re-render every time `items` reidentifies (which it does on every
  // realtime tick + every read-mark). This is THE single biggest perf win
  // for long notification lists on Android WebView.
  const handlersRef = useRef({ markRead, remove, navigate });
  useEffect(() => {
    handlersRef.current = { markRead, remove, navigate };
  }, [markRead, remove, navigate]);

  const visibleItems = expanded ? items : items.slice(0, 8);
  const grouped = useMemo(() => {
    const acc: Record<string, NotificationRow[]> = { Today: [], Yesterday: [], Earlier: [] };
    for (const item of visibleItems) {
      const label = groupLabel(item.created_at);
      (acc[label] ||= []).push(item);
    }
    return acc;
  }, [visibleItems]);

  const onClick = useCallback((n: NotificationRow) => {
    const { markRead: mr, navigate: nav } = handlersRef.current;
    if (!n.read) mr(n.id);
    const url = n.data?.url;
    if (isActionableUrl(url)) {
      setOpen(false);
      nav(url);
      return;
    }
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(n.id)) next.delete(n.id); else next.add(n.id);
      return next;
    });
  }, []);

  const onToggleExpand = useCallback((id: string) => {
    setExpandedIds((s) => {
      const n2 = new Set(s);
      if (n2.has(id)) n2.delete(id); else n2.add(id);
      return n2;
    });
  }, []);

  const onRemove = useCallback((id: string) => {
    handlersRef.current.remove(id);
  }, []);

  // Per-row stable delete callback factory — keeps SwipeableNotification props
  // referentially stable across parent re-renders.
  const deleteCallbacks = useRef<Map<string, () => void>>(new Map());
  const getDeleteCallback = useCallback((id: string) => {
    let cb = deleteCallbacks.current.get(id);
    if (!cb) {
      cb = () => handlersRef.current.remove(id);
      deleteCallbacks.current.set(id, cb);
    }
    return cb;
  }, []);

  const listBody = items.length === 0 ? (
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
    <div className="px-3 py-3 space-y-4 pb-[max(2rem,calc(env(safe-area-inset-bottom)+5.5rem))]">
      {(['Today', 'Yesterday', 'Earlier'] as const).map((section) => grouped[section]?.length ? (
        <div key={section} className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <p className="text-[10px] font-black uppercase tracking-wide text-muted-foreground">{section}</p>
            <span className="text-[9px] text-muted-foreground/60">{grouped[section].length}</span>
          </div>
          {grouped[section].map((n) => (
            <SwipeableNotification key={n.id} onDelete={getDeleteCallback(n.id)}>
              <NotificationItem
                n={n}
                firstName={firstName}
                expanded={expandedIds.has(n.id)}
                onClick={onClick}
                onToggleExpand={onToggleExpand}
                onRemove={onRemove}
              />
            </SwipeableNotification>
          ))}
        </div>
      ) : null)}
      {items.length > 8 && (
        <button onClick={() => setExpanded((v) => !v)} className="w-full rounded-xl border border-border/15 bg-card/40 py-3 text-[11px] font-bold text-primary hover:bg-card/60 transition-colors">
          {expanded ? 'Show Less' : `View More (${items.length - 8})`}
        </button>
      )}
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          className="relative flex items-center justify-center w-8 h-8 rounded-full bg-accent/30 hover:bg-accent/50 transition-all duration-200 active:scale-90"
          aria-label="Notifications"
        >
          <Bell className="w-3.5 h-3.5 text-foreground/80" />
          {unread > 0 && (
            <span className={`absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-[9px] font-bold text-destructive-foreground flex items-center justify-center ${IS_NATIVE ? '' : 'shadow-[0_0_6px_hsl(0_84%_60%/0.4)]'}`}>
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="w-full sm:max-w-md p-0 flex flex-col bg-background border-border/30"
        style={{ touchAction: 'pan-y' }}
      >
        <div className="flex items-start justify-between gap-3 pl-4 pr-14 pt-[max(1rem,calc(env(safe-area-inset-top)+0.75rem))] pb-3 border-b border-border/15">
          <div className="flex min-w-0 items-center gap-2 pt-1">
            <Bell className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-bold text-foreground truncate">Notifications</h2>
            {unread > 0 && (
              <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary font-bold">{unread} new</span>
            )}
          </div>
          {unread > 0 && (
            <button
              onClick={markAllRead}
              className="shrink-0 text-[10px] font-semibold text-primary hover:text-primary/80 px-2 py-2 rounded-md hover:bg-primary/10 transition-colors flex items-center gap-1 min-h-9"
            >
              <Check className="w-3 h-3 shrink-0" /> <span className="leading-none">Mark all read</span>
            </button>
          )}
        </div>

        {/* On native, Radix ScrollArea wraps the viewport in extra nodes and
            intercepts wheel events that the Android WebView already handles
            natively — bypassing it gives true 60fps momentum scrolling.
            On web we keep ScrollArea for the custom scrollbar styling. */}
        {IS_NATIVE ? (
          <div
            className="flex-1 overflow-y-auto notif-scroll-gpu"
            style={{
              WebkitOverflowScrolling: 'touch',
              overscrollBehavior: 'contain',
              transform: 'translateZ(0)',
              contain: 'layout paint',
            }}
          >
            {listBody}
          </div>
        ) : (
          <ScrollArea className="flex-1">{listBody}</ScrollArea>
        )}
      </SheetContent>
    </Sheet>
  );
}
