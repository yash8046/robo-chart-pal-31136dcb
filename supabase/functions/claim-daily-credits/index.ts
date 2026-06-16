import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { enforceVersionGate } from "../_shared/versionGate.ts";
import {
  dailyClaimIdempotencyKey,
  requestHash,
} from "../_shared/idempotency.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Zero-trust update gate (server-side enforcement)
  try {
    const _gateAdmin = (await import("https://esm.sh/@supabase/supabase-js@2.45.4")).createClient(
      Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });
    const _blocked = await enforceVersionGate(req, _gateAdmin as any);
    if (_blocked) return _blocked;
  } catch { /* never block on gate errors */ }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "No authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.replace(/^Bearer\s+/i, "");
    // Use getUser for this runtime; getClaims is not available in the
    // deployed supabase-js build used by these Edge Functions.
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    const userId = userData?.user?.id;
    if (userError || !userId) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: banned } = await supabaseAdmin.rpc("is_user_banned", { _user_id: userId });
    if (banned === true) {
      return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    await supabaseAdmin.rpc("ensure_credit_balance", { _user_id: userId });

    const { data: sub } = await supabaseAdmin
      .from("user_subscriptions")
      .select("last_daily_claim, purchased_credits, daily_reward_streak")
      .eq("user_id", userId)
      .single();

    // Source the canonical login streak from user_streaks (gamification),
    // which is auto-incremented on every app open. This guarantees the
    // displayed "X Day Streak" matches the reward amount granted here.
    const { data: streakRow } = await supabaseAdmin
      .from("user_streaks")
      .select("current_streak")
      .eq("user_id", userId)
      .maybeSingle();
    const gamificationStreak = Number(streakRow?.current_streak ?? 0);

    // IST date for anti-abuse (UTC+5:30)
    const now = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istDate = new Date(now.getTime() + istOffset).toISOString().slice(0, 10);

    if (sub?.last_daily_claim === istDate) {
      return new Response(JSON.stringify({
        error: "Already claimed today",
        claimed: true,
        next_claim: istDate,
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const yesterdayIstDate = new Date(now.getTime() + istOffset - 24 * 60 * 60 * 1000)
      .toISOString().slice(0, 10);
    const previousStreak = Number(sub?.daily_reward_streak ?? 0);
    // If the last claim was yesterday, continue the streak. Otherwise the
    // streak is BROKEN — reset to 1. We previously fell back to the old
    // previousStreak value here, which kept granting day-7 rewards forever
    // after a single missed day or after an account switch.
    const continuesStreak = sub?.last_daily_claim === yesterdayIstDate && previousStreak > 0;
    const fallbackStreak = continuesStreak ? previousStreak + 1 : 1;
    // Gamification streak (user_streaks) is the canonical login-streak signal
    // since it auto-updates on every app open. Use it as the upper bound only
    // when it agrees the streak is still alive; never let a stale
    // subscription.daily_reward_streak drag the value back up.
    const nextStreak = continuesStreak
      ? Math.max(gamificationStreak, fallbackStreak, 1)
      : Math.max(gamificationStreak, 1);
    const DAILY_REWARD_AMOUNTS = [1, 1, 2, 2, 2, 3, 5] as const;
    const DAILY_REWARD = DAILY_REWARD_AMOUNTS[(nextStreak - 1) % DAILY_REWARD_AMOUNTS.length];

    // Server-generated idempotency key — guarantees one grant per user per IST day,
    // even under concurrent double-tap or network retries.
    const idemKey = dailyClaimIdempotencyKey(userId, istDate);
    const reqHash = await requestHash({
      userId,
      istDate,
      streak: nextStreak,
      amount: DAILY_REWARD,
      source: "daily_login_reward",
    });

    const { data: grantResult, error: grantError } = await supabaseAdmin.rpc(
      "grant_credits_v2",
      {
        _user_id: userId,
        _bucket: "bonus",
        _amount: DAILY_REWARD,
        _source: "daily_login_reward",
        _reference_id: `daily:${istDate}`,
        _idempotency_key: idemKey,
        _request_hash: reqHash,
        _metadata: { claimed_date: istDate, streak_day: nextStreak },
      },
    );

    if (grantError || (grantResult as { error?: string })?.error) {
      console.error("daily credit grant_v2 failed:", grantError ?? grantResult);
      return new Response(JSON.stringify({
        error: (grantResult as { error?: string })?.error || "Could not add daily credits",
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const replayed = Boolean((grantResult as { replayed?: boolean })?.replayed);
    const balanceAfter = (grantResult as { balance_after?: number })?.balance_after;

    // Mark claim date synchronously so the next request sees it.
    await supabaseAdmin
      .from("user_subscriptions")
      .upsert(
        { user_id: userId, last_daily_claim: istDate, daily_reward_streak: nextStreak, updated_at: new Date().toISOString() },
        { onConflict: "user_id" },
      );

    // Run legacy mirror in the background — client doesn't need to wait.
    // @ts-ignore EdgeRuntime is available in Supabase Edge Functions.
    try { EdgeRuntime.waitUntil(supabaseAdmin.rpc("sync_legacy_credit_balance", { _user_id: userId })); } catch {}

    return new Response(JSON.stringify({
      success: true,
      replayed,
      credits: balanceAfter ?? DAILY_REWARD,
      added: replayed ? 0 : DAILY_REWARD,
      claimed_date: istDate,
      streak_day: nextStreak,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("claim-daily-credits error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
