// _shared/db/db.ts
// Single factory for Supabase clients. Lazy singletons so cold starts don't
// initialize connections that a given code path won't use.
//
//   import { serviceClient, anonClient, userClient } from "../_shared/db/db.ts";
//
//   const db = serviceClient();                // service-role (bypasses RLS)
//   const anon = anonClient();                 // anon key
//   const asUser = userClient(req);            // forwards caller's JWT (RLS applies)

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2.49.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY     = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

let _service: SupabaseClient | null = null;
let _anon: SupabaseClient | null = null;

/** Service-role client. Cached per isolate. Bypasses RLS — treat with care. */
export function serviceClient(): SupabaseClient {
  if (_service) return _service;
  _service = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _service;
}

/** Anon client. Cached per isolate. */
export function anonClient(): SupabaseClient {
  if (_anon) return _anon;
  _anon = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _anon;
}

/**
 * Per-request client that forwards the caller's JWT so RLS policies apply.
 * NOT cached: each request has its own Authorization header.
 */
export function userClient(req: Request): SupabaseClient {
  const authHeader = req.headers.get("Authorization") ?? "";
  return createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });
}

/** For tests / cache invalidation. */
export function _resetClients(): void {
  _service = null;
  _anon = null;
}
