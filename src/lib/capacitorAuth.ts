import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

/** Whether the app is running inside a native Capacitor shell */
export const isNative = () => Capacitor.isNativePlatform();

// ── Custom native plugin interface ──────────────────────────────────────
interface GoogleAuthPlugin {
  signIn(options?: { debug?: boolean }): Promise<{
    idToken: string;
    method: string;
    email?: string;
    tokenLength?: number;
    credentialManagerFailure?: string;
    rawNonce?: string;
  }>;
}

const GoogleAuth = registerPlugin<GoogleAuthPlugin>('GoogleAuth');

declare global {
  interface Window {
    __GOOGLE_AUTH_DEBUG__?: boolean;
  }
}

const isGoogleAuthDebug = () => typeof window !== 'undefined' && window.__GOOGLE_AUTH_DEBUG__ === true;

const logGoogleAuthDebug = (label: string, payload: unknown) => {
  if (!isGoogleAuthDebug()) return;
  console.log(`[GoogleAuthDebug] ${label}`, payload);
};

/**
 * Initiate Google Sign-In on native Android.
 *
 * The native plugin handles the full cascade internally:
 *   Credential Manager → (cancel/no-cred) → Legacy GoogleSignInClient
 *
 * If the native plugin fails, we fall back to Firebase Authentication plugin
 * as the older/backup SDK before asking the user to use email/password.
 *
 * NO web OAuth redirect ever happens on native — everything stays native.
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    console.log('[CapacitorAuth] Trying GoogleAuth native plugin...');
    logGoogleAuthDebug('start', { native: true, method: 'credential_manager_first' });
    const result = await GoogleAuth.signIn({ debug: isGoogleAuthDebug() });
    const idToken = result?.idToken;

    logGoogleAuthDebug('native-response', {
      method: result?.method,
      email: result?.email,
      idToken,
      tokenLength: result?.tokenLength ?? idToken?.length ?? 0,
      credentialManagerFailure: result?.credentialManagerFailure,
    });

    if (idToken) {
      console.log('[CapacitorAuth] Native plugin success via:', result.method);
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: idToken,
        // Credential Manager hashes the nonce we provide and embeds the hash in the
        // ID token; Supabase requires the raw nonce here to verify the match.
        // Legacy GoogleSignInClient does not use a nonce, so this is undefined.
        nonce: result?.rawNonce,
      });
      if (error) throw error;
      return {};
    }
    return { error: new Error('Google token missing. Check Web OAuth client ID, package name, and SHA fingerprints.') };
  } catch (e: any) {
    const msg = e?.message || String(e);
    const code = e?.code || '';
    const details = e?.data || e;
    console.warn('[CapacitorAuth] Native plugin error:', code, msg, details);
    logGoogleAuthDebug('native-error', {
      code,
      message: msg,
      details,
      stack: e?.stack,
    });

    if (/CANCELLED|cancelled/i.test(msg) || code === 'CANCELLED') {
      return { error: new Error('Sign-in cancelled') };
    }
    if (/NETWORK_ERROR/i.test(code) || /network/i.test(msg)) {
      return { error: new Error('Network error. Please check your connection and try again.') };
    }
    if (/NO_ACCOUNTS/i.test(code)) {
      return { error: new Error('No Google account found. Please add one in Settings.') };
    }
    if (/PLAY_SERVICES/i.test(code) || /play.?services/i.test(msg)) {
      return { error: new Error('Google Play Services is unavailable. Please update it and try again.') };
    }
    return { error: new Error(msg || 'Google Sign-In failed. Please use email/password or try again after updating Google Play Services.') };
  }
}

/**
 * Initialize Firebase Authentication plugin.
 * Call once at app startup (only runs on native).
 */
export async function initNativeGoogleAuth() {
  if (!isNative()) return;
  console.log('[CapacitorAuth] Native GoogleAuth plugin ready');
}

/**
 * Set up listeners for deep link callbacks (legacy fallback).
 * Call this once at app startup.
 */
export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative()) return;

  App.addListener('appUrlOpen', async ({ url }) => {
    console.log('[CapacitorAuth] appUrlOpen:', url);

    // ── Asset deep links: com.algo.insight://stock/SYMBOL or crypto/PAIR ──
    const assetMatch = url.match(
      new RegExp(`^${CUSTOM_SCHEME}://(stock|crypto)/([^?#]+)`, 'i'),
    );
    if (assetMatch) {
      const [, kind, rawId] = assetMatch;
      const id = decodeURIComponent(rawId);
      const path = kind.toLowerCase() === 'crypto' ? `/crypto/${id}` : `/stock/${id}`;
      try {
        // HashRouter — navigation is via the URL hash.
        window.location.hash = `#${path}`;
      } catch (e) {
        console.warn('[CapacitorAuth] asset deep link nav failed', e);
      }
      return;
    }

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
