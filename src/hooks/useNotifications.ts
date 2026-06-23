import { useEffect, useState, useCallback, useMemo } from 'react';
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
  category: 'market_insight' | 'education' | 'price_alert' | 'sip' | 'announcement' | string;
  title: string;
  body: string;
  data: {
    url?: string;
    phase?: string;
    type?: string;
    badge?: string;
    importance?: number;
    change?: number;
    symbols?: string[];
    sparkline?: number[];
    snapshot?: Record<string, number | null>;
    dedupe_key?: string;
    cta?: string;
    [key: string]: any;
  } | null;
  read: boolean;
  created_at: string;
  /** true if this came from broadcast_notifications */
  _broadcast?: boolean;
};

/**
 * Fetches the user's notification history + unread count.
 * Merges personal notifications (price_alert, sip, etc.) with
 * broadcast notifications (market_insight, education) which are stored once for all users.
 * Subscribes to realtime inserts so the bell badge updates instantly.
 */
export function useNotifications() {
  const { user } = useAuth();
  const [personalItems, setPersonalItems] = useState<NotificationRow[]>([]);
  const [broadcastItems, setBroadcastItems] = useState<NotificationRow[]>([]);
  const [broadcastReadIds, setBroadcastReadIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    if (!user) return;
    const cutoff = getNotificationRetentionCutoff();

    // Fetch personal notifications, broadcast notifications, and broadcast reads in parallel
    const [personalRes, broadcastRes, readsRes] = await Promise.all([
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('broadcast_notifications')
        .select('*')
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('broadcast_notification_reads')
        .select('broadcast_id')
        .eq('user_id', user.id),
    ]);

    setPersonalItems((personalRes.data || []) as NotificationRow[]);

    const readSet = new Set<string>((readsRes.data || []).map((r: any) => r.broadcast_id));
    setBroadcastReadIds(readSet);

    const broadcasts: NotificationRow[] = (broadcastRes.data || []).map((b: any) => ({
      id: b.id,
      category: b.category,
      title: b.title,
      body: b.body,
      data: b.data,
      read: readSet.has(b.id),
      created_at: b.created_at,
      _broadcast: true,
    }));
    setBroadcastItems(broadcasts);

    setLoading(false);
  }, [user]);

  // Derive a friendly first name for {name} interpolation in notifications.
  const displayName = useMemo(() => {
    const meta = (user?.user_metadata ?? {}) as { full_name?: string; name?: string };
    const raw = (meta.full_name || meta.name || user?.email?.split('@')[0] || 'there').trim();
    return raw.split(/\s+/)[0] || 'there';
  }, [user]);

  // Merge, personalize ({name} → displayName), and sort all items
  const items = useMemo(() => {
    const personalize = <T extends NotificationRow>(n: T): T => ({
      ...n,
      title: n.title?.includes('{name}') ? n.title.split('{name}').join(displayName) : n.title,
      body: n.body?.includes('{name}') ? n.body.split('{name}').join(displayName) : n.body,
    });
    const all = [
      ...personalItems.map(n => personalize({ ...n, _broadcast: false as const })),
      ...broadcastItems.map(personalize),
    ];
    // Sort order:
    //   1. Unread above read.
    //   2. High-signal actionable categories (sip failures, price alerts,
    //      portfolio risk, limit orders) above noisy informational pings
    //      (market_session, market_insight, education). The dashboard fires
    //      ~15+ market_session notifications a day and used to bury a single
    //      "SIP Failed" notification past the visible 8-row cutoff in the
    //      NotificationCenter — even though it was in the DB. This priority
    //      keeps the items that need user action on top.
    //   3. Newest first within the same tier.
    const HIGH_SIGNAL = new Set(['sip', 'price_alert', 'portfolio_update', 'limit_order', 'announcement']);
    const priority = (n: NotificationRow) => (HIGH_SIGNAL.has(n.category) ? 0 : 1);
    return all.sort((a, b) => {
      if (a.read !== b.read) return a.read ? 1 : -1;
      const pa = priority(a), pb = priority(b);
      if (pa !== pb) return pa - pb;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [personalItems, broadcastItems, displayName]);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    fetchAll();

    // Realtime for personal notifications
    const personalChannel = supabase
      .channel(`notifications-${user.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => setPersonalItems((prev) => {
          const incoming = payload.new as NotificationRow;
          if (prev.some((n) => n.id === incoming.id)) return prev;
          return [incoming, ...prev]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 50);
        })
      )
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => setPersonalItems((prev) => prev.map(n => n.id === (payload.new as any).id ? { ...n, ...(payload.new as NotificationRow) } : n))
      )
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => setPersonalItems((prev) => prev.filter(n => n.id !== (payload.old as any).id))
      )
      .subscribe();

    // Realtime for broadcast notifications (all inserts, no user filter)
    const broadcastChannel = supabase
      .channel('broadcast-notifications')
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'broadcast_notifications' },
        (payload) => setBroadcastItems((prev) => {
          const incoming = payload.new as any;
          if (prev.some((n) => n.id === incoming.id)) return prev;
          const row: NotificationRow = {
            id: incoming.id,
            category: incoming.category,
            title: incoming.title,
            body: incoming.body,
            data: incoming.data,
            read: false,
            created_at: incoming.created_at,
            _broadcast: true,
          };
          return [row, ...prev]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 50);
        })
      )
      .subscribe();

    return () => {
      supabase.removeChannel(personalChannel);
      supabase.removeChannel(broadcastChannel);
    };
  }, [user, fetchAll]);

  const unread = items.filter((n) => !n.read).length;

  const markRead = useCallback(async (id: string) => {
    if (!user) return;
    // Check if it's a broadcast
    const item = items.find(n => n.id === id);
    if (item?._broadcast) {
      setBroadcastReadIds(prev => new Set([...prev, id]));
      setBroadcastItems(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      const { error } = await supabase.from('broadcast_notification_reads').upsert(
        { broadcast_id: id, user_id: user.id },
        { onConflict: 'broadcast_id,user_id' }
      );
      if (error) {
        console.error('[notifications] markRead broadcast failed:', error);
        await fetchAll();
      }
    } else {
      setPersonalItems(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      const { data, error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('id', id)
        .eq('user_id', user.id)
        .select('id');
      if (error || !data || data.length === 0) {
        console.error('[notifications] markRead failed (no rows updated):', error);
        await fetchAll();
      }
    }
  }, [items, user, fetchAll]);

  const markAllRead = useCallback(async () => {
    if (!user) return;

    // Mark all personal as read (optimistic)
    setPersonalItems(prev => prev.map(n => ({ ...n, read: true })));
    const { error: pErr } = await supabase
      .from('notifications')
      .update({ read: true })
      .eq('user_id', user.id)
      .eq('read', false)
      .select('id');
    if (pErr) {
      console.error('[notifications] markAllRead personal failed:', pErr);
    }

    // Mark all unread broadcasts as read
    const unreadBroadcasts = broadcastItems.filter(n => !n.read);
    if (unreadBroadcasts.length) {
      const newReadIds = new Set([...broadcastReadIds, ...unreadBroadcasts.map(n => n.id)]);
      setBroadcastReadIds(newReadIds);
      setBroadcastItems(prev => prev.map(n => ({ ...n, read: true })));
      const rows = unreadBroadcasts.map(n => ({ broadcast_id: n.id, user_id: user.id }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from('broadcast_notification_reads').upsert(
          rows.slice(i, i + 500),
          { onConflict: 'broadcast_id,user_id' }
        );
        if (error) console.error('[notifications] markAllRead broadcast failed:', error);
      }
    }

    // Re-sync from server to confirm persistence
    await fetchAll();
  }, [user, broadcastItems, broadcastReadIds, fetchAll]);

  const remove = useCallback(async (id: string) => {
    const item = items.find(n => n.id === id);
    if (item?._broadcast) {
      // For broadcasts, just mark as read (hide from user's view)
      setBroadcastItems(prev => prev.filter(n => n.id !== id));
      if (user) {
        await supabase.from('broadcast_notification_reads').upsert(
          { broadcast_id: id, user_id: user.id },
          { onConflict: 'broadcast_id,user_id' }
        );
      }
    } else {
      setPersonalItems(prev => prev.filter(n => n.id !== id));
      await supabase.from('notifications').delete().eq('id', id);
    }
  }, [items, user]);

  return { items, unread, loading, markRead, markAllRead, remove, refetch: fetchAll };
}
