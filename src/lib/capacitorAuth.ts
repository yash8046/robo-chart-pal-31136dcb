import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { supabase } from '@/integrations/supabase/client';
import { appleAuthErrorMessage, ensureAuthenticatedAccount } from '@/lib/appleAuthFlow';
import { saveIosPreferences } from '@/lib/iosPrivacy';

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
 * iOS Google Sign-In.
 *
 * PRIMARY PATH (mirrors Android): fully native. `@capacitor-firebase/authentication`
 * drives the GoogleSignIn iOS SDK, so the account chooser is an in-app sheet
 * and the flow NEVER leaves the app. It returns Google's ID token, which is
 * exchanged with the backend exactly like the Android plugin's token —
 * identical `supabase.auth.signInWithIdToken({ provider: 'google' })` call.
 *
 * There is intentionally no browser OAuth fallback on iOS. Falling back mixes
 * the mobile OAuth client with the hosted web callback and can leave the user
 * signed in on the website instead of returning a session to the installed app.
 */
export async function iosGoogleSignIn(): Promise<{ error?: Error }> {
  // The native GoogleSignIn SDK throws an Objective-C exception (an instant,
  // UNCATCHABLE crash) when GoogleService-Info.plist or the reversed-client-id
  // URL scheme is missing. Ask the native side first and never touch that path
  // unless both are present — this is what was crashing the app.
  const nativeConfiguration = await getIOSNativeGoogleConfiguration();
  if (!nativeConfiguration.configured) {
    console.error('[CapacitorAuth] iOS native Google configuration invalid', nativeConfiguration);
    return {
      error: new Error(
        'Google Sign-In is not configured for this iOS build. Add the iOS GoogleService-Info.plist for com.algo.insight and sync the iOS project.',
      ),
    };
  }
  try {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    const result = await FirebaseAuthentication.signInWithGoogle({
      scopes: ['profile', 'email'],
    });
    const idToken = result?.credential?.idToken;
    if (!idToken) throw new Error('NO_ID_TOKEN');
    // The patched iOS handler generates one raw nonce, sends SHA-256(raw) to
    // GoogleSignIn, and returns that same original raw value here. Supabase
    // hashes it once and compares it with the Google ID-token nonce claim.
    const nonce = (result?.credential as { nonce?: string } | undefined)?.nonce;
    if (!nonce) throw new Error('Google Sign-In did not return the request nonce. Rebuild the iOS app after running the iOS sync.');
    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
      nonce,
    });
    if (error) throw error;

    console.log('[CapacitorAuth] iOS native Google sign-in complete');
    return {};
  } catch (e: any) {
    const msg = e?.message || String(e);
    if (/cancel/i.test(msg) || e?.code === '12501') return { error: new Error('Sign-in cancelled') };
    console.warn('[CapacitorAuth] iOS native Google sign-in failed:', msg);
    return { error: new Error(msg || 'Google Sign-In failed on iOS.') };
  }
}

interface IOSGoogleConfiguration {
  configured: boolean;
  hasPlist?: boolean;
  bundleIdMatches?: boolean;
  hasClientId?: boolean;
  hasMatchingUrlScheme?: boolean;
}

interface StartupTracePlugin {
  googleSignInConfigured(): Promise<IOSGoogleConfiguration>;
}
const StartupTrace = registerPlugin<StartupTracePlugin>('StartupTrace');

/** True only when the native Google SDK can safely be invoked on this build. */
async function getIOSNativeGoogleConfiguration(): Promise<IOSGoogleConfiguration> {
  try {
    return await StartupTrace.googleSignInConfigured();
  } catch {
    // Old binary without the probe must not launch an OAuth flow it cannot
    // prove belongs to this iOS app.
    return { configured: false };
  }
}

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
  // iOS has no GoogleAuth Java plugin — it uses the native GoogleSignIn iOS SDK
  // through @capacitor-firebase/authentication (same in-app UX as Android).
  if (Capacitor.getPlatform() === 'ios') return iosGoogleSignIn();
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
let deepLinkListenerStarted = false;

