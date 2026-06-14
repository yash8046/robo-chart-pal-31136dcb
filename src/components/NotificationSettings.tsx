import { useEffect, useState } from 'react';
import { Bell, BellOff, Moon } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { initPushNotifications, getNotificationPermissionStatus } from '@/lib/pushNotifications';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { IS_NATIVE } from '@/lib/isNative';

type Prefs = {
  price_alerts: boolean;
  ai_insights: boolean;
  sip_updates: boolean;
  announcements: boolean;
  market_insights: boolean;
  education: boolean;
  watchlist_alerts: boolean;
  portfolio_updates: boolean;
  quiet_hours_start: number;
  quiet_hours_end: number;
  daily_cap: number;
};

const DEFAULTS: Prefs = {
  price_alerts: true, ai_insights: true, sip_updates: true, announcements: true,
  market_insights: true, education: true, watchlist_alerts: true, portfolio_updates: true,
  quiet_hours_start: 22, quiet_hours_end: 7, daily_cap: 4,
};

const ROWS: { key: keyof Prefs; label: string; desc: string }[] = [
  { key: 'portfolio_updates', label: 'Portfolio movers', desc: 'When a holding (stock, crypto or SIP) moves ±3% or more' },
  { key: 'watchlist_alerts', label: 'Watchlist movers', desc: 'Hourly during market hours when a watchlist stock moves ±3% or more' },
  { key: 'market_insights', label: 'Market bells', desc: 'India: 9:15 AM & 3:30 PM IST · US: 7 PM & 11 PM IST' },
  { key: 'education',       label: 'Daily learning tips',   desc: '6:30 PM IST — one bite-sized concept per day' },
  { key: 'price_alerts',    label: 'Price alerts',          desc: 'When a watched stock crosses your threshold' },
  { key: 'ai_insights',     label: 'AI market signals',     desc: 'New AI insights for your watchlist' },
  { key: 'sip_updates',     label: 'SIP & portfolio',       desc: 'SIP installments and portfolio milestones' },
  { key: 'announcements',   label: 'Announcements',         desc: 'New features and important updates' },
];


const HOURS = Array.from({ length: 24 }, (_, i) => i);
const formatHour = (h: number) => `${(h % 12) || 12} ${h < 12 ? 'AM' : 'PM'}`;

export default function NotificationSettings() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [permission, setPermission] = useState<string>('default');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const perm = await getNotificationPermissionStatus();
      setPermission(perm);
      const { data } = await supabase
        .from('notification_preferences')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      if (data) setPrefs({ ...DEFAULTS, ...(data as any) });
      setLoading(false);
    })();
  }, [user]);

  const enable = async () => {
    if (!user) return;
    await initPushNotifications(user.id);
    const perm = await getNotificationPermissionStatus();
    setPermission(perm);
    if (perm === 'granted') toast.success('Push notifications enabled');
    else if (perm === 'denied') toast.error('Permission denied — enable in browser/system settings');
  };

  const update = async (patch: Partial<Prefs>) => {
    if (!user) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    await supabase
      .from('notification_preferences')
      .upsert({ user_id: user.id, ...next }, { onConflict: 'user_id' });
  };

  if (loading) return null;
  // Push notifications are only delivered on the native Android app. On the web
  // build the browser permission prompt is a dead-end ("Permission denied — open
  // settings"), so hide the entire panel there.
  if (!IS_NATIVE) return null;

  return (
    <div className="mx-4 mb-3 rounded-2xl p-4 bg-card border border-border">

      <div className="flex items-center gap-2 mb-3">
        {permission === 'granted' ? <Bell className="w-4 h-4 text-primary" /> : <BellOff className="w-4 h-4 text-muted-foreground" />}
        <p className="text-xs font-bold text-foreground">Push notifications</p>
      </div>

      {permission !== 'granted' && (
        <button
          onClick={enable}
          className="w-full mb-3 py-2 rounded-lg bg-primary/15 border border-primary/25 text-[11px] font-bold text-primary active:scale-[0.98] transition-transform"
        >
          {permission === 'denied' ? 'Permission denied — open settings' : 'Enable push notifications'}
        </button>
      )}

      {permission === 'granted' && (
        <button
          onClick={async () => {
            if (!user) return;
            const t = toast.loading('Sending test notification…');
            try {
              const { data, error } = await supabase.functions.invoke('send-push', {
                body: {
                  user_ids: [user.id],
                  category: 'announcement',
                  title: 'Test notification',
                  body: 'This is a test push from Algo Insight — your notifications are working.',
                  ignore_quiet_hours: true,
                  ignore_daily_cap: true,
                },
              });
              if (error) throw error;
              const sent = (data as any)?.sent ?? 0;
              if (sent > 0) toast.success(`Sent! Check your notifications.`, { id: t });
              else toast.error(`No device registered yet — open the app on your phone first.`, { id: t });
            } catch (e: any) {
              toast.error(`Failed: ${e?.message || 'unknown error'}`, { id: t });
            }
          }}
          className="w-full mb-3 py-2 rounded-lg bg-card/40 border border-border/30 text-[11px] font-bold text-foreground active:scale-[0.98] transition-transform"
        >
          Send test notification
        </button>
      )}


      <div className="space-y-2.5">
        {ROWS.map(({ key, label, desc }) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-foreground">{label}</p>
              <p className="text-[9px] text-muted-foreground/60 leading-snug">{desc}</p>
            </div>
            <Switch
              checked={prefs[key] as boolean}
              onCheckedChange={(v) => update({ [key]: v } as any)}
              disabled={permission !== 'granted'}
            />
          </div>
        ))}
      </div>

      {/* Quiet hours */}
      <div className="mt-4 pt-3 border-t border-border/10">
        <div className="flex items-center gap-2 mb-2">
          <Moon className="w-3.5 h-3.5 text-muted-foreground" />
          <p className="text-[11px] font-bold text-foreground">Quiet hours</p>
          <span className="text-[9px] text-muted-foreground/60">No push between</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={prefs.quiet_hours_start}
            onChange={(e) => update({ quiet_hours_start: Number(e.target.value) })}
            className="text-[11px] bg-background/60 border border-border/30 rounded-md px-2 py-1.5 text-foreground"
            disabled={permission !== 'granted'}
          >
            {HOURS.map((h) => <option key={h} value={h}>{formatHour(h)}</option>)}
          </select>
          <select
            value={prefs.quiet_hours_end}
            onChange={(e) => update({ quiet_hours_end: Number(e.target.value) })}
            className="text-[11px] bg-background/60 border border-border/30 rounded-md px-2 py-1.5 text-foreground"
            disabled={permission !== 'granted'}
          >
            {HOURS.map((h) => <option key={h} value={h}>{formatHour(h)}</option>)}
          </select>
        </div>

        <div className="flex items-center justify-between mt-3">
          <div>
            <p className="text-[11px] font-semibold text-foreground">Daily cap</p>
            <p className="text-[9px] text-muted-foreground/60">Max push notifications per day</p>
          </div>
          <select
            value={prefs.daily_cap}
            onChange={(e) => update({ daily_cap: Number(e.target.value) })}
            className="text-[11px] bg-background/60 border border-border/30 rounded-md px-2 py-1.5 text-foreground"
            disabled={permission !== 'granted'}
          >
            {[3,5,7,10,15,20].map((n) => <option key={n} value={n}>{n}/day</option>)}
          </select>
        </div>
      </div>
    </div>
  );
}
