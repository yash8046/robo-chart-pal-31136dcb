import { supabase } from '@/integrations/supabase/client';

/**
 * Detects a corrupt/stale access token (e.g. a JWT without a `sub` claim, which
 * makes auth.uid() null and every RLS-protected write fail) and recovers by
 * refreshing once, then signing out so the user is asked to sign in again
 * instead of silently living with a broken account state.
 *
 * Returns true when the error looked like a bad session.
 */
export async function recoverBadSession(error: unknown): Promise<boolean> {
  const message = (error as any)?.message ? String((error as any).message) : String(error || '');
  const code = (error as any)?.code ? String((error as any).code) : '';
  const status = Number((error as any)?.status ?? 0);

  const looksBad =
    code === 'bad_jwt' ||
    status === 401 ||
    status === 403 ||
    /bad_jwt|missing sub claim|invalid claim|invalid token|jwt expired|row-level security/i.test(message);

  if (!looksBad) return false;

  try {
    const { data, error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshError && data?.session) return true;
  } catch {
    // fall through to sign-out
  }

  try {
    window.localStorage.setItem('session_expired_notice', '1');
  } catch {}
  await supabase.auth.signOut().catch(() => {});
  return true;
}
