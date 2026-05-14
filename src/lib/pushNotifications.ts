import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { deleteWebPushToken, requestWebPushToken, onForegroundMessage } from './firebaseClient';
import { toast } from 'sonner';
import { isFeatureEnabled } from '@/lib/featureFlags';

type Platform = 'android' | 'ios' | 'web';

/**
 * Navigate to an in-app deep link from a notification payload.
 * Accepts either an in-app path ("/credits", "credits", "#/credits")
 * or a full URL on the same origin. Uses HashRouter so we update
 * `window.location.hash` to keep the SPA router in sync.
 */
function navigateToDeepLink(link: string) {
  if (!link) return;
  try {
    let path = String(link).trim();
    if (/^https?:\/\//i.test(path)) {
      try {
        const u = new URL(path);
        path = (u.hash ? u.hash.replace(/^#/, '') : u.pathname + u.search) || '/';
      } catch { /* ignore */ }
    }
    if (path.startsWith('#')) path = path.slice(1);
    if (!path.startsWith('/')) path = '/' + path;
    window.location.hash = '#' + path;
  } catch (e) {
    console.warn('[fcm] deep link nav failed', e);
  }
}

async function saveToken(userId: string, token: string, platform: Platform) {
  try {
    await (supabase as any).rpc('register_device_token', {
      _user_id: userId,
      _token: token,
      _platform: platform,
      _device_info: { app: 'algo-insight' },
    });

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
  if (!isFeatureEnabled('push_notifications_enabled', true)) {
    await detachPushNotifications(userId);
    return;
  }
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
        const data = (notification as any).data || {};
        const link = data.deep_link || data.deepLink;
        toast.message(notification.title || 'Notification', {
          description: notification.body,
          action: link ? { label: 'Open', onClick: () => navigateToDeepLink(link) } : undefined,
        });
      });

      // Tap on the system-tray notification (app in background or closed)
      PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = (action.notification as any)?.data || {};
        const link = data.deep_link || data.deepLink;
        if (link) navigateToDeepLink(link);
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
      const link = payload?.data?.deep_link || payload?.data?.deepLink;
      toast.message(title, {
        description: body,
        action: link ? { label: 'Open', onClick: () => navigateToDeepLink(String(link)) } : undefined,
      });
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
    if (userId) {
      await (supabase as any).rpc('detach_device_token', { _user_id: userId, _token: null });
    }
  } catch (e) {
    console.warn('[fcm] detach token cleanup failed', e);
  }
}
