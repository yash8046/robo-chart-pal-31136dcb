import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  browserLocalPersistence,
} from 'firebase/auth';
import { getMessaging, getToken, onMessage, isSupported, deleteToken, type Messaging } from 'firebase/messaging';
import { supabase } from '@/integrations/supabase/client';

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

export function getFirebaseAuth() {
  return getAuth(getFirebaseApp());
}

async function exchangeCredentialToSession(googleIdToken: string) {
  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: googleIdToken,
  });
  if (error) throw error;
}

export async function signInWithGoogleWeb(): Promise<{ redirected?: boolean; error?: Error }> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    await setPersistence(auth, browserLocalPersistence);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const rawGoogleIdToken = credential?.idToken;
    if (!rawGoogleIdToken) throw new Error('No Google ID token returned');
    await exchangeCredentialToSession(rawGoogleIdToken);
    return {};
  } catch (error: any) {
    const code = error?.code || '';
    const shouldRedirect = [
      'auth/popup-blocked',
      'auth/popup-closed-by-user',
      'auth/cancelled-popup-request',
    ].includes(code);

    if (shouldRedirect) {
      await signInWithRedirect(auth, provider);
      return { redirected: true };
    }

    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
}

export async function completeGoogleWebRedirectSignIn(): Promise<{ completed: boolean; error?: Error }> {
  try {
    const auth = getFirebaseAuth();
    const result = await getRedirectResult(auth);
    if (!result?.user) {
      return { completed: false };
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const rawGoogleIdToken = credential?.idToken;
    if (!rawGoogleIdToken) throw new Error('No Google ID token from redirect');
    await exchangeCredentialToSession(rawGoogleIdToken);
    return { completed: true };
  } catch (error) {
    return { completed: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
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

export async function deleteWebPushToken(): Promise<boolean> {
  try {
    const m = await getFirebaseMessaging();
    if (!m) return false;
    return await deleteToken(m);
  } catch (err) {
    console.warn('[fcm] web token delete failed', err);
    return false;
  }
}

export async function onForegroundMessage(handler: (payload: any) => void) {
  const m = await getFirebaseMessaging();
  if (!m) return () => {};
  return onMessage(m, handler);
}
