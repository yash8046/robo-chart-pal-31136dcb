import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

const NOTIFICATION_RETENTION_DAYS = 7;

function getNotificationRetentionCutoff() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - NOTIFICATION_RETENTION_DAYS);
  return cutoff.toISOString();
}

export type NotificationRow = {
  id: string;
  category: 'market_insight' | 'education' | 'price_alert' | 'sip' | 'announcement';
  title: string;
  body: string;
  data: any;
  read: boolean;
  created_at: string;
};

/**
 * Fetches the user's notification history + unread count.
 * Subscribes to realtime inserts so the bell badge updates instantly.
 */
export function useNotifications() {
  const { user } = useAuth();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .gte('created_at', getNotificationRetentionCutoff())
      .order('created_at', { ascending: false })
      .limit(50);
    setItems((data || []) as NotificationRow[]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    fetchAll();

    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => setItems((prev) => [payload.new as NotificationRow, ...prev].slice(0, 50))
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user, fetchAll]);

  const unread = items.filter((n) => !n.read).length;

  const markRead = useCallback(async (id: string) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await supabase.from('notifications').update({ read: true }).eq('id', id);
  }, []);

  const markAllRead = useCallback(async () => {
    if (!user) return;
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false);
  }, [user]);

  const remove = useCallback(async (id: string) => {
    setItems((prev) => prev.filter((n) => n.id !== id));
    await supabase.from('notifications').delete().eq('id', id);
  }, []);

  return { items, unread, loading, markRead, markAllRead, remove, refetch: fetchAll };
}
