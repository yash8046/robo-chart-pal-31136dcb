import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { deleteWebPushToken, requestWebPushToken, onForegroundMessage } from './firebaseClient';
import { toast } from 'sonner';
import { isFeatureEnabled } from '@/lib/featureFlags';

type Platform = 'android' | 'ios' | 'web';

import { normalizeDeepLink } from './deepLink';
import { firstTime } from './notificationEcho';

function navigateToDeepLink(link: string) {
  if (!link) return;
  try {
    const path = normalizeDeepLink(link);
    window.location.hash = '#' + path;
  } catch (e) {
    console.warn('[fcm] deep link nav failed', e);
  }
}

/**
 * Android shows these four under App info > Notifications, so each kind can be silenced there.
 * The ids are the ones send-push uses (supabase/functions/_shared/notifications/policy.ts).
 */
const ANDROID_CHANNELS = [
  { id: 'orders', name: 'Orders and SIPs', description: 'Orders filled or ended, stop-loss, target and SIP', importance: 4 as const },
  { id: 'alerts', name: 'Price alerts', description: 'Prices you chose, and finished AI analyses', importance: 4 as const },
  { id: 'account', name: 'Plan and payments', description: 'Your plan, payments and credits', importance: 3 as const },
  { id: 'market', name: 'Market and news', description: 'Market times, big moves and tips. Arrives without a sound', importance: 2 as const },
];

/** Safe to call at every start: Android keeps what the user changed. */
export async function createNotificationChannels() {
  if (Capacitor.getPlatform() !== 'android') return;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    for (const channel of ANDROID_CHANNELS) await PushNotifications.createChannel(channel);
  } catch (e) {
    console.warn('[fcm] channels not created', e);
  }
}

const LAST_TOKEN_KEY = 'fcm_device_token';

function rememberToken(token: string) {
  try { localStorage.setItem(LAST_TOKEN_KEY, token); } catch { /* ignore */ }
}

function readRememberedToken(): string | null {
  try { return localStorage.getItem(LAST_TOKEN_KEY); } catch { return null; }
}

async function saveToken(userId: string, token: string, platform: Platform) {
  try {
    rememberToken(token);
    await (supabase as any).rpc('register_device_token', {
      _user_id: userId,
      _token: token,
      _platform: platform,
      _device_info: { app: 'algo-insight' },
    });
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
 * iOS ONLY — resolve the real FCM registration token.
 *
 * @capacitor/push-notifications hands back the raw APNs device token on iOS
 * (a 64-char hex string). The FCM HTTP v1 API cannot address that: it needs an
 * FCM registration token, so every iOS push was silently rejected. Firebase
 * Messaging exchanges the APNs token for the FCM one, so on iOS we register
 * with APNs (for permission + the APNs token) and then persist the FCM token.
 *
 * Requires GoogleService-Info.plist in the iOS target and an APNs auth key
 * uploaded to Firebase — without either, this resolves null and we skip
 * writing a token instead of storing an unusable one.
 */
async function getIosFcmToken(): Promise<string | null> {
  // Firebase can only mint the FCM token once the APNs token has been handed to
  // it, which happens a beat after `registration` fires — and it can hang
  // forever when GoogleService-Info.plist is missing. Bound every attempt and
  // retry a few times so a slow (but working) exchange still succeeds while a
  // broken configuration fails fast instead of stalling app start.
  const attempt = async (): Promise<string | null> => {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000));
    const result = await Promise.race([
      FirebaseMessaging.getToken().then((r) => r?.token || null).catch(() => null),
      timeout,
    ]);
    return result || null;
  };

  for (let i = 0; i < 3; i++) {
    try {
      const token = await attempt();
      if (token) return token;
    } catch (e) {
      console.warn('[fcm] iOS FCM token attempt failed', e);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.warn('[fcm] iOS FCM token unavailable — GoogleService-Info.plist missing, APNs key not uploaded to Firebase, or Push Notifications capability not enabled');
  return null;
}

/** Token that should be stored for this platform. */
async function resolveNativeToken(apnsOrFcmToken: string): Promise<string | null> {
  if (Capacitor.getPlatform() !== 'ios') return apnsOrFcmToken;
  return await getIosFcmToken();
}



/**
 * Initialize push notifications for the signed-in user.
 *
 * IMPORTANT: This NEVER prompts the user for permission. It only registers a
 * device token if the OS-level permission was already granted in a previous
 * session. Use {@link requestPushPermission} to explicitly trigger the OS
 * permission dialog — that flow is owned by the onboarding screen so users
 * see the value of notifications BEFORE the native popup appears.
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
    await _initPushNotifications(userId, /* requestIfMissing */ false);
    initializedForUser = userId;
  })().finally(() => { initInFlight = null; });

  return initInFlight;
}

/**
 * Explicitly trigger the native/web notification permission prompt for the
 * given user. Called from the onboarding flow's "Enable Notifications" CTA
 * (and any settings re-enable action). Returns true if permission ended up
 * granted.
 */
export async function requestPushPermission(userId: string): Promise<boolean> {
  if (!userId) return false;
  // Reset our memo so the registration runs again with the new permission.
  initializedForUser = null;
  initInFlight = null;
  await _initPushNotifications(userId, /* requestIfMissing */ true);
  initializedForUser = userId;
  const status = await getNotificationPermissionStatus();
  return status === 'granted';
}

/**
 * Force-refresh the FCM/APNs token for the current user WITHOUT prompting
 * for permission. Called on every SIGNED_IN so an app that was reinstalled,
 * had its token rotated by FCM, or was signed out on another device still
 * ends up with an up-to-date, persisted device_tokens row.
 */
export async function refreshPushTokenForUser(userId: string): Promise<void> {
  if (!userId) return;
  if (!isFeatureEnabled('push_notifications_enabled', true)) return;
  try {
    if (Capacitor.isNativePlatform()) {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const perm = await PushNotifications.checkPermissions();
      if (perm.receive !== 'granted') return; // silent — do NOT prompt
      // Re-register triggers a fresh 'registration' event; the listener
      // installed by initPushNotifications will upsert the new token.
      await PushNotifications.register();
      if (Capacitor.getPlatform() === 'ios') {
        // The 'registration' listener only yields an APNs token on iOS, so
        // fetch and persist the FCM token explicitly.
        const fcm = await getIosFcmToken();
        if (fcm) await saveToken(userId, fcm, 'ios');
      }
      return;
    }
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const token = await requestWebPushToken();
    if (token) await saveToken(userId, token, 'web');
  } catch (e) {
    console.warn('[fcm] token refresh failed', e);
  }
}

async function _initPushNotifications(userId: string, requestIfMissing: boolean) {
  if (!userId) return;

  if (Capacitor.isNativePlatform()) {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const platform: Platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
      await createNotificationChannels();

      await PushNotifications.removeAllListeners();

      const perm = await PushNotifications.checkPermissions();
      if (perm.receive !== 'granted') {
        if (!requestIfMissing) return; // silent skip — onboarding will prompt
        const req = await PushNotifications.requestPermissions();
        if (req.receive !== 'granted') return;
      }

      let registrationFired = false;
      PushNotifications.addListener('registration', async (t) => {
        registrationFired = true;
        const value = await resolveNativeToken(t.value);
        if (value) await saveToken(userId, value, platform);
      });

      PushNotifications.addListener('registrationError', (err) => {
        console.warn('[fcm] native registration error', err);
      });

      await PushNotifications.register();

      // Safety: on account-switch the OS may not refire the registration
      // callback if the FCM token is unchanged. After a short delay, query the
      // existing delivered notifications channel by re-registering once more;
      // if still nothing, attempt to read the cached token via the Firebase
      // plugin directly.
      setTimeout(async () => {
        if (registrationFired) return;
        try {
          await PushNotifications.register();
        } catch (e) {
          console.warn('[fcm] retry register failed', e);
        }
      }, 2500);

      const recentPushes = new Map<string, number>();
      const DEDUP_WINDOW_MS = 5000;

      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        const key =
          (notification as any).id ||
          `${notification.title || ''}|${notification.body || ''}`;
        const now = Date.now();
        const last = recentPushes.get(key);
        if (last && now - last < DEDUP_WINDOW_MS) return;
        recentPushes.set(key, now);
        for (const [k, t] of recentPushes) {
          if (now - t > DEDUP_WINDOW_MS) recentPushes.delete(k);
        }
        const data = (notification as any).data || {};
        if (!firstTime(data.dedupe_key)) return; // the screen has already said it
        const link = data.deep_link || data.deepLink || data.url;
        toast.message(notification.title || 'Notification', {
          description: notification.body,
          action: link ? { label: 'Open', onClick: () => navigateToDeepLink(link) } : undefined,
        });
      });

      PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = (action.notification as any)?.data || {};
        const link = data.url || data.deep_link || data.deepLink;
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
      if (!requestIfMissing) return;
      const p = await Notification.requestPermission();
      if (p !== 'granted') return;
    } else if (Notification.permission !== 'granted') {
      return;
    }

    const token = await requestWebPushToken();
    if (token) await saveToken(userId, token, 'web');

    foregroundUnsubscribe?.();
    foregroundUnsubscribe = await onForegroundMessage((payload) => {
      if (!firstTime(payload?.data?.dedupe_key)) return;
      const title = payload?.notification?.title || payload?.data?.title || 'Algo Insight';
      const body = payload?.notification?.body || payload?.data?.body || '';
      const link = payload?.data?.deep_link || payload?.data?.deepLink || payload?.data?.url;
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

/**
 * Idempotent "make sure this signed-in user has a live device token" call.
 *
 * MUST run on every app start / resume — not just on the SIGNED_IN event.
 * Sessions restored from storage never emit SIGNED_IN, so without this a token
 * that was rotated by FCM, evicted by the per-user token cap, or deleted as
 * stale by the server would never be re-created and the user would silently
 * stop receiving push while still seeing in-app notifications.
 */
export async function ensurePushRegistration(userId: string): Promise<void> {
  if (!userId) return;
  if (!isFeatureEnabled('push_notifications_enabled', true)) return;
  try {
    if ((await getNotificationPermissionStatus()) !== 'granted') return;
    await initPushNotifications(userId);
    await refreshPushTokenForUser(userId);
  } catch (e) {
    console.warn('[fcm] ensure registration failed', e);
  }
}

export async function detachPushNotifications(userId?: string | null) {
  initializedForUser = null;
  initInFlight = null;
  foregroundUnsubscribe?.();
  foregroundUnsubscribe = null;

  let deviceToken: string | null = readRememberedToken();

  try {
    if (Capacitor.isNativePlatform()) {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      await PushNotifications.removeAllListeners();
    } else {
      const token = await requestWebPushToken();
      if (token) deviceToken = token;
      if (token) await deleteWebPushToken();
    }
  } catch (e) {
    console.warn('[fcm] detach listener cleanup failed', e);
  }

  try {
    if (userId) {
      // Only unregister THIS device. Passing null would delete the user's
      // tokens on every other device they're signed into.
      await (supabase as any).rpc('detach_device_token', {
        _user_id: userId,
        _token: deviceToken,
      });
    }
  } catch (e) {
    console.warn('[fcm] detach token cleanup failed', e);
  }

  try { localStorage.removeItem(LAST_TOKEN_KEY); } catch { /* ignore */ }
}

