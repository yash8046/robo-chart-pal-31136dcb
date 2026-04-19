import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { initPushNotifications, getNotificationPermissionStatus } from '@/lib/pushNotifications';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';

type Prefs = {
  price_alerts: boolean;
  ai_insights: boolean;
  sip_updates: boolean;
  announcements: boolean;
};

const DEFAULTS: Prefs = { price_alerts: true, ai_insights: true, sip_updates: true, announcements: true };

const ROWS: { key: keyof Prefs; label: string; desc: string }[] = [
  { key: 'price_alerts', label: 'Price alerts', desc: 'When a watched stock crosses your threshold' },
  { key: 'ai_insights', label: 'AI market signals', desc: 'New AI insights for your watchlist' },
  { key: 'sip_updates', label: 'SIP & portfolio', desc: 'SIP installments and portfolio milestones' },
  { key: 'announcements', label: 'Announcements', desc: 'New features and important updates' },
];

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
        .select('price_alerts, ai_insights, sip_updates, announcements')
        .eq('user_id', user.id)
        .maybeSingle();
      if (data) setPrefs(data as Prefs);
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

  const update = async (key: keyof Prefs, value: boolean) => {
    if (!user) return;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    await supabase
      .from('notification_preferences')
      .upsert({ user_id: user.id, ...next }, { onConflict: 'user_id' });
  };

  if (loading) return null;

  return (
    <div className="mx-4 mb-3 rounded-2xl p-4" style={{
      background: 'linear-gradient(135deg, rgba(20,30,48,0.9) 0%, rgba(10,15,25,0.95) 100%)',
      border: '1px solid rgba(255,255,255,0.06)',
    }}>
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

      <div className="space-y-2.5">
        {ROWS.map(({ key, label, desc }) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-foreground">{label}</p>
              <p className="text-[9px] text-muted-foreground/60 leading-snug">{desc}</p>
            </div>
            <Switch
              checked={prefs[key]}
              onCheckedChange={(v) => update(key, v)}
              disabled={permission !== 'granted'}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
