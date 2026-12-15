// PR 6 · migrate-local-data — client posts its on-device Dexie state
// here after a paid upgrade. We validate the auth header, enforce a
// size cap, and call migrate_local_trading_data() which runs the whole
// insert in one transaction and is idempotent on migration_key.
//
// The client marks the local DB migrated=true only after this returns
// {result: "success"} or {result: "duplicate"} — either outcome means
// the server has the data.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MAX_POSITIONS = 500;
const MAX_TRADES = 5_000;
const MAX_WATCHLIST = 500;

interface MigratePayload {
  migration_key: string;
  balance?: {
    balance?: number;
    locked_balance?: number;
    initial_balance?: number;
  } | null;
  positions?: unknown[];
  trades?: unknown[];
  watchlist?: unknown[];
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // Require a real user token (not the anon key). Guest sessions never
  // call this endpoint — only a signed-in user whose client has just
  // detected a paid-plan upgrade.
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ") || authHeader.slice(7) === ANON_KEY) {
    return json({ error: "unauthorized" }, 401);
  }
  const authed = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userErr } = await authed.auth.getUser();
  if (userErr || !userData.user) return json({ error: "unauthorized" }, 401);
  const userId = userData.user.id;

  let body: MigratePayload;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body?.migration_key || body.migration_key.length < 8) {
    return json({ error: "invalid_migration_key" }, 400);
  }

  const positions = Array.isArray(body.positions) ? body.positions : [];
  const trades = Array.isArray(body.trades) ? body.trades : [];
  const watchlist = Array.isArray(body.watchlist) ? body.watchlist : [];
  if (positions.length > MAX_POSITIONS || trades.length > MAX_TRADES || watchlist.length > MAX_WATCHLIST) {
    return json({ error: "payload_too_large", limits: { MAX_POSITIONS, MAX_TRADES, MAX_WATCHLIST } }, 413);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc("migrate_local_trading_data", {
    _user_id: userId,
    _migration_key: body.migration_key,
    _balance: body.balance ?? null,
    _positions: positions,
    _trades: trades,
    _watchlist: watchlist,
  });

  if (error) {
    console.error("migrate-local-data rpc failed", error.message);
    return json({ error: "server_error", detail: error.message }, 500);
  }
  return json(data);
});
