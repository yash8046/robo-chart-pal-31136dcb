import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "No authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    const userId = userData?.user?.id;

    if (userError || !userId) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { action, amount, description } = await req.json();

    if (!action || !["get", "deduct", "add", "add_purchased"].includes(action)) {
      return new Response(JSON.stringify({ error: "Invalid action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Ensure user has a credits row
    const { data: existing } = await supabaseAdmin
      .from("user_credits")
      .select("credits")
      .eq("user_id", userId)
      .single();

    if (!existing) {
      await supabaseAdmin.from("user_credits").insert({ user_id: userId, credits: 10 });
    }

    if (action === "get") {
      const { data } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", userId)
        .single();

      return new Response(JSON.stringify({ credits: data?.credits ?? 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "deduct") {
      const deductAmount = typeof amount === "number" && amount > 0 ? amount : 1;

      // Get subscription for priority deduction
      const { data: sub } = await supabaseAdmin
        .from("user_subscriptions")
        .select("daily_credits, daily_credits_used, monthly_credits, monthly_credits_used, purchased_credits, bonus_credits, bonus_credits_expiry")
        .eq("user_id", userId)
        .single();

      const { data: current } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", userId)
        .single();

      if (!current || current.credits < deductAmount) {
        return new Response(JSON.stringify({ error: "Insufficient credits", credits: current?.credits ?? 0 }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Deduction priority: daily → monthly → purchased/bonus → general pool
      let remaining = deductAmount;
      const subUpdates: Record<string, unknown> = {};

      if (sub) {
        // 1. Daily credits first
        const dailyAvail = Math.max(0, (sub.daily_credits ?? 0) - (sub.daily_credits_used ?? 0));
        if (dailyAvail > 0 && remaining > 0) {
          const fromDaily = Math.min(dailyAvail, remaining);
          subUpdates.daily_credits_used = (sub.daily_credits_used ?? 0) + fromDaily;
          remaining -= fromDaily;
        }

        // 2. Monthly credits
        if (remaining > 0) {
          const monthlyAvail = Math.max(0, (sub.monthly_credits ?? 0) - (sub.monthly_credits_used ?? 0));
          if (monthlyAvail > 0) {
            const fromMonthly = Math.min(monthlyAvail, remaining);
            subUpdates.monthly_credits_used = (sub.monthly_credits_used ?? 0) + fromMonthly;
            remaining -= fromMonthly;
          }
        }

        // 3. Purchased credits (never expire)
        if (remaining > 0 && (sub.purchased_credits ?? 0) > 0) {
          const fromPurchased = Math.min(sub.purchased_credits ?? 0, remaining);
          subUpdates.purchased_credits = (sub.purchased_credits ?? 0) - fromPurchased;
          remaining -= fromPurchased;
        }

        // Update subscription if any sub-level credits were used
        if (Object.keys(subUpdates).length > 0) {
          await supabaseAdmin
            .from("user_subscriptions")
            .update(subUpdates)
            .eq("user_id", userId);
        }
      }

      // Deduct from general credit pool
      const newCredits = current.credits - deductAmount;
      await supabaseAdmin
        .from("user_credits")
        .update({ credits: newCredits, updated_at: new Date().toISOString() })
        .eq("user_id", userId);

      return new Response(JSON.stringify({ credits: newCredits, deducted: deductAmount }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "add") {
      const addAmount = typeof amount === "number" && amount > 0 ? amount : 1;
      const isAdReward = description === 'ad_reward';

      // Allow authenticated users to claim ad rewards directly.
      // Keep all other credit additions restricted to backend/service flows.
      if (!isAdReward) {
        const token = authHeader.slice(7).trim();
        if (token !== serviceRoleKey) {
          return new Response(JSON.stringify({ error: "Forbidden" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const { data: current } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", userId)
        .single();

      const newCredits = (current?.credits ?? 0) + addAmount;
      await supabaseAdmin
        .from("user_credits")
        .update({ credits: newCredits, updated_at: new Date().toISOString() })
        .eq("user_id", userId);

      return new Response(JSON.stringify({ credits: newCredits, added: addAmount }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "add_purchased") {
      // Only service-role (payment webhooks, admin) can add purchased credits
      const token = authHeader.slice(7).trim();
      if (token !== serviceRoleKey) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const addAmount = typeof amount === "number" && amount > 0 ? amount : 0;
      if (addAmount <= 0) {
        return new Response(JSON.stringify({ error: "Invalid amount" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Update purchased_credits in subscription
      const { data: sub } = await supabaseAdmin
        .from("user_subscriptions")
        .select("purchased_credits")
        .eq("user_id", userId)
        .single();

      const newPurchased = (sub?.purchased_credits ?? 0) + addAmount;
      await supabaseAdmin
        .from("user_subscriptions")
        .update({ purchased_credits: newPurchased })
        .eq("user_id", userId);

      // Also add to general credits pool
      const { data: current } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", userId)
        .single();

      const newCredits = (current?.credits ?? 0) + addAmount;
      await supabaseAdmin
        .from("user_credits")
        .update({ credits: newCredits, updated_at: new Date().toISOString() })
        .eq("user_id", userId);

      return new Response(JSON.stringify({ credits: newCredits, purchased_credits: newPurchased, added: addAmount }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("manage-credits error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
