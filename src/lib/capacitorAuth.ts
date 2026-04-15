import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

/** Whether the app is running inside a native Capacitor shell */
export const isNative = () => Capacitor.isNativePlatform();

/**
 * Initiate Google OAuth inside Capacitor by opening the system browser.
 * The redirect comes back via deep link: com.algo.insight://auth/callback#access_token=…
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${CUSTOM_SCHEME}://${CALLBACK_PATH}`,
        skipBrowserRedirect: true,
      },
    });

    if (error) return { error };
    if (!data.url) return { error: new Error('No auth URL returned') };

    // Open the OAuth URL in the system browser
    await Browser.open({ url: data.url, windowName: '_self' });

    return {};
  } catch (e) {
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/**
 * Start listening for deep link callbacks from the OAuth flow.
 * Call this once at app startup.
 */
export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative()) return;

  App.addListener('appUrlOpen', async ({ url }) => {
    // Only handle our auth callback scheme
    if (!url.startsWith(`${CUSTOM_SCHEME}://${CALLBACK_PATH}`)) return;

    // Close the system browser
    try {
      await Browser.close();
    } catch {
      // Browser may already be closed
    }

    // Extract tokens from the URL fragment
    const hashPart = url.split('#')[1];
    if (!hashPart) return;

    const params = new URLSearchParams(hashPart);
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');

    if (accessToken && refreshToken) {
      try {
        await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        onAuthenticated?.();
      } catch (e) {
        console.error('Failed to set session from deep link', e);
      }
    }
  });
}
