import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

/**
 * The signed-in user, from the session stored on the device (renewed first when it has expired).
 *
 * Use this for "whose rows are these": the server checks the token on every request anyway.
 * `auth.getUser()` asks the auth server and holds the auth lock until it answers, so at start-up a few
 * of those calls made every other request in the app wait, for seconds on a slow connection.
 */
export async function currentUser(): Promise<User | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user ?? null;
}
