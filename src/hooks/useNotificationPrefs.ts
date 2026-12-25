import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { readDevice, writeDevice } from '@/lib/deviceCache';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { detectUserTimezone, type MarketId } from '@/lib/marketHours';

/** The switches of Settings, as the columns of notification_preferences. */
export type NotificationSwitch =
  | 'notifications_enabled' | 'limit_filled' | 'stop_loss_hit' | 'take_profit_hit' | 'sip_updates'
  | 'price_alerts' | 'watchlist_alerts' | 'portfolio_updates' | 'market_open' | 'market_close' | 'daily_summary'
  | 'education' | 'announcements';
export type NotificationPrefs = Record<NotificationSwitch, boolean> & {
  selected_notification_markets: MarketId[];
  market_schedule_preferences: Record<string, Record<string, boolean>>;
};

const COLUMNS = 'notifications_enabled,limit_filled,stop_loss_hit,take_profit_hit,sip_updates,price_alerts,watchlist_alerts,portfolio_updates,market_open,market_close,daily_summary,education,announcements,selected_notification_markets,market_schedule_preferences';
const keyOf = (userId: string) => `notification_prefs:${userId}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the generated types are older than some columns
const table = () => (supabase as any).from('notification_preferences');

/**
 * The last known switches are there at once; the server answer replaces them. Only what the user
 * changed is written, so a failed load can never save defaults over the real choices.
 */
export function useNotificationPrefs(userId: string | null) {
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(() => (userId ? readDevice(keyOf(userId)) : null));
  const [failed, setFailed] = useState(false);
  const latest = useRef(prefs);
  const saving = useRef(0);
  const changes = useRef(0);
  const owner = useRef(userId);

  const show = useCallback((next: NotificationPrefs | null, from: string) => {
    if (owner.current !== from) return;
    latest.current = next;
    setPrefs(next);
    if (next) writeDevice(keyOf(from), next);
  }, []);

  const load = useCallback(async () => {
    const asked = owner.current;
    if (!asked) return;
    setFailed(false);
    const at = changes.current;
    let { data, error } = await table().select(COLUMNS).eq('user_id', asked).maybeSingle();
    // No row yet: the database fills in its own defaults, the same ones the senders use.
    if (!error && !data) ({ data, error } = await table().upsert({ user_id: asked }, { onConflict: 'user_id' }).select(COLUMNS).single());
    if (error) { if (owner.current === asked) setFailed(true); return; }
    if (changes.current === at) show(data, asked); // otherwise a switch was used meanwhile
  }, [show]);

  useEffect(() => {
    owner.current = userId;
    latest.current = userId ? readDevice(keyOf(userId)) : null;
    setPrefs(latest.current);
    void load();
  }, [userId, load]);

  const save = useCallback(async (patch: Partial<NotificationPrefs>) => {
    const asked = owner.current;
    const before = latest.current;
    if (!asked || !before) return;
    show({ ...before, ...patch }, asked);
    saving.current++;
    changes.current++;
    // The market job shows times in this zone. On iOS the zone stays on the device.
    const zone = usesLocalIosPreferences() ? {} : { user_timezone: detectUserTimezone() };
    const { data, error } = await table().upsert({ user_id: asked, ...zone, ...patch }, { onConflict: 'user_id' }).select(COLUMNS).single();
    saving.current--;
    if (error) {
      // Take back only this change; another switch may have been saved meanwhile.
      const undo = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof NotificationPrefs]]));
      if (latest.current) show({ ...latest.current, ...undo }, asked);
      toast.error('The change was not saved. Check your connection and try again.');
    } else if (saving.current === 0) show(data, asked);
  }, [show]);

  return { prefs, failed, load, save };
}
