import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

/**
 * The published web URL where Lovable Cloud OAuth proxy is active.
 * The native flow opens the /native-auth relay page on this domain.
 */
const PUBLISHED_ORIGIN = 'https://robo-chart-pal.lovable.app';

/** Whether the app is running inside a native Capacitor shell */
export const isNative = () => Capacitor.isNativePlatform();

const buildPublishedUrl = (path: string) => `${PUBLISHED_ORIGIN}${path}`;

/**
 * Initiate Google OAuth inside Capacitor.
 * 
 * Complete flow:
 * 1. Opens published web app's /native-auth relay page in system browser
 * 2. Relay page triggers Lovable Cloud managed Google OAuth
 * 3. OAuth returns to https://.../auth/callback?native=1
 * 4. Callback page extracts tokens and redirects to com.algo.insight://auth/callback#access_token=...&refresh_token=...
 * 5. Android intercepts deep link → opens native app
 * 6. Deep link listener below captures tokens → sets Supabase session
 * 7. AuthContext detects session → user is logged in
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    await Browser.open({ 
      url: buildPublishedUrl('/native-auth'),
      windowName: '_self',
    });
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/**
 * Set up listeners for:
 * 1. Deep link callbacks (com.algo.insight://auth/callback#tokens)
 * 2. App resume events (fallback session check)
 * 
 * Call this once at app startup.
 */
export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative()) return;

  // PRIMARY: Listen for deep link callbacks with tokens
  App.addListener('appUrlOpen', async ({ url }) => {
    console.log('[CapacitorAuth] appUrlOpen:', url);
    
    if (!url.startsWith(`${CUSTOM_SCHEME}://${CALLBACK_PATH}`)) return;

    // Close the system browser
    try {
      await Browser.close();
    } catch {
      // Browser may already be closed
    }

    // Extract tokens — they could be in fragment (#) or query (?)
    let accessToken: string | null = null;
    let refreshToken: string | null = null;

    // Try URL fragment first (#access_token=...&refresh_token=...)
    const hashPart = url.split('#')[1];
    if (hashPart) {
      const params = new URLSearchParams(hashPart);
      accessToken = params.get('access_token');
      refreshToken = params.get('refresh_token');
    }

    // Fallback: try query params (?access_token=...&refresh_token=...)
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
        console.log('[CapacitorAuth] Setting session from deep link tokens');
        await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        console.log('[CapacitorAuth] Session set successfully');
        onAuthenticated?.();
      } catch (e) {
        console.error('[CapacitorAuth] Failed to set session from deep link', e);
      }
    } else {
      console.warn('[CapacitorAuth] Deep link received but no tokens found in URL');
    }
  });

  // FALLBACK: Refresh session when app resumes from background
  App.addListener('resume', async () => {
    console.log('[CapacitorAuth] App resumed, checking session...');
    try {
      // Try refreshing the session in case it was set via shared cookies
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        console.log('[CapacitorAuth] Session found on resume');
        onAuthenticated?.();
      }
    } catch {
      // No session available
    }
  });
}