export function setupDeepLinkListener(onAuthenticated?: () => void) {
  if (!isNative() || deepLinkListenerStarted) return;
  deepLinkListenerStarted = true;

  const handledAuthUrls = new Set<string>();
  const handleUrl = async (url: string) => {
    // Never log callback URLs: they carry access/refresh tokens.
    console.log('[CapacitorAuth] appUrlOpen:', url.split('?')[0]);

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
    // Cold start delivers the same URL through getLaunchUrl() AND appUrlOpen;
    // process each callback exactly once.
    if (handledAuthUrls.has(url)) return;
    handledAuthUrls.add(url);

    const safeDispatch = (name: string, message?: string) => {
      window.dispatchEvent(new CustomEvent(name, { detail: message ? { message } : undefined }));
    };
    const callbackParams = new URLSearchParams((url.split('?')[1] || '').split('#')[0]);
    const callbackError = callbackParams.get('error_description') || callbackParams.get('error');
    if (callbackError) {
      safeDispatch('algo:auth-error', appleAuthErrorMessage(callbackError));
      try { const { Browser } = await import('@capacitor/browser'); await Browser.close(); } catch {}
      return;
    }

    let accessToken: string | null = null;
    let refreshToken: string | null = null;

    const hashPart = url.split('#')[1];
    if (hashPart) {
      const params = new URLSearchParams(hashPart);
      accessToken = params.get('access_token');
      refreshToken = params.get('refresh_token');
    }

    let code: string | null = null;
    if (!accessToken || !refreshToken) {
      const queryPart = url.split('?')[1]?.split('#')[0];
      if (queryPart) {
        const params = new URLSearchParams(queryPart);
        accessToken = accessToken || params.get('access_token');
        refreshToken = refreshToken || params.get('refresh_token');
        code = params.get('code');
      }
    }

    // PKCE flow (iOS Google browser sign-in) returns ?code=...
    if (!accessToken && code) {
      try {
        const { hasPendingAndroidApplePkce, completeAndroidApplePkce } = await import('@/lib/androidApplePkce');
        if (Capacitor.getPlatform() === 'android' && hasPendingAndroidApplePkce()) {
          await completeAndroidApplePkce(code);
        } else {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        }
        const { data } = await supabase.auth.getUser();
        if (!data.user) throw new Error('Apple authentication failed. Please try again.');
        await ensureAuthenticatedAccount(data.user);
        try {
          const { Browser } = await import('@capacitor/browser');
          await Browser.close();
        } catch {}
        onAuthenticated?.();
        safeDispatch('algo:auth-success');
      } catch (e) {
        console.error('[CapacitorAuth] Code exchange failed', e);
        safeDispatch('algo:auth-error', appleAuthErrorMessage(e));
      }
      return;
    }


    if (accessToken && refreshToken) {
      try {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error) throw error;
        const { data } = await supabase.auth.getUser();
        if (!data.user) throw new Error('Apple authentication failed. Please try again.');
        await ensureAuthenticatedAccount(data.user);
        console.log('[CapacitorAuth] Session set from deep link');
        try {
          const { Browser } = await import('@capacitor/browser');
          await Browser.close();
        } catch {}
        onAuthenticated?.();
        safeDispatch('algo:auth-success');
      } catch (e) {
        console.error('[CapacitorAuth] Failed to set session from deep link', e);
        safeDispatch('algo:auth-error', appleAuthErrorMessage(e));
      }
    }
  };

  App.addListener('appUrlOpen', ({ url }) => handleUrl(url));
  App.getLaunchUrl().then((result) => {
    if (result?.url) handleUrl(result.url);
  }).catch(() => {});

  App.addListener('resume', async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        onAuthenticated?.();
      }
    } catch {}
  });
}

// ── Sign in with Apple ──────────────────────────────────────────────────
/** True only inside the native iOS shell, where StoreKit/ASAuthorization exist. */
export const isIOSNative = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';

/**
 * Native Sign in with Apple (iOS). Uses ASAuthorization via the community
 * plugin and exchanges Apple's identity token with our backend.
 *
 * Apple only returns the user's name on the FIRST authorization, so we persist
 * it into user metadata right away — later sign-ins never see it again.
 */
export async function nativeAppleSignIn(): Promise<{ error?: Error }> {
  try {
    const { SignInWithApple } = await import('@capacitor-community/apple-sign-in');
    // Raw nonce is hashed by Apple into the identity token; the backend needs
    // the raw value to verify the binding.
    const rawNonce = crypto.randomUUID().replace(/-/g, '');
    const encoded = new TextEncoder().encode(rawNonce);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    const hashedNonce = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const res = await SignInWithApple.authorize({
      clientId: 'com.algo.insight',
      redirectURI: `${CUSTOM_SCHEME}://${CALLBACK_PATH}`,
      scopes: 'email name',
      // Opaque CSRF value only — never the nonce (that would leak the secret
      // that binds the identity token to this request).
      state: crypto.randomUUID(),
      // Apple embeds THIS hash in the identity token; the backend receives the
      // raw value below and re-hashes it to prove the binding.
      nonce: hashedNonce,
    });

    const idToken = res?.response?.identityToken;
    if (!idToken) return { error: new Error('Apple did not return an identity token.') };

    const { data: appleSession, error } = await supabase.auth.signInWithIdToken({
      provider: 'apple',
      token: idToken,
      nonce: rawNonce,
    });
    if (error) {
      if (/audience|unauthorized_client|client_id/i.test(error.message || '')) {
        throw new Error(
          'Apple sign-in is not fully configured yet: the app bundle id com.algo.insight must be listed as an authorized client id for Apple auth on the backend.',
        );
      }
      throw error;
    }

    const givenName = res.response.givenName?.trim() || '';
    const familyName = res.response.familyName?.trim() || '';
    const fullName = `${givenName} ${familyName}`.trim();
    // Apple supplies this once. Keep it on this device, never upload it or
    // request it again; later authorizations retain the local first response.
    if (fullName && appleSession.user) saveIosPreferences(appleSession.user.id, { appleName: fullName });
    return {};
  } catch (e: any) {
    const msg = e?.message || String(e);
    // ASAuthorizationError: 1000 unknown (sheet dismissed), 1001 canceled.
    const code = String(e?.code ?? '');
    if (/cancel/i.test(msg) || code === '1000' || code === '1001') {
      return { error: new Error('Sign-in cancelled') };
    }
    if (/not.?handled|1002|1003/i.test(msg + code)) {
      return { error: new Error('Apple could not complete sign-in. Please check you are signed into iCloud and try again.') };
    }
    console.warn('[CapacitorAuth] Apple sign-in error:', msg);
    return { error: new Error(msg || 'Apple Sign-In failed. Please try again.') };
  }
}
