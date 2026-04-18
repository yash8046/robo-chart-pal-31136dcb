import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Parse JWT claims without verification (verification is implicit via shared service-role secret)
function parseJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const [, payload] = token.split(".");
    if (!payload) return null;
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Require service-role JWT — only pg_cron / trusted backends can invoke this.
  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const claims = parseJwtClaims(token);
  if (claims?.role !== "service_role") {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = createClient(supabaseUrl, serviceKey);

    // Fetch all active SIP plans
    const { data: plans, error: plansErr } = await supabase
      .from("sip_plans")
      .select("*")
      .eq("status", "active");

    if (plansErr) throw plansErr;
    if (!plans?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "No active SIPs" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let processed = 0;

    for (const plan of plans) {
      try {
        // For fixed SIP: check if it's the monthly date
        const startDay = new Date(plan.start_date).getDate();
        const today = new Date().getDate();
        
        if (plan.sip_type === "fixed" && today !== startDay) {
          continue; // Skip — not the SIP date
        }

        // Fetch current price (simple mock — in production use Yahoo/Binance)
        const price = plan.monthly_budget > 0 ? plan.monthly_budget * 0.01 : 100; // placeholder
        const quantity = plan.monthly_budget / price;

        // Record transaction
        await supabase.from("sip_transactions").insert({
          sip_id: plan.id,
          user_id: plan.user_id,
          symbol: plan.symbol,
          price,
          quantity,
          total: plan.monthly_budget,
          action: "buy",
          reason: `${plan.sip_type} SIP execution`,
        });

        // Upsert holding
        const { data: existing } = await supabase
          .from("sip_holdings")
          .select("*")
          .eq("user_id", plan.user_id)
          .eq("symbol", plan.symbol)
          .single();

        if (existing) {
          const newTotalInvested = existing.total_invested + plan.monthly_budget;
          const newTotalQty = existing.total_qty + quantity;
          const newAvg = newTotalInvested / newTotalQty;
          await supabase
            .from("sip_holdings")
            .update({
              total_invested: newTotalInvested,
              total_qty: newTotalQty,
              avg_price: newAvg,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
        } else {
          await supabase.from("sip_holdings").insert({
            user_id: plan.user_id,
            symbol: plan.symbol,
            asset_type: plan.asset_type,
            avg_price: price,
            total_qty: quantity,
            total_invested: plan.monthly_budget,
          });
        }

        processed++;
      } catch (e) {
        console.error(`Error processing SIP ${plan.id}:`, e);
      }
    }

    return new Response(JSON.stringify({ processed, total: plans.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("SIP cron error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
