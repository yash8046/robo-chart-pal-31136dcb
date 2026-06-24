import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { enforceVersionGate } from "../_shared/versionGate.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

function activeBonusCredits(balance: any) {
  if (!balance?.bonus_credits) return 0;
  if (!balance?.bonus_expires_at) return balance.bonus_credits ?? 0;
  return new Date(balance.bonus_expires_at) > new Date() ? balance.bonus_credits ?? 0 : 0;
}

function balanceTotal(balance: any) {
  return (balance?.daily_credits ?? 0) + (balance?.monthly_credits ?? 0) + (balance?.topup_credits ?? 0) + activeBonusCredits(balance);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Zero-trust update gate (server-side enforcement)
  try {
    const _gateAdmin = (await import("https://esm.sh/@supabase/supabase-js@2.45.4")).createClient(
      Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });
    const _blocked = await enforceVersionGate(req, _gateAdmin as any);
    if (_blocked) return _blocked;
  } catch { /* never block on gate errors */ }

  try {
    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      console.error("manage-credits missing backend environment configuration");
      return new Response(JSON.stringify({ error: "Credit service unavailable" }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "No authorization header" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);

    // Validate the caller's JWT using the service-role client. This works
    // across supabase-js versions (older builds don't expose `getClaims`).
    const token = authHeader.replace("Bearer ", "");
    let userId: string | undefined;
    try {
      const { data: userData, error: userErr } = await admin.auth.getUser(token);
      if (userErr) console.error("admin.getUser error:", userErr.message);
      userId = userData?.user?.id;
    } catch (e) {
      console.error("admin.getUser threw:", e);
    }
    if (!userId) {
      return new Response(JSON.stringify({ error: "Invalid token" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: userId });
    if (banned === true) {
      return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return new Response(JSON.stringify({ error: "Invalid request body" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { action, amount, description, referenceId } = body as { action?: string; amount?: number; description?: string; referenceId?: string };
    if (!action || !["get", "deduct", "add"].includes(action)) {
      return new Response(JSON.stringify({ error: "Invalid action" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    await admin.rpc("ensure_credit_balance", { _user_id: userId });

    if (action === "get") {
      const { data: balance } = await admin.from("user_credit_balances").select("*").eq("user_id", userId).single();
      const credits = balanceTotal(balance);
      await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });
      return new Response(JSON.stringify({
        credits,
        daily_credits: balance?.daily_credits ?? 0,
        monthly_credits: balance?.monthly_credits ?? 0,
        purchased_credits: balance?.topup_credits ?? 0,
        bonus_credits: activeBonusCredits(balance),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "deduct") {
      const deductAmount = typeof amount === "number" && amount > 0 ? Math.floor(amount) : 1;
      const idempotencyKey = referenceId || `${description || "usage"}:${crypto.randomUUID()}`;
      const { data, error } = await admin.rpc("consume_credits", {
        _user_id: userId,
        _amount: deductAmount,
        _source: description || "usage",
        _reference_id: idempotencyKey,
        _metadata: { description },
      });
      if (error || data?.error) {
        return new Response(JSON.stringify({ error: data?.error || "Credit deduction failed", credits: data?.total ?? 0 }), {
          status: data?.error === "insufficient_credits" ? 403 : 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });
      return new Response(JSON.stringify({ credits: data?.balance?.total ?? 0, deducted: deductAmount, balance: data?.balance }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "add") {
      const addAmount = typeof amount === "number" && amount > 0 ? Math.floor(amount) : 1;
      if (description !== "ad_reward") {
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      // Grant into the `bonus` bucket — free (starter) users have daily_credits
      // forcibly zeroed by ensure_credit_balance, which would wipe ad rewards
      // on the very next request. Bonus credits are uncapped and persist.
      const { data, error } = await admin.rpc("grant_credits", {
        _user_id: userId,
        _type: "bonus",
        _bucket: "bonus",
        _amount: addAmount,
        _source: "ad_reward",
        _reference_id: `ad:${today}:${crypto.randomUUID()}`,
        _metadata: { description },
      });
      if (error || data?.error) {
        return new Response(JSON.stringify({ error: data?.error || "Could not add credit" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });
      return new Response(JSON.stringify({ credits: data?.balance?.total ?? 0, added: addAmount, balance: data?.balance }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("manage-credits error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
