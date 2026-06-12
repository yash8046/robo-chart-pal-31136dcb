import { useEffect, useMemo, useState } from 'react';
import { Clock, Globe2, BellRing, BellOff } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import {
  MARKET_LABELS,
  MARKET_SESSIONS,
  type MarketId,
  detectUserTimezone,
  getStockMarketSlots,
  getMarketOpenCloseUtc,
  getCryptoScheduledSlots,
  CRYPTO_EVENT_SLOTS,
  TOP_MOVERS_FREQUENCIES,
  allTimezones,
  COMMON_TIMEZONES,
} from '@/lib/marketHours';

type Prefs = {
  user_timezone: string;
  notifications_enabled: boolean;
  selected_notification_markets: MarketId[];
  market_schedule_preferences: Record<string, Record<string, boolean>>;
  top_gainers_frequency: string;
  top_losers_frequency: string;
};

const DEFAULTS: Prefs = {
  user_timezone: 'Asia/Kolkata',
  notifications_enabled: true,
  selected_notification_markets: ['IN', 'US', 'CRYPTO'],
  market_schedule_preferences: {
    IN: { pre_open_15: true, open: true, post_open_30: false, hourly: false, midday: true, pre_close_60: true, close: true, eod_summary: true },
    US: { pre_open_15: true, open: true, post_open_30: false, hourly: false, midday: false, pre_close_60: true, close: true, eod_summary: true },
    CRYPTO: {
      morning_brief: true, midday: true, eod_summary: true,
      limit_executed: true, stop_loss_hit: true, take_profit_hit: true,
    },
  },
  top_gainers_frequency: 'open_close',
  top_losers_frequency: 'off',
};

export default function NotificationsMarketsSection() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const tzList = useMemo(() => allTimezones(), []);

  // Load + auto-detect timezone on mount
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any)
        .from('notification_preferences')
        .select('user_timezone, notifications_enabled, selected_notification_markets, market_schedule_preferences, top_gainers_frequency, top_losers_frequency')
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
      if (!data || (data.user_timezone === 'Asia/Kolkata' && detected !== 'Asia/Kolkata')) {
        merged.user_timezone = detected;
        await (supabase as any)
          .from('notification_preferences')
          .upsert({ user_id: user.id, user_timezone: detected }, { onConflict: 'user_id' });
      }

      setPrefs(merged);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [user]);

  const save = async (patch: Partial<Prefs>) => {
    if (!user) return;
    setPrefs(p => ({ ...p, ...patch }));
    await (supabase as any)
      .from('notification_preferences')
      .upsert({ user_id: user.id, ...patch }, { onConflict: 'user_id' });
  };

  const toggleMarket = (m: MarketId) => {
    const set = new Set(prefs.selected_notification_markets);
    set.has(m) ? set.delete(m) : set.add(m);
    save({ selected_notification_markets: Array.from(set) as MarketId[] });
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
          gainers={prefs.top_gainers_frequency}
          losers={prefs.top_losers_frequency}
          onToggleSlot={(slot, v) => toggleSlot(m, slot, v)}
          onGainers={(v) => save({ top_gainers_frequency: v })}
          onLosers={(v) => save({ top_losers_frequency: v })}
        />
      ))}
    </section>
  );
}

function MarketScheduleCard({
  market, userTz, slotPrefs, gainers, losers,
  onToggleSlot, onGainers, onLosers,
}: {
  market: MarketId;
  userTz: string;
  slotPrefs: Record<string, boolean>;
  gainers: string;
  losers: string;
  onToggleSlot: (slot: string, v: boolean) => void;
  onGainers: (v: string) => void;
  onLosers: (v: string) => void;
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

        {/* Event-driven toggles */}
        <div className="space-y-1.5 pt-2 border-t border-border/15">
          <p className="text-[10px] font-bold text-foreground/80">Order events <span className="text-muted-foreground/60 font-normal">— instant</span></p>
          {CRYPTO_EVENT_SLOTS.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-border/10 last:border-0">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-foreground truncate">{s.label}</p>
                <p className="text-[9.5px] text-muted-foreground/70">{s.desc}</p>
              </div>
              <Switch
                checked={slotPrefs[s.id] !== false}
                onCheckedChange={(v) => onToggleSlot(s.id, v)}
              />
            </div>
          ))}
        </div>

        <div className="pt-2 mt-1 border-t border-border/15 space-y-2">
          <FrequencyRow label="Top gainers" value={gainers} onChange={onGainers} />
          <FrequencyRow label="Top losers"  value={losers}  onChange={onLosers} />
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

      {/* Frequency selects */}
      <div className="pt-2 mt-1 border-t border-border/15 space-y-2">
        <FrequencyRow label="Top gainers" value={gainers} onChange={onGainers} />
        <FrequencyRow label="Top losers"  value={losers}  onChange={onLosers} />
      </div>
    </div>
  );
}

function FrequencyRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[11px] font-semibold text-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="text-[11px] bg-background/60 border border-border/30 rounded-md px-2 py-1 text-foreground"
      >
        {TOP_MOVERS_FREQUENCIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
      </select>
    </div>
  );
}
