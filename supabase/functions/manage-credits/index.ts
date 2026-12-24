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

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function creditState(admin: any, userId: string) {
  const { data: balance } = await admin.from("user_credit_balances").select("*").eq("user_id", userId).single();
  return {
    credits: balanceTotal(balance),
    daily_credits: balance?.daily_credits ?? 0,
    monthly_credits: balance?.monthly_credits ?? 0,
    purchased_credits: balance?.topup_credits ?? 0,
    bonus_credits: activeBonusCredits(balance),
  };
}

// The app reports a watched ad and nothing here can prove it, so the reward is kept
// small: one credit at a time and the same daily limit as the practice-cash reward.
const AD_REWARDS_PER_DAY = 10;
const AD_REWARD_GAP_MS = 10_000;

async function grantAdReward(admin: any, userId: string): Promise<{ left?: number; error?: string; message?: string }> {
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); // India date
  const { data: earned, error } = await admin.from("credit_ledger").select("created_at")
    .eq("user_id", userId).eq("source", "ad_reward")
    .gte("created_at", new Date(`${today}T00:00:00+05:30`).toISOString())
    .order("created_at", { ascending: false }).limit(AD_REWARDS_PER_DAY);
  if (error) return { error: "server_error", message: "Could not add the credit. Please try again." };
  if (earned.length >= AD_REWARDS_PER_DAY) {
    return { error: "daily_limit_reached", message: `You have earned all ${AD_REWARDS_PER_DAY} ad credits for today.` };
  }
  const tooFast = { error: "too_fast", message: "Please wait a moment before the next reward." };
  if (earned[0] && Date.now() - new Date(earned[0].created_at).getTime() < AD_REWARD_GAP_MS) return tooFast;

  // Requests sent at the same moment share this key, so only one of them is paid.
  const key = `ad_reward:${userId}:${today}:${earned.length + 1}`;
  const { data, error: grantError } = await admin.rpc("grant_credits_v2", {
    _user_id: userId, _bucket: "bonus", _amount: 1, _source: "ad_reward",
    _reference_id: key, _idempotency_key: key, _metadata: {},
  });
  if (grantError || data?.error) return { error: "server_error", message: "Could not add the credit. Please try again." };
  return data?.replayed ? tooFast : { left: AD_REWARDS_PER_DAY - earned.length - 1 };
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
      await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });
      return json(await creditState(admin, userId));
    }

    if (action === "deduct") {
      const deductAmount = typeof amount === "number" && amount > 0 ? Math.floor(amount) : 1;
      const reference = referenceId || crypto.randomUUID();
      const { data, error } = await admin.rpc("consume_credits_v2", {
        _user_id: userId,
        _amount: deductAmount,
        // The prefix keeps these apart from charges the server made itself, such as "ai:ai-analysis".
        _source: `app:${(description || "usage").split(" · ")[0]}`.slice(0, 120),
        _reference_id: reference,
        _idempotency_key: `app:${userId}:${reference}`,
        _metadata: { description },
      });
      if (error || data?.error) {
        return json({ error: data?.error || "Credit deduction failed", credits: data?.total ?? 0 }, data?.error === "insufficient_credits" ? 403 : 400);
      }
      await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });
      return json({ ...await creditState(admin, userId), deducted: deductAmount });
    }

    if (action === "add") {
      if (description !== "ad_reward") return json({ error: "Forbidden" }, 403);
      const reward = await grantAdReward(admin, userId);
      if (reward.error) return json(reward, reward.error === "server_error" ? 503 : 429);
      await admin.rpc("sync_legacy_credit_balance", { _user_id: userId });
      return json({ ...await creditState(admin, userId), added: 1, ad_rewards_left: reward.left });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("manage-credits error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
