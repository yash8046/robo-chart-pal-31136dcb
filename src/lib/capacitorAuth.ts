import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

/** Whether the app is running inside a native Capacitor shell */
export const isNative = () => Capacitor.isNativePlatform();

// ── Custom native plugin interface ──────────────────────────────────────
interface GoogleAuthPlugin {
  signIn(): Promise<{ idToken: string; method: string }>;
}

const GoogleAuth = registerPlugin<GoogleAuthPlugin>('GoogleAuth');

/**
 * Initiate Google Sign-In on native Android.
 *
 * The native plugin handles the full cascade internally:
 *   Credential Manager → (cancel/no-cred) → Legacy GoogleSignInClient
 *
 * If the native plugin isn't available at all (e.g. iOS, missing plugin),
 * we fall back to Firebase Authentication plugin as a safety net.
 *
 * NO web OAuth redirect ever happens on native — everything stays native.
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  // ── Attempt 1: Custom native plugin (CM → Legacy cascade handled in Java) ──
  try {
    console.log('[CapacitorAuth] Trying GoogleAuth native plugin...');
    const result = await GoogleAuth.signIn();
    const idToken = result?.idToken;

    if (idToken) {
      console.log('[CapacitorAuth] Native plugin success via:', result.method);
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: idToken,
      });
      if (error) throw error;
      console.log('[CapacitorAuth] Supabase session created (' + result.method + ')');
      return {};
    }
  } catch (e: any) {
    const msg = e?.message || String(e);
    const code = e?.code || '';

    // User cancelled both pickers — genuine cancellation
    if (/CANCELLED|cancelled/i.test(msg) || code === 'CANCELLED') {
      console.log('[CapacitorAuth] User cancelled sign-in');
      return { error: new Error('Sign-in cancelled') };
    }

    // Network error — tell the user
    if (/NETWORK_ERROR/i.test(code) || /network/i.test(msg)) {
      console.warn('[CapacitorAuth] Network error during sign-in');
      return { error: new Error('Network error. Please check your connection and try again.') };
    }

    // No Google accounts on device
    if (/NO_ACCOUNTS/i.test(code)) {
      console.warn('[CapacitorAuth] No Google accounts on device');
      return { error: new Error('No Google account found. Please add one in Settings.') };
    }

    // Play Services unavailable
    if (/PLAY_SERVICES/i.test(code) || /play.?services/i.test(msg)) {
      console.warn('[CapacitorAuth] Play Services unavailable');
      return { error: new Error('Google Play Services is unavailable. Please update it and try again.') };
    }

    // Plugin not available (e.g. iOS) — cascade to Firebase plugin
    if (/not.?implemented|not.?available|plugin/i.test(msg)) {
      console.log('[CapacitorAuth] Native plugin not available, cascading to Firebase plugin...');
    } else {
      console.warn('[CapacitorAuth] Native plugin error, cascading to Firebase:', msg);
    }
  }

  // ── Attempt 2: Firebase Authentication plugin (safety net) ──
  try {
    console.log('[CapacitorAuth] Trying Firebase Authentication plugin...');
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;

    if (!idToken) {
      throw new Error('No ID token from Firebase plugin');
    }

    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });
    if (error) throw error;
    console.log('[CapacitorAuth] Supabase session created via Firebase plugin');
    return {};
  } catch (e: any) {
    const msg = e?.message || String(e);
    if (/cancelled|CANCELLED/i.test(msg)) {
      console.log('[CapacitorAuth] User cancelled Firebase sign-in');
      return { error: new Error('Sign-in cancelled') };
    }
    console.warn('[CapacitorAuth] Firebase plugin also failed:', msg);
  }

  // ── All native methods exhausted — no web redirect, show clear error ──
  console.error('[CapacitorAuth] All native sign-in methods failed');
  return { error: new Error('Google Sign-In is not available on this device. Please use email/password instead.') };
}

/**
 * Initialize Firebase Authentication plugin.
 * Call once at app startup (only runs on native).
 */
export async function initNativeGoogleAuth() {
  if (!isNative()) return;

  try {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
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

  App.addListener('appUrlOpen', async ({ url }) => {
    console.log('[CapacitorAuth] appUrlOpen:', url);

    if (!url.startsWith(`${CUSTOM_SCHEME}://${CALLBACK_PATH}`)) return;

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

  App.addListener('resume', async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        onAuthenticated?.();
      }
    } catch {}
  });
}
