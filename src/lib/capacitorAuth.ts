import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

/** Whether the app is running inside a native Capacitor shell */
export const isNative = () => Capacitor.isNativePlatform();

/**
 * Initiate Google OAuth inside Capacitor using Firebase Authentication plugin.
 *
 * Flow:
 * 1. Opens native Google account selector on Android
 * 2. User picks account & consents
 * 3. Plugin returns idToken
 * 4. We call supabase.auth.signInWithIdToken() to create/login session
 * 5. AuthContext detects session → user is logged in
 *
 * No browser, no redirects, no relay page needed.
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    // Dynamic import so web builds don't pull in the native plugin
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');

    const result = await FirebaseAuthentication.signInWithGoogle();

    const idToken = result.credential?.idToken;
    if (!idToken) {
      throw new Error('No ID token returned from Google Sign-In');
    }

    // Exchange the Google ID token for a Supabase session
    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });

    if (error) throw error;

    console.log('[CapacitorAuth] Native Google sign-in successful');
    return {};
  } catch (e) {
    console.error('[CapacitorAuth] Native Google sign-in error:', e);
    const message = e instanceof Error ? e.message : String(e);
    if (/credential|no credentials|developer console|10:|12500/i.test(message)) {
      try {
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url: 'https://www.algoinsight.in/native-auth' });
        return {};
      } catch (browserError) {
        return { error: browserError instanceof Error ? browserError : new Error(String(browserError)) };
      }
    }
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/**
 * Initialize Firebase Authentication plugin.
 * Call once at app startup (only runs on native).
 */
export async function initNativeGoogleAuth() {
  if (!isNative()) return;

  try {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    // No explicit init needed — plugin auto-configures from google-services.json
    console.log('[CapacitorAuth] FirebaseAuthentication ready');
  } catch (e) {
    console.warn('[CapacitorAuth] FirebaseAuthentication init failed (expected on web):', e);
  }
}

/**
 * Set up listeners for deep link callbacks (legacy fallback).
 * Call this once at app startup.
 */
export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative()) return;

  // Listen for deep link callbacks (fallback for other auth flows)
  App.addListener('appUrlOpen', async ({ url }) => {
    console.log('[CapacitorAuth] appUrlOpen:', url);

    if (!url.startsWith(`${CUSTOM_SCHEME}://${CALLBACK_PATH}`)) return;

    // Extract tokens from fragment or query
    let accessToken: string | null = null;
    let refreshToken: string | null = null;

    const hashPart = url.split('#')[1];
    if (hashPart) {
      const params = new URLSearchParams(hashPart);
      accessToken = params.get('access_token');
      refreshToken = params.get('refresh_token');
    }

    if (!accessToken || !refreshToken) {
      const queryPart = url.split('?')[1]?.split('#')[0];
      if (queryPart) {
        const params = new URLSearchParams(queryPart);
        accessToken = accessToken || params.get('access_token');
        refreshToken = refreshToken || params.get('refresh_token');
      }
    }

    if (accessToken && refreshToken) {
      try {
        await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        console.log('[CapacitorAuth] Session set from deep link');
        onAuthenticated?.();
      } catch (e) {
        console.error('[CapacitorAuth] Failed to set session from deep link', e);
      }
    }
  });

  // Refresh session when app resumes
  App.addListener('resume', async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        onAuthenticated?.();
      }
    } catch {}
  });
}
