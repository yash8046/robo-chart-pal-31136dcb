import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { requestWebPushToken, onForegroundMessage } from './firebaseClient';
import { toast } from 'sonner';

type Platform = 'android' | 'ios' | 'web';

async function saveToken(userId: string, token: string, platform: Platform) {
  try {
    await supabase
      .from('device_tokens')
      .upsert(
        { user_id: userId, token, platform, last_seen_at: new Date().toISOString() },
        { onConflict: 'user_id,token' }
      );
  } catch (e) {
    console.warn('[fcm] failed to save token', e);
  }
}

/**
 * Initialize push notifications for the signed-in user.
 * - Native (Capacitor Android/iOS): registers via @capacitor/push-notifications
 * - Web: registers Firebase web SDK + service worker
 */
export async function initPushNotifications(userId: string) {
  if (!userId) return;

  if (Capacitor.isNativePlatform()) {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const platform: Platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';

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

      PushNotifications.addListener('pushNotificationReceived', (notification) => {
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

    onForegroundMessage((payload) => {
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
