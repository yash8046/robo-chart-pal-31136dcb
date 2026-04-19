import { initializeApp, getApps } from 'firebase/app';
import { getMessaging, getToken, onMessage, isSupported, type Messaging } from 'firebase/messaging';

// Public Firebase web config — safe to expose
export const firebaseConfig = {
  apiKey: 'AIzaSyB8kD5Ma3F3LCinei3dI6f4o1ZQig_96NY',
  authDomain: 'algo-insight-1049f.firebaseapp.com',
  projectId: 'algo-insight-1049f',
  storageBucket: 'algo-insight-1049f.firebasestorage.app',
  messagingSenderId: '824601819203',
  appId: '1:824601819203:web:74f4b854b328f2b413fcf6',
  measurementId: 'G-TZ97HFXSF6',
};

// Public VAPID key (safe to expose) — used for web push
export const VAPID_PUBLIC_KEY = 'BArYTBelObr45ItOAKlooVyOjmHRKoBiR0nDgWJHpMlsDNEbtU6Xy54zUjfOIX2iTTLx1BxCVF_zfKqb9CTTf9A';

let messaging: Messaging | null = null;

export function getFirebaseApp() {
  return getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
}

export async function getFirebaseMessaging(): Promise<Messaging | null> {
  if (messaging) return messaging;
  try {
    if (!(await isSupported())) return null;
    messaging = getMessaging(getFirebaseApp());
    return messaging;
  } catch {
    return null;
  }
}

export async function requestWebPushToken(): Promise<string | null> {
  try {
    const m = await getFirebaseMessaging();
    if (!m) return null;
    const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const token = await getToken(m, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: reg });
    return token || null;
  } catch (err) {
    console.warn('[fcm] web token failed', err);
    return null;
  }
}

export async function onForegroundMessage(handler: (payload: any) => void) {
  const m = await getFirebaseMessaging();
  if (!m) return () => {};
  return onMessage(m, handler);
}
