import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { deleteWebPushToken, requestWebPushToken, onForegroundMessage } from './firebaseClient';
import { toast } from 'sonner';

type Platform = 'android' | 'ios' | 'web';

async function saveToken(userId: string, token: string, platform: Platform) {
  try {
    // A physical FCM token belongs to the current signed-in account only. If the
    // same phone/browser logs into another account, detach the token first so
    // the old account cannot keep receiving pushes on this device.
    await supabase
      .from('device_tokens')
      .delete()
      .eq('token', token)
      .neq('user_id', userId);

    // Purge any OTHER tokens this user has on the same platform. FCM rotates
    // tokens on reinstall / clear-data / app-update, leaving stale rows that
    // cause the user to receive the SAME push 2-3 times on a single device.
    // Keeping one token per (user, platform) guarantees one push per device.
    await supabase
      .from('device_tokens')
      .delete()
      .eq('user_id', userId)
      .eq('platform', platform)
      .neq('token', token);

    await supabase
      .from('device_tokens')
      .upsert(
        { user_id: userId, token, platform, last_seen_at: new Date().toISOString() },
        { onConflict: 'user_id,token' }
      );

    // Ensure user has a notification_preferences row so broadcast notifications
    // include them. Uses insert-ignore (onConflict) to avoid overwriting existing prefs.
    await supabase
      .from('notification_preferences')
      .upsert(
        { user_id: userId },
        { onConflict: 'user_id', ignoreDuplicates: true }
      );
  } catch (e) {
    console.warn('[fcm] failed to save token', e);
  }
}

/**
 * Initialize push notifications for the signed-in user.
 * - Native (Capacitor Android/iOS): registers via @capacitor/push-notifications
 * - Web: registers Firebase web SDK + service worker
 *
 * Idempotent: safe to call multiple times. Listeners are only attached once
 * per session to prevent DUPLICATE notifications/toasts.
 */
let initializedForUser: string | null = null;
let initInFlight: Promise<void> | null = null;
let foregroundUnsubscribe: (() => void) | null = null;

export async function initPushNotifications(userId: string) {
  if (!userId) return;
  if (initializedForUser === userId) return;
  if (initInFlight) return initInFlight;

  initInFlight = (async () => {
    await _initPushNotifications(userId);
    initializedForUser = userId;
  })().finally(() => { initInFlight = null; });

  return initInFlight;
}

async function _initPushNotifications(userId: string) {
  if (!userId) return;

  if (Capacitor.isNativePlatform()) {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const platform: Platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';

      await PushNotifications.removeAllListeners();

      const perm = await PushNotifications.checkPermissions();
      if (perm.receive !== 'granted') {
        const req = await PushNotifications.requestPermissions();
        if (req.receive !== 'granted') return;
      }

      await PushNotifications.register();

      PushNotifications.addListener('registration', async (t) => {
        await saveToken(userId, t.value, platform);
      });

      PushNotifications.addListener('registrationError', (err) => {
        console.warn('[fcm] native registration error', err);
      });

      // Dedup: Android can deliver the same push twice (system tray + foreground listener),
      // and Capacitor occasionally double-fires this event. Track recent IDs/bodies briefly.
      const recentPushes = new Map<string, number>();
      const DEDUP_WINDOW_MS = 5000;

      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        const key =
          (notification as any).id ||
          `${notification.title || ''}|${notification.body || ''}`;
        const now = Date.now();
        const last = recentPushes.get(key);
        if (last && now - last < DEDUP_WINDOW_MS) return; // duplicate, skip
        recentPushes.set(key, now);
        // Garbage-collect old entries
        for (const [k, t] of recentPushes) {
          if (now - t > DEDUP_WINDOW_MS) recentPushes.delete(k);
        }
        toast.message(notification.title || 'Notification', { description: notification.body });
      });
    } catch (e) {
      console.warn('[fcm] native init failed', e);
    }
    return;
  }

  // ─── Web ───
  try {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') return;
    } else if (Notification.permission !== 'granted') {
      return;
    }

    const token = await requestWebPushToken();
    if (token) await saveToken(userId, token, 'web');

    foregroundUnsubscribe?.();
    foregroundUnsubscribe = await onForegroundMessage((payload) => {
      const title = payload?.notification?.title || payload?.data?.title || 'Algo Insight';
      const body = payload?.notification?.body || payload?.data?.body || '';
      toast.message(title, { description: body });
    });
  } catch (e) {
    console.warn('[fcm] web init failed', e);
  }
}

export async function getNotificationPermissionStatus(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const p = await PushNotifications.checkPermissions();
      if (p.receive === 'granted') return 'granted';
      if (p.receive === 'denied') return 'denied';
      return 'default';
    } catch { return 'unsupported'; }
  }
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission as any;
}

export async function detachPushNotifications(userId?: string | null) {
  initializedForUser = null;
  initInFlight = null;
  foregroundUnsubscribe?.();
  foregroundUnsubscribe = null;

  try {
    if (Capacitor.isNativePlatform()) {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      await PushNotifications.removeAllListeners();
    } else {
      const token = await requestWebPushToken();
      if (token) await deleteWebPushToken();
    }
  } catch (e) {
    console.warn('[fcm] detach listener cleanup failed', e);
  }

  try {
    let query = supabase.from('device_tokens').delete();
    if (userId) query = query.eq('user_id', userId);
    await query;
  } catch (e) {
    console.warn('[fcm] detach token cleanup failed', e);
  }
}
