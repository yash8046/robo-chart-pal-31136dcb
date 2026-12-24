import type { Session } from '@supabase/supabase-js';

/**
 * The session the auth client keeps on this device, read without the server.
 *
 * The client reports "no session" both when nobody is signed in and when it
 * could not refresh an expired token. It deletes the saved session when the
 * server rejects it and keeps it when the server could not be reached, so a
 * session that is still here means "not checked yet", not "signed out".
 *
 * Its token may be expired. Use it to know whose device this is, never as proof
 * of access.
 */
const storageKey = () =>
  `sb-${new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export function readSavedSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()) || 'null');
    return saved?.access_token && saved.refresh_token && saved.expires_at && saved.user?.id ? saved : null;
  } catch {
    return null;
  }
}

export function forgetSavedSession(): void {
  try { localStorage.removeItem(storageKey()); } catch { /* storage blocked: nothing saved */ }
}
