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
 * Cascade:
 *  1. Custom GoogleAuth plugin (Credential Manager → legacy GoogleSignInClient)
 *  2. Firebase Authentication plugin (fallback)
 *  3. Web OAuth redirect (last resort)
 *
 * The user should never see a raw error — every failure silently cascades.
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  // ── Attempt 1: Custom native plugin (strict CM vs legacy — decided in Java) ──
  try {
    console.log('[CapacitorAuth] Trying custom GoogleAuth plugin (auto-selects CM or legacy)...');
    const result = await GoogleAuth.signIn();
    const idToken = result?.idToken;

    if (idToken) {
      console.log('[CapacitorAuth] GoogleAuth plugin success via:', result.method);
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: idToken,
      });
      if (error) throw error;
      console.log('[CapacitorAuth] Supabase session created via native plugin (' + result.method + ')');
      return {};
    }
  } catch (e: any) {
    const msg = e?.message || String(e);
    if (/CANCELLED|cancelled/i.test(msg)) {
      console.log('[CapacitorAuth] User cancelled sign-in');
      return { error: new Error('Sign-in cancelled') };
    }
    if (/credential|not.?supported|PLAY_SERVICES/i.test(msg)) {
      console.log('[CapacitorAuth] Native plugin unavailable, cascading to web OAuth');
    } else {
      console.warn('[CapacitorAuth] Native plugin error, cascading:', msg);
    }
  }

  // ── Attempt 2: Firebase Authentication plugin ──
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
    if (msg.includes('cancelled') || msg.includes('CANCELLED')) {
      return { error: new Error('Sign-in cancelled') };
    }
    console.warn('[CapacitorAuth] Firebase plugin failed, trying web OAuth:', msg);
  }

  // ── Attempt 3: Web OAuth redirect (last resort) ──
  try {
    console.log('[CapacitorAuth] Falling back to web OAuth...');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?native=1`,
      },
    });
    if (error) throw error;
    // Browser will redirect — return empty (session will be picked up on return)
    return {};
  } catch (e) {
    console.error('[CapacitorAuth] All sign-in methods failed:', e);
    return { error: new Error('Google Sign-In is not available on this device. Please use email/password instead.') };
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
