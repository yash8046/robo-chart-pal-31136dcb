import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';
const PUBLISHED_AUTH_ORIGIN = 'https://robo-chart-pal.lovable.app';

export const isNative = () => Capacitor.isNativePlatform();

function getPublicAuthOrigin() {
  if (typeof window === 'undefined') return PUBLISHED_AUTH_ORIGIN;

  const { origin } = window.location;
  const isLocalOrigin =
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin.startsWith('capacitor://');

  return isLocalOrigin ? PUBLISHED_AUTH_ORIGIN : origin;
}

export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    const relayUrl = `${getPublicAuthOrigin()}/native-auth`;
    await Browser.open({
      url: relayUrl,
      windowName: '_self',
    });
    return {};
  } catch (e) {
    console.error('[CapacitorAuth] Native Google sign-in error:', e);
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

export async function initNativeGoogleAuth() {
  if (!isNative()) return;
}

export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative()) return;

  App.addListener('appUrlOpen', async ({ url }) => {
    console.log('[CapacitorAuth] appUrlOpen:', url);

    if (!url.startsWith(`${CUSTOM_SCHEME}://${CALLBACK_PATH}`)) return;

    void Browser.close().catch(() => {});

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
