import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

export const isNative = () => Capacitor.isNativePlatform();

export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    const result = await FirebaseAuthentication.signInWithGoogle();

    const idToken = result.credential?.idToken;
    if (!idToken) {
      const refreshed = await FirebaseAuthentication.getIdToken();
      if (!refreshed?.token) {
        throw new Error('No ID token returned from native Google Sign-In');
      }

      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: refreshed.token,
      });

      if (error) throw error;
      return {};
    }

    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });

    if (error) throw error;

    return {};
  } catch (e) {
    console.error('[CapacitorAuth] Native Google sign-in error:', e);
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

export async function initNativeGoogleAuth() {
  if (!isNative()) return;

  try {
    await FirebaseAuthentication.getCurrentUser();
    console.log('[CapacitorAuth] FirebaseAuthentication ready');
  } catch (e) {
    console.warn('[CapacitorAuth] FirebaseAuthentication init check failed:', e);
  }
}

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
