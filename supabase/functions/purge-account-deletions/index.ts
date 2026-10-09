import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// Daily job: permanently delete accounts whose 30-day deletion window elapsed.
// Requested via public.account_deletion_requests (status='pending').
// Users who sign back in have their request cancelled, so they are skipped here.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const CLEANUP_TABLES = [
  "profiles", "user_roles", "user_subscriptions", "user_credit_balances",
  "credit_ledger", "paper_positions", "paper_trades", "limit_orders",
  "sip_plans", "sip_holdings", "sip_transactions", "user_watchlist",
  "notifications", "notification_preferences", "device_tokens",
  "user_levels", "daily_missions", "user_achievements", "user_streaks",
  "portfolio_balance", "user_entitlements", "user_credits",
];

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const results: Array<{ user_id: string; ok: boolean; error?: string }> = [];

  try {
    const { data: due, error } = await admin
      .from("account_deletion_requests")
      .select("id, user_id")
      .eq("status", "pending")
      .lte("scheduled_purge_at", new Date().toISOString())
      .limit(200);

    if (error) throw error;

    for (const row of due ?? []) {
      try {
        const { error: delErr } = await admin.auth.admin.deleteUser(row.user_id);
        // "User not found" is fine — treat as already purged.
        if (delErr && !/not found/i.test(delErr.message)) throw delErr;

        for (const t of CLEANUP_TABLES) {
          try { await admin.from(t).delete().eq("user_id", row.user_id); } catch { /* ignore */ }
        }

        await admin
          .from("account_deletion_requests")
          .update({ status: "completed", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", row.id);

        results.push({ user_id: row.user_id, ok: true });
      } catch (e) {
        console.error("purge failed", row.user_id, e);
        results.push({ user_id: row.user_id, ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }

    return new Response(JSON.stringify({ ok: true, considered: due?.length ?? 0, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("purge-account-deletions error", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
