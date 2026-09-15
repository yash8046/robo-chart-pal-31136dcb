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

  // Only genuine token problems qualify. A plain permission denial (RLS, 403)
  // is a data-access failure, NOT proof that the session is broken — signing
  // the user out for that would kick them to the login screen for nothing.
  const looksBad =
    code === 'bad_jwt' ||
    /bad_jwt|missing sub claim|invalid claim|invalid jwt|invalid token|jwt expired|token is expired/i.test(message) ||
    (status === 401 && !/row-level security|permission denied/i.test(message));

  if (!looksBad) return false;

  try {
    const { data, error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshError && data?.session) return true;
  } catch {
    // fall through to verification below
  }

  // Refresh failed — confirm the session is truly unusable before signing out.
  try {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userData?.user && !userError) return false;
  } catch {
    // fall through to sign-out
  }

  try {
    window.localStorage.setItem('session_expired_notice', '1');
  } catch {}
  await supabase.auth.signOut().catch(() => {});
  return true;
}
