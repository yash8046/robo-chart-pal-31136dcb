import { createClient, type Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { assertAppleReachable, getNativeBridgeCallbackUrl } from '@/lib/appleAuthFlow';

/**
 * Android Apple sign-in uses a PKCE authorization-code handoff:
 *  - The installed app starts OAuth with a PKCE client, so the code verifier
 *    stays in the app's own WebView storage and never leaves the device.
 *  - The https bridge page only forwards the one-time `code` (useless without
 *    the verifier) back to the app; it never exchanges it or sees tokens.
 *  - The app exchanges code + verifier, then adopts the session in the main
 *    client. No access/refresh tokens ever travel in a deep-link URL.
 */
const STORAGE_KEY = 'algo-android-apple-pkce';
const PENDING_KEY = 'algo-android-apple-pending-at';
const PENDING_TTL_MS = 10 * 60_000;

let pkceClient: ReturnType<typeof createClient> | null = null;
function getPkceClient() {
  if (!pkceClient) {
    pkceClient = createClient(
      import.meta.env.VITE_SUPABASE_URL,
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      {
        auth: {
          flowType: 'pkce',
          storageKey: STORAGE_KEY,
          storage: window.localStorage,
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
  }
  return pkceClient;
}

function clearPkceStorage() {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(STORAGE_KEY)) window.localStorage.removeItem(key);
    }
    window.localStorage.removeItem(PENDING_KEY);
  } catch { /* ignore */ }
}

/** Returns the Apple authorize URL; the verifier is stored on-device. */
export async function startAndroidApplePkce(): Promise<string> {
  clearPkceStorage();
  const { data, error } = await getPkceClient().auth.signInWithOAuth({
    provider: 'apple',
    options: { redirectTo: getNativeBridgeCallbackUrl(), skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (!data.url) throw new Error('Apple sign-in could not be started.');
  await assertAppleReachable(data.url);
  try { window.localStorage.setItem(PENDING_KEY, String(Date.now())); } catch { /* ignore */ }
  return data.url;
}

export function hasPendingAndroidApplePkce(): boolean {
  try {
    const at = Number(window.localStorage.getItem(PENDING_KEY) || 0);
    return at > 0 && Date.now() - at < PENDING_TTL_MS;
  } catch { return false; }
}

/** Exchanges the forwarded code with the on-device verifier and adopts the session. */
export async function completeAndroidApplePkce(code: string): Promise<Session> {
  if (!hasPendingAndroidApplePkce()) {
    clearPkceStorage();
    throw new Error('This sign-in link has expired. Please try again.');
  }
  try {
    const { data, error } = await getPkceClient().auth.exchangeCodeForSession(code);
    if (error) throw error;
    if (!data.session) throw new Error('Apple authentication failed. Please try again.');
    const { data: adopted, error: setErr } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (setErr) throw setErr;
    if (!adopted.session) throw new Error('Apple authentication failed. Please try again.');
    return adopted.session;
  } finally {
    // Drop the helper client's copy without revoking (no signOut).
    clearPkceStorage();
  }
}
