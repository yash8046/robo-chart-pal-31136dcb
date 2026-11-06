// Unified Firebase Analytics — works on web (Firebase JS SDK) and native Android (Capacitor plugin)
import { Capacitor } from '@capacitor/core';
import { getFirebaseApp } from './firebaseClient';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

let webAnalytics: any = null;
let initialized = false;

async function initWebAnalytics() {
  if (webAnalytics) return webAnalytics;
  try {
    const { getAnalytics, isSupported } = await import('firebase/analytics');
    if (!(await isSupported())) return null;
    webAnalytics = getAnalytics(getFirebaseApp());
    return webAnalytics;
  } catch (err) {
    console.warn('[analytics] web init failed', err);
    return null;
  }
}

/** Initialize analytics on app start. Safe to call multiple times. */
export async function initAnalytics() {
  if (initialized) return;
  initialized = true;
  if (usesLocalIosPreferences()) {
    try {
      const { FirebaseAnalytics } = await import('@capacitor-firebase/analytics');
      await FirebaseAnalytics.setEnabled({ enabled: false });
    } catch { /* disabled by native defaults too */ }
    return;
  }
  try {
    if (Capacitor.isNativePlatform()) {
      const { FirebaseAnalytics } = await import('@capacitor-firebase/analytics');
      await FirebaseAnalytics.setEnabled({ enabled: true });
    } else {
      await initWebAnalytics();
    }
  } catch (err) {
    console.warn('[analytics] init failed (ignored):', err);
  }
}

/** Log a custom event with optional params. */
export async function logEvent(name: string, params: Record<string, any> = {}) {
  if (usesLocalIosPreferences()) return;
  try {
    if (Capacitor.isNativePlatform()) {
      const { FirebaseAnalytics } = await import('@capacitor-firebase/analytics');
      await FirebaseAnalytics.logEvent({ name, params });
    } else {
      const a = await initWebAnalytics();
      if (!a) return;
      const { logEvent: webLog } = await import('firebase/analytics');
      webLog(a, name, params);
    }
  } catch (err) {
    // Never crash on analytics failure
  }
}

/** Track a screen / route view. */
export async function logScreenView(screenName: string, screenClass?: string) {
  if (usesLocalIosPreferences()) return;
  try {
    if (Capacitor.isNativePlatform()) {
      const { FirebaseAnalytics } = await import('@capacitor-firebase/analytics');
      await FirebaseAnalytics.setCurrentScreen({
        screenName,
        screenClassOverride: screenClass || screenName,
      });
    } else {
      const a = await initWebAnalytics();
      if (!a) return;
      const { logEvent: webLog } = await import('firebase/analytics');
      (webLog as any)(a, 'screen_view', { screen_name: screenName, screen_class: screenClass || screenName });
    }
  } catch {}
}

/** Associate analytics events with the current user (or pass null to clear). */
export async function setAnalyticsUserId(userId: string | null) {
  if (usesLocalIosPreferences()) return;
  try {
    if (Capacitor.isNativePlatform()) {
      const { FirebaseAnalytics } = await import('@capacitor-firebase/analytics');
      await FirebaseAnalytics.setUserId({ userId });
    } else {
      const a = await initWebAnalytics();
      if (!a) return;
      const { setUserId } = await import('firebase/analytics');
      setUserId(a, userId as any);
    }
  } catch {}
}

/** Set a user property for segmentation. */
export async function setAnalyticsUserProperty(key: string, value: string) {
  if (usesLocalIosPreferences()) return;
  try {
    if (Capacitor.isNativePlatform()) {
      const { FirebaseAnalytics } = await import('@capacitor-firebase/analytics');
      await FirebaseAnalytics.setUserProperty({ key, value });
    } else {
      const a = await initWebAnalytics();
      if (!a) return;
      const { setUserProperties } = await import('firebase/analytics');
      setUserProperties(a, { [key]: value });
    }
  } catch {}
}
