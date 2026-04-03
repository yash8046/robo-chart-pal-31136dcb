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
    // Verify user JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "No authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Verify user token
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { action, amount, description } = await req.json();

    if (!action || !["get", "deduct", "add"].includes(action)) {
      return new Response(JSON.stringify({ error: "Invalid action. Must be get, deduct, or add." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Ensure user has a credits row (for existing users who signed up before this feature)
    const { data: existing } = await supabaseAdmin
      .from("user_credits")
      .select("credits")
      .eq("user_id", user.id)
      .single();

    if (!existing) {
      await supabaseAdmin.from("user_credits").insert({ user_id: user.id, credits: 10 });
    }

    if (action === "get") {
      const { data } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", user.id)
        .single();

      return new Response(JSON.stringify({ credits: data?.credits ?? 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "deduct") {
      const deductAmount = typeof amount === "number" && amount > 0 ? amount : 2;

      // Fetch current credits
      const { data: current } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", user.id)
        .single();

      if (!current || current.credits < deductAmount) {
        return new Response(JSON.stringify({ error: "Insufficient credits", credits: current?.credits ?? 0 }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const newCredits = current.credits - deductAmount;

      await supabaseAdmin
        .from("user_credits")
        .update({ credits: newCredits, updated_at: new Date().toISOString() })
        .eq("user_id", user.id);

      // Log transaction
      await supabaseAdmin.from("credit_transactions").insert({
        user_id: user.id,
        amount: -deductAmount,
        action: "deduct",
        description: description || "Credit deduction",
      });

      return new Response(JSON.stringify({ credits: newCredits, deducted: deductAmount }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "add") {
      const addAmount = typeof amount === "number" && amount > 0 ? amount : 2;

      // Anti-abuse: check last ad reward timestamp
      if (description === "ad_reward") {
        const { data: recentRewards } = await supabaseAdmin
          .from("credit_transactions")
          .select("created_at")
          .eq("user_id", user.id)
          .eq("action", "add")
          .eq("description", "ad_reward")
          .order("created_at", { ascending: false })
          .limit(1);

        if (recentRewards && recentRewards.length > 0) {
          const lastReward = new Date(recentRewards[0].created_at).getTime();
          const now = Date.now();
          if (now - lastReward < 30_000) {
            return new Response(JSON.stringify({ error: "Please wait before watching another ad", credits: null }), {
              status: 429,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }
      }

      const { data: current } = await supabaseAdmin
        .from("user_credits")
        .select("credits")
        .eq("user_id", user.id)
        .single();

      const newCredits = (current?.credits ?? 0) + addAmount;

      await supabaseAdmin
        .from("user_credits")
        .update({ credits: newCredits, updated_at: new Date().toISOString() })
        .eq("user_id", user.id);

      await supabaseAdmin.from("credit_transactions").insert({
        user_id: user.id,
        amount: addAmount,
        action: "add",
        description: description || "Credits added",
      });

      return new Response(JSON.stringify({ credits: newCredits, added: addAmount }), {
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
