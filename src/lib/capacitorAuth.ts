import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';

const CUSTOM_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

/**
 * The published web URL where Lovable Cloud OAuth proxy is active.
 * The native flow opens this URL in the system browser so the managed
 * OAuth redirect (/~oauth) is intercepted by the proxy correctly.
 */
const PUBLISHED_ORIGIN = 'https://robo-chart-pal.lovable.app';

/** Whether the app is running inside a native Capacitor shell */
export const isNative = () => Capacitor.isNativePlatform();

/**
 * Initiate Google OAuth inside Capacitor by opening the PUBLISHED web app
 * in the system browser. The Lovable Cloud proxy handles the OAuth flow,
 * and then the published app redirects back to the native app via deep link.
 *
 * Flow:
 * 1. Open published URL with ?nativeCallback=com.algo.insight://auth/callback
 * 2. Published app triggers lovable.auth.signInWithOAuth (proxy handles it)
 * 3. After success, published app redirects to com.algo.insight://auth/callback#tokens
 * 4. Deep link listener captures tokens and sets session
 *
 * Simplified approach: we directly open the published app's Google OAuth
 * initiation endpoint in the system browser. After auth completes on the
 * published domain, we intercept the session on the native side.
 */
export async function nativeGoogleSignIn(): Promise<{ error?: Error }> {
  try {
    // Open the published app in the system browser — user will see the
    // Google sign-in button and tap it there. The Lovable Cloud proxy
    // handles the full OAuth flow on the published domain.
    // After login, the published app sets the session; we detect it
    // when the user returns to the native app.
    
    // Build the OAuth initiation URL through the Lovable proxy
    const nativeRedirectUrl = `${CUSTOM_SCHEME}://${CALLBACK_PATH}`;
    const oauthUrl = `${PUBLISHED_ORIGIN}/~oauth/initiate?provider=google&redirect_uri=${encodeURIComponent(PUBLISHED_ORIGIN)}&native_callback=${encodeURIComponent(nativeRedirectUrl)}`;
    
    await Browser.open({ url: oauthUrl, windowName: '_self' });

    return {};
  } catch (e) {
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/**
 * Simpler native Google sign-in: opens the published web app in
 * system browser where user authenticates via the managed OAuth.
 * After auth, the published app stores the session. When user
 * returns to the native app, we refresh the session.
 */
export async function nativeGoogleSignInSimple(): Promise<{ error?: Error }> {
  try {
    // Open published app — user signs in there via Google
    await Browser.open({ 
      url: `${PUBLISHED_ORIGIN}/#/?triggerGoogleAuth=true`,
      windowName: '_self',
    });
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/**
 * Start listening for deep link callbacks from the OAuth flow.
 * Also refreshes session when app resumes (covers the case where
 * user authenticated in the system browser on the published domain).
 */
export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative()) return;

  // Listen for deep link callbacks (com.algo.insight://auth/callback#tokens)
  App.addListener('appUrlOpen', async ({ url }) => {
    if (!url.startsWith(`${CUSTOM_SCHEME}://${CALLBACK_PATH}`)) return;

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

  // Also try to refresh session when app resumes from background
  // (covers case where user authenticated on published domain)
  App.addListener('resume', async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        onAuthenticated?.();
      }
    } catch {
      // Session not available, user needs to authenticate
    }
  });
}
