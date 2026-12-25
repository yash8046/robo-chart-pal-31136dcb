import type { Session, User } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';

const CALLBACK_TIMEOUT_MS = 12_000;
const RETRY_INTERVAL_MS = 250;

type OAuthParams = {
  accessToken: string | null;
  refreshToken: string | null;
  code: string | null;
  error: string | null;
  errorCode: string | null;
};

export type AppleAuthRuntime = 'ios-native' | 'android-native' | 'web';

/**
 * Selects native Apple Authentication only inside the installed iOS
 * Capacitor shell. Safari, iPadOS desktop mode, and every other browser always
 * use the normal hosted Apple OAuth flow.
 */
export function getAppleAuthRuntime(protocol = window.location.protocol): AppleAuthRuntime {
  if (!Capacitor.isNativePlatform()) return 'web';
  if (Capacitor.getPlatform() !== 'ios') return 'android-native';

  // Capacitor's generic iOS detection can be triggered by third-party
  // WKWebViews that expose a similarly named message handler. This app's real
  // iOS shell always uses the `capacitor:` scheme (see capacitor.config.ts),
  // while Safari and website in-app browsers use http(s). Never launch
  // AuthenticationServices from an http(s) website.
  return protocol === 'capacitor:' ? 'ios-native' : 'web';
}

export function getWebAppleCallbackUrl(origin = window.location.origin): string {
  return `${origin.replace(/\/$/, '')}/auth/callback`;
}

/** Published site the installed apps bounce their OAuth callback through. */
export const NATIVE_BRIDGE_ORIGIN = 'https://algoinsight.in';

/**
 * Callback used by the INSTALLED apps for hosted OAuth (Apple on Android).
 *
 * A custom-scheme `redirectTo` (com.algo.insight://…) is only honoured when the
 * scheme is present in the backend's redirect allow-list; otherwise the backend
 * falls back to the Site URL and the sign-in silently completes on the website
 * instead of returning to the app. Going through the https callback — which is
 * always allow-listed — and having that page forward the tokens to the app's
 * deep link is the same route Google sign-in already uses on Android, so the
 * session is established INSIDE the app, never on the website.
 */
export function getNativeBridgeCallbackUrl(origin = NATIVE_BRIDGE_ORIGIN): string {
  return `${getWebAppleCallbackUrl(origin)}?native=1`;
}

/**
 * Deep link the hosted callback page uses to hand an OAuth result back to the
 * installed app. Android Chrome / Custom Tabs only honour an `intent://` URL
 * bound to the app package after async work; iOS uses the custom scheme.
 */
export function buildNativeAppLink(
  result: { accessToken?: string; refreshToken?: string; code?: string; error?: string },
  isAndroid: boolean,
): string {
  const q = new URLSearchParams()
  if (result.error) q.set('error', result.error.slice(0, 200))
  else if (result.code) q.set('code', result.code)
  else {
    q.set('access_token', result.accessToken ?? '')
    q.set('refresh_token', result.refreshToken ?? '')
  }
  const query = q.toString()
  return isAndroid
    ? `intent://auth/callback?${query}#Intent;scheme=com.algo.insight;package=com.algo.insight;end`
    : `com.algo.insight://auth/callback?${query}`
}

/**
 * Removes the browser's local copy of a session that was just handed to the
 * app. Deliberately does NOT call signOut: that would revoke the very session
 * the app is about to adopt.
 */
export function clearBrowserBridgeSession(): void {
  try { void supabase.auth.stopAutoRefresh() } catch { /* ignore */ }
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (/^sb-.*-auth-token/.test(key)) window.localStorage.removeItem(key)
    }
  } catch { /* storage unavailable */ }
}

const debugAppleAuth = (milestone: string, details?: Record<string, unknown>) => {
  if (!import.meta.env.DEV) return;
  console.info(`[AppleAuth] ${milestone}`, details ?? {});
};

