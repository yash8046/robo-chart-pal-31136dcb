import { useEffect, useMemo, useState } from 'react';
import { Clock, Globe2, BellRing, BellOff, Bell } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { initPushNotifications, getNotificationPermissionStatus } from '@/lib/pushNotifications';
import { toast } from 'sonner';
import { readIosPreferences, saveIosPreferences, usesLocalIosPreferences } from '@/lib/iosPrivacy';
import {
  MARKET_LABELS,
  MARKET_SESSIONS,
  type MarketId,
  detectUserTimezone,
  getStockMarketSlots,
  getMarketOpenCloseUtc,
  getCryptoScheduledSlots,
  
  allTimezones,
  COMMON_TIMEZONES,
} from '@/lib/marketHours';

type Prefs = {
  user_timezone: string;
  notifications_enabled: boolean;
  selected_notification_markets: MarketId[];
  market_schedule_preferences: Record<string, Record<string, boolean>>;
};

const DEFAULTS: Prefs = {
  user_timezone: 'Asia/Kolkata',
  notifications_enabled: true,
  selected_notification_markets: ['IN', 'US', 'CRYPTO'],
  market_schedule_preferences: {
    IN: { pre_open_15: false, open: true, post_open_30: false, hourly: false, midday: true, pre_close_60: false, close: true, eod_summary: true },
    US: { pre_open_15: false, open: true, post_open_30: false, hourly: false, midday: false, pre_close_60: false, close: true, eod_summary: true },
    CRYPTO: {
      morning_brief: true, midday: true, eod_summary: true,
      limit_executed: true, stop_loss_hit: true, take_profit_hit: true,
    },
  },
};

type PushPrefs = {
  price_alerts: boolean;
  sip_updates: boolean;
  announcements: boolean;
  market_insights: boolean;
  education: boolean;
  watchlist_alerts: boolean;
  portfolio_updates: boolean;
};

const PUSH_DEFAULTS: PushPrefs = {
  price_alerts: true, sip_updates: true, announcements: true,
  market_insights: true, education: true, watchlist_alerts: true, portfolio_updates: true,
};

const PUSH_ROWS: { key: keyof PushPrefs; label: string; desc: string }[] = [
  { key: 'portfolio_updates', label: 'Portfolio movers', desc: 'When a holding (stock, crypto or SIP) moves ±3% or more' },
  { key: 'watchlist_alerts', label: 'Watchlist movers', desc: 'Hourly during market hours when a watchlist stock moves ±3% or more' },
  { key: 'market_insights', label: 'Market bells', desc: 'India: 9:15 AM & 3:30 PM IST · US: 7 PM & 11 PM IST' },
  { key: 'education',       label: 'Daily learning tips',   desc: '6:30 PM IST — one bite-sized concept per day' },
  { key: 'price_alerts',    label: 'Price alerts',          desc: 'When a watched stock crosses your threshold' },
  { key: 'sip_updates',     label: 'SIP & portfolio',       desc: 'SIP installments and portfolio milestones' },
  { key: 'announcements',   label: 'Announcements',         desc: 'New features and important updates' },
];

export default function NotificationsMarketsSection() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [pushPrefs, setPushPrefs] = useState<PushPrefs>(PUSH_DEFAULTS);
  const [permission, setPermission] = useState<string>('default');
  const tzList = useMemo(() => allTimezones(), []);

  // Load + auto-detect timezone on mount
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const perm = await getNotificationPermissionStatus();
      if (!cancelled) setPermission(perm);

      const { data } = await (supabase as any)
        .from('notification_preferences')
        .select('user_timezone, notifications_enabled, selected_notification_markets, market_schedule_preferences, portfolio_updates, watchlist_alerts, market_insights, education, price_alerts, sip_updates, announcements')
        .eq('user_id', user.id)
        .maybeSingle();
      if (cancelled) return;

      const merged: Prefs = {
        ...DEFAULTS,
        ...(data || {}),
        market_schedule_preferences: {
          ...DEFAULTS.market_schedule_preferences,
          ...((data?.market_schedule_preferences) || {}),
        },
      };

      // Auto-detect & persist timezone the very first time
      const detected = detectUserTimezone();
      if (usesLocalIosPreferences()) {
        merged.user_timezone = readIosPreferences(user.id).notification_timezone || detected;
      } else if (!data || (data.user_timezone === 'Asia/Kolkata' && detected !== 'Asia/Kolkata')) {
        merged.user_timezone = detected;
        await (supabase as any)
          .from('notification_preferences')
          .upsert({ user_id: user.id, user_timezone: detected }, { onConflict: 'user_id' });
      }

      setPrefs(merged);
      setPushPrefs({ ...PUSH_DEFAULTS, ...(data || {}) });
      setLoaded(true);
    })();
    return () => { cancelled = true; };
    // Keyed on user.id (not the user object) so token refreshes don't
    // re-run the loader mid-toggle and snap the switches back.
  }, [user?.id]);

  // Listen for cascading updates from the Notification Types section so the
  // per-market schedule toggles re-render immediately when a top-level
  // category (e.g. Market open reminder, Limit order filled) is flipped.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setPrefs(p => ({
        ...p,
        ...detail,
        market_schedule_preferences: {
          ...p.market_schedule_preferences,
          ...(detail.market_schedule_preferences || {}),
        },
      }));
    };
    window.addEventListener('notification-prefs-updated', handler);
    return () => window.removeEventListener('notification-prefs-updated', handler);
  }, []);

  const save = async (patch: Partial<Prefs>) => {
    if (!user) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (usesLocalIosPreferences() && patch.user_timezone) {
      saveIosPreferences(user.id, { notification_timezone: patch.user_timezone });
      return;
    }
    // Persist the full snapshot so a first-time INSERT doesn't leave
    // every other column at its DB default (which would visibly reset
    // unrelated toggles on the next load).
    const { user_timezone, ...deliveryPrefs } = next;
    await (supabase as any)
      .from('notification_preferences')
      .upsert({ user_id: user.id, ...(usesLocalIosPreferences() ? deliveryPrefs : next), ...pushPrefs }, { onConflict: 'user_id' });
  };

  const toggleMarket = (m: MarketId) => {
    const set = new Set(prefs.selected_notification_markets);
    set.has(m) ? set.delete(m) : set.add(m);
    save({ selected_notification_markets: Array.from(set) as MarketId[] });
  };

  const enablePush = async () => {
    if (!user) return;
    await initPushNotifications(user.id);
    const perm = await getNotificationPermissionStatus();
    setPermission(perm);
    if (perm === 'granted') toast.success('Push notifications enabled');
    else if (perm === 'denied') toast.error('Permission denied — enable in browser/system settings');
  };

  const updatePushPref = async (patch: Partial<PushPrefs>) => {
    if (!user) return;
    const next = { ...pushPrefs, ...patch };
    setPushPrefs(next);
    const { user_timezone, ...deliveryPrefs } = prefs;
    await (supabase as any)
      .from('notification_preferences')
      .upsert({ user_id: user.id, ...(usesLocalIosPreferences() ? deliveryPrefs : prefs), ...next }, { onConflict: 'user_id' });
  };

  const toggleSlot = (market: MarketId, slot: string, value: boolean) => {
    const next = {
      ...prefs.market_schedule_preferences,
      [market]: { ...(prefs.market_schedule_preferences[market] || {}), [slot]: value },
    };
    save({ market_schedule_preferences: next });
  };

  if (!loaded) {
    return (
      <section className="px-4 pt-6">
        <div className="rounded-2xl p-4 border border-border/20 bg-card/40 text-[11px] text-muted-foreground">
          Loading notification preferences…
        </div>
      </section>
    );
  }

  return (
    <section className="px-4 pt-6 space-y-3">
      <div className="flex items-center gap-2 mb-1">
        <BellRing className="w-4 h-4 text-primary" />
        <h2 className="text-[11px] font-black uppercase tracking-wider text-foreground">Notifications & Markets</h2>
      </div>

      {/* Global pause */}
      <div
        className="rounded-2xl p-4 bg-card border border-border flex items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <p className="text-[12px] font-bold text-foreground flex items-center gap-1.5">
            {prefs.notifications_enabled ? <BellRing className="w-3.5 h-3.5 text-primary" /> : <BellOff className="w-3.5 h-3.5 text-muted-foreground" />}
            All notifications
          </p>
          <p className="text-[10px] text-muted-foreground/70 leading-snug mt-0.5">
            Master switch — turn everything off without losing your settings.
          </p>
        </div>
        <Switch checked={prefs.notifications_enabled} onCheckedChange={(v) => save({ notifications_enabled: v })} />
      </div>

      {/* Timezone */}
      <div
        className="rounded-2xl p-4 bg-card border border-border space-y-2"
      >
        <div className="flex items-center gap-2">
          <Globe2 className="w-3.5 h-3.5 text-primary" />
          <p className="text-[11px] font-bold text-foreground">Your timezone</p>
        </div>
        <p className="text-[9px] text-muted-foreground/60">Auto-detected. DST is handled automatically.</p>
        <select
          value={prefs.user_timezone}
          onChange={(e) => save({ user_timezone: e.target.value })}
          className="w-full mt-1 text-[12px] bg-background/60 border border-border/30 rounded-lg px-2.5 py-2 text-foreground font-mono"
        >
          <optgroup label="Common">
            {COMMON_TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
          </optgroup>
          {tzList.length > COMMON_TIMEZONES.length && (
            <optgroup label="All timezones">
              {tzList.filter(tz => !COMMON_TIMEZONES.includes(tz)).map(tz => <option key={tz} value={tz}>{tz}</option>)}
            </optgroup>
          )}
        </select>
      </div>

      {/* Market selection */}
      <div
        className="rounded-2xl p-4 bg-card border border-border space-y-3"
      >
        <p className="text-[11px] font-bold text-foreground">Notify me about</p>
        <p className="text-[9px] text-muted-foreground/60 -mt-2">Choose any combination. This does not change your trading region.</p>
        <div className="flex flex-wrap gap-2">
          {(['IN', 'US', 'CRYPTO'] as MarketId[]).map((m) => {
            const active = prefs.selected_notification_markets.includes(m);
            const meta = MARKET_LABELS[m];
            return (
              <button
                key={m}
                onClick={() => toggleMarket(m)}
                className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-all active:scale-95 ${
                  active ? 'border-primary/60 bg-primary/15 text-foreground' : 'border-border/30 bg-card/40 text-muted-foreground'
                }`}
              >
                <span>{meta.emoji}</span>
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Market hours preview + per-slot toggles */}
      {prefs.selected_notification_markets.map((m) => (
        <MarketScheduleCard
          key={m}
          market={m}
          userTz={prefs.user_timezone}
          slotPrefs={prefs.market_schedule_preferences[m] || {}}
          onToggleSlot={(slot, v) => toggleSlot(m, slot, v)}
        />
      ))}

      {/* Push notification toggles */}
      <div className="rounded-2xl p-4 bg-card border border-border">
        <div className="flex items-center gap-2 mb-3">
          {permission === 'granted' ? <Bell className="w-4 h-4 text-primary" /> : <BellOff className="w-4 h-4 text-muted-foreground" />}
          <p className="text-xs font-bold text-foreground">Push notifications</p>
        </div>

        {permission !== 'granted' && (
          <button
            onClick={enablePush}
            className="w-full mb-3 py-2 rounded-lg bg-primary/15 border border-primary/25 text-[11px] font-bold text-primary active:scale-[0.98] transition-transform"
          >
            {permission === 'denied' ? 'Permission denied — open settings' : 'Enable push notifications'}
          </button>
        )}

        {permission === 'granted' && (
          <p className="mb-3 text-[10px] text-muted-foreground/70">
            Push notifications are enabled on this device.
          </p>
        )}

        <div className="space-y-2.5">
          {PUSH_ROWS.map(({ key, label, desc }) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-foreground">{label}</p>
                <p className="text-[9px] text-muted-foreground/60 leading-snug">{desc}</p>
              </div>
              <Switch
                checked={pushPrefs[key] as boolean}
                onCheckedChange={(v) => updatePushPref({ [key]: v } as any)}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function MarketScheduleCard({
  market, userTz, slotPrefs,
  onToggleSlot,
}: {
  market: MarketId;
  userTz: string;
  slotPrefs: Record<string, boolean>;
  onToggleSlot: (slot: string, v: boolean) => void;
}) {
  const meta = MARKET_LABELS[market];

  if (market === 'CRYPTO') {
    const slots = getCryptoScheduledSlots(userTz);
    return (
      <div className="rounded-2xl p-4 bg-card border border-border space-y-3">
        <p className="text-[12px] font-bold text-foreground">{meta.emoji} {meta.label}</p>
        <p className="text-[10px] text-muted-foreground/70 -mt-1">
          Crypto trades 24/7. Daily summaries fire at your local time below.
        </p>

        {/* Scheduled daily slots */}
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold text-foreground/80 flex items-center gap-1">
            <Clock className="w-3 h-3" /> Daily summaries
          </p>
          {slots.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-border/10 last:border-0">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-foreground truncate">{s.label}</p>
                <p className="text-[9.5px] font-mono text-muted-foreground/80">{s.localTime} · {userTz}</p>
              </div>
              <Switch
                checked={slotPrefs[s.id] !== false}
                onCheckedChange={(v) => onToggleSlot(s.id, v)}
              />
            </div>
          ))}
        </div>

      </div>
    );
  }

  const session = MARKET_SESSIONS[market];
  const slots = getStockMarketSlots(market, userTz);
  const { open, close } = getMarketOpenCloseUtc(market);
  const fmtLocal = (utcMs: number) =>
    new Intl.DateTimeFormat('en-US', { timeZone: userTz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(utcMs));
  const fmtNative = (h: number, m: number) =>
    `${((h % 12) || 12)}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;

  return (
    <div
      className="rounded-2xl p-4 bg-card border border-border space-y-3"
    >
      <p className="text-[12px] font-bold text-foreground">{meta.emoji} {meta.label}</p>

      {/* Hours preview */}
      <div className="rounded-xl bg-background/40 border border-border/20 p-2.5 grid grid-cols-2 gap-2 text-[10.5px]">
        <div>
          <p className="text-muted-foreground/60 mb-0.5">Market hours</p>
          <p className="font-mono text-foreground">{fmtNative(session.openH, session.openM)} – {fmtNative(session.closeH, session.closeM)}</p>
          <p className="text-[9px] text-muted-foreground/60">{session.zone.split('/')[1].replace('_', ' ')} time</p>
        </div>
        <div>
          <p className="text-muted-foreground/60 mb-0.5">Your local time</p>
          <p className="font-mono text-primary">{fmtLocal(open)} – {fmtLocal(close)}</p>
          <p className="text-[9px] text-muted-foreground/60">{userTz}</p>
        </div>
      </div>

      {/* Slot toggles */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-bold text-foreground/80 flex items-center gap-1"><Clock className="w-3 h-3" /> Session reminders</p>
        {slots.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-border/10 last:border-0">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-foreground truncate">{s.label}</p>
              <p className="text-[9.5px] font-mono text-muted-foreground/80">{s.localTime}</p>
            </div>
            <Switch
              checked={!!slotPrefs[s.id]}
              onCheckedChange={(v) => onToggleSlot(s.id, v)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

