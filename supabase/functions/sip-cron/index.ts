import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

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

/** Fetch live price for a symbol via existing edge functions. */
async function fetchLivePrice(symbol: string, assetType: string): Promise<number> {
  try {
    if (assetType === "crypto") {
      const pair = symbol.endsWith("USDT") ? symbol : `${symbol}USDT`;
      const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${pair}`);
      if (r.ok) {
        const d = await r.json();
        return Number(d.price) || 0;
      }
    } else {
      // Use Yahoo via internal edge function
      const ySymbol = symbol.includes(".") || symbol.startsWith("^") ? symbol : `${symbol}.NS`;
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${ySymbol}?interval=1d&range=5d`);
      if (r.ok) {
        const d = await r.json();
        const price = d?.chart?.result?.[0]?.meta?.regularMarketPrice;
        return Number(price) || 0;
      }
    }
  } catch (e) {
    console.error(`Price fetch failed for ${symbol}:`, e);
  }
  return 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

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

    const todayDate = new Date();
    const today = todayDate.getDate();
    const todayStr = todayDate.toISOString().split("T")[0];
    let processed = 0;
    let skipped = 0;

    for (const plan of plans) {
      try {
        const startDate = new Date(plan.start_date);
        const startDay = startDate.getDate();

        // Only execute on the SIP day each month, and only on/after start_date
        if (today !== startDay) { skipped++; continue; }
        if (todayDate < startDate) { skipped++; continue; }

        // Idempotency: skip if a transaction already exists for this SIP today
        const { data: existingTx } = await supabase
          .from("sip_transactions")
          .select("id")
          .eq("sip_id", plan.id)
          .gte("executed_at", `${todayStr}T00:00:00.000Z`)
          .lte("executed_at", `${todayStr}T23:59:59.999Z`)
          .limit(1);

        if (existingTx && existingTx.length > 0) { skipped++; continue; }

        const price = await fetchLivePrice(plan.symbol, plan.asset_type);
        if (!price || price <= 0) {
          console.warn(`Skipping ${plan.symbol} — no price`);
          skipped++;
          continue;
        }

        const quantity = plan.monthly_budget / price;

        await supabase.from("sip_transactions").insert({
          sip_id: plan.id,
          user_id: plan.user_id,
          symbol: plan.symbol,
          price,
          quantity,
          total: plan.monthly_budget,
          action: "buy",
          reason: `Monthly ${plan.sip_type} SIP execution`,
        });

        const { data: existing } = await supabase
          .from("sip_holdings")
          .select("*")
          .eq("user_id", plan.user_id)
          .eq("symbol", plan.symbol)
          .maybeSingle();

        if (existing) {
          const newTotalInvested = Number(existing.total_invested) + Number(plan.monthly_budget);
          const newTotalQty = Number(existing.total_qty) + quantity;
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

    return new Response(JSON.stringify({ processed, skipped, total: plans.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("SIP cron error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