export function readOAuthParams(url = window.location.href): OAuthParams {
  const parsed = new URL(url);
  const query = parsed.searchParams;
  const hash = new URLSearchParams(parsed.hash.replace(/^#\/?/, ''));
  const get = (key: string) => query.get(key) ?? hash.get(key);

  return {
    accessToken: get('access_token'),
    refreshToken: get('refresh_token'),
    code: get('code'),
    error: get('error_description') ?? get('error'),
    errorCode: get('error_code') ?? get('error'),
  };
}

export const APPLE_NOT_AVAILABLE = "Apple sign-in isn't available right now. Please use Google or email.";

/**
 * Asks the backend before the user leaves for Apple. With the provider half set up it
 * answers with an error as raw JSON, which would be the page the user lands on; a working
 * one answers with a redirect. If it cannot be asked, the sign-in just goes on.
 */
export async function assertAppleReachable(authorizeUrl: string): Promise<void> {
  let refused = false;
  try {
    const response = await fetch(authorizeUrl, { redirect: 'manual', cache: 'no-store' });
    refused = response.type !== 'opaqueredirect' && response.status >= 400 && response.status < 500;
  } catch { /* cannot tell */ }
  if (refused) throw new Error(APPLE_NOT_AVAILABLE);
}

export function appleAuthErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/cancel|access_denied|user_cancel/i.test(message)) {
    return 'Apple authentication was cancelled.';
  }
  if (/account.*exists|already.*registered|identity.*linked/i.test(message)) {
    return 'You already have an account. Signing you in…';
  }
  if (/profile|setting up your account/i.test(message)) {
    return "Authentication succeeded, but we couldn't finish setting up your account.";
  }
  return message || 'Apple authentication failed. Please try again.';
}

export async function waitForSession(timeoutMs = CALLBACK_TIMEOUT_MS): Promise<Session> {
  const immediate = await supabase.auth.getSession();
  if (immediate.error) throw immediate.error;
  if (immediate.data.session) return immediate.data.session;

  return new Promise<Session>((resolve, reject) => {
    const startedAt = Date.now();
    let settled = false;
    let timer = 0;
    const finish = (session?: Session, error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      subscription.unsubscribe();
      if (session) resolve(session);
      else reject(error ?? new Error('Apple authentication failed. Please try again.'));
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) finish(session);
    });
    const poll = async () => {
      if (settled) return;
      try {
        const result = await supabase.auth.getSession();
        if (result.error) return finish(undefined, result.error);
        if (result.data.session) return finish(result.data.session);
      } catch (error) {
        return finish(undefined, error instanceof Error ? error : new Error(String(error)));
      }
      if (Date.now() - startedAt >= timeoutMs) {
        return finish(undefined, new Error('Apple authentication failed. Please try again.'));
      }
      timer = window.setTimeout(poll, RETRY_INTERVAL_MS);
    };
    timer = window.setTimeout(poll, RETRY_INTERVAL_MS);
  });
}

/**
 * Best-effort account provisioning. A failure here must never block a user who
 * already has a valid session — the app repairs the account on next load.
 */
export async function ensureAuthenticatedAccount(user: User): Promise<void> {
  debugAppleAuth('profile lookup', { userId: user.id });
  const { error } = await (supabase as any).rpc('ensure_my_account');
  if (error) {
    debugAppleAuth('profile creation/update failed', { userId: user.id, message: error.message });
    return;
  }
  debugAppleAuth('profile creation/update complete', { userId: user.id });
}

export async function completeOAuthCallback(url = window.location.href): Promise<Session> {
  debugAppleAuth('redirect received');
  const params = readOAuthParams(url);

  // A session that already exists (detectSessionInUrl may have consumed the
  // code already) wins over any parameter-level error reported in the URL.
  const existing = await supabase.auth.getSession();
  let session = existing.data.session ?? null;

  if (!session) {
    if (params.error) throw new Error(params.error);

    if (params.accessToken && params.refreshToken) {
      const { error } = await supabase.auth.setSession({
        access_token: params.accessToken,
        refresh_token: params.refreshToken,
      });
      if (error) throw error;
    } else if (params.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
      if (error) {
        // The code may already have been exchanged by the client itself.
        const retry = await supabase.auth.getSession();
        if (!retry.data.session) throw error;
        session = retry.data.session;
      } else {
        session = data?.session ?? null;
      }
    }
  }

  const activeSession = session ?? (await waitForSession());
  debugAppleAuth('session detected');
  const verified = await supabase.auth.getUser();
  if (verified.error || !verified.data.user) {
    if (activeSession.user) {
      await ensureAuthenticatedAccount(activeSession.user);
      return activeSession;
    }
    throw verified.error ?? new Error('Apple authentication failed. Please try again.');
  }
  debugAppleAuth('authenticated user detected', { userId: verified.data.user.id });
  await ensureAuthenticatedAccount(verified.data.user);
  return { ...activeSession, user: verified.data.user };
}

export { debugAppleAuth };