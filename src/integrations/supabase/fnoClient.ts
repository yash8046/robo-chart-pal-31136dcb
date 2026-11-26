// Separate Supabase client for the F&O live feed and replay only.
//
// Everything else in the app keeps using the main `supabase` client (Lovable
// Cloud). Set these two env vars to point F&O at your own Supabase project:
//
//   VITE_FNO_SUPABASE_URL=https://<your-project>.supabase.co
//   VITE_FNO_SUPABASE_PUBLISHABLE_KEY=<your project's anon key>
//
// The functions `fno-live` and `fno-replay` live in `supabase/functions/` and
// should be deployed to that project with `npx supabase functions deploy
// fno-live fno-replay --project-ref <your-project>`.
//
// If the env vars are not set, `fnoSupabase` falls back to the main client and
// behaviour is identical to before (fno-live + fno-replay stay on Lovable).

import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { supabase } from './client';

const FNO_URL = import.meta.env.VITE_FNO_SUPABASE_URL as string | undefined;
const FNO_KEY = import.meta.env.VITE_FNO_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/**
 * True when F&O is pointed at a separate Supabase project. The hooks use this
 * to skip user-JWT forwarding — a Lovable-issued JWT won't validate on your
 * Supabase — and the server functions treat the request as anonymous (rate
 * limited by IP + anon key, no per-user features).
 */
export const FNO_ON_SEPARATE_PROJECT = !!(FNO_URL && FNO_KEY && FNO_URL !== import.meta.env.VITE_SUPABASE_URL);

export const fnoSupabase = FNO_ON_SEPARATE_PROJECT
  ? createClient<Database>(FNO_URL!, FNO_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  : supabase;
