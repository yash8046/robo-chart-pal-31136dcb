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
    return JSON.parse(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)));
  } catch {
    return null;
  }
}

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
      const ySymbol = symbol.includes(".") || symbol.startsWith("^") ? symbol : `${symbol}.NS`;
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${ySymbol}?interval=1d&range=5d`);
      if (r.ok) {
        const d = await r.json();
        return Number(d?.chart?.result?.[0]?.meta?.regularMarketPrice) || 0;
      }
    }
  } catch (e) {
    console.error(`Price fetch failed for ${symbol}:`, e);
  }
  return 0;
}

/** Compute the next execution date one calendar month after `from`, preserving day. */
function nextMonthDate(from: Date): string {
  const d = new Date(from);
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().split("T")[0];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const claims = parseJwtClaims(authHeader.slice(7).trim());
  if (claims?.role !== "service_role") {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = createClient(supabaseUrl, serviceKey);

    const { data: plans, error: plansErr } = await supabase
      .from("sip_plans").select("*").eq("status", "active");

    if (plansErr) throw plansErr;
    if (!plans?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "No active SIPs" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const now = new Date();
    const today = now.getDate();
    const todayStr = now.toISOString().split("T")[0];
    let processed = 0, skipped = 0, failed = 0;

    for (const plan of plans) {
      try {
        const startDate = new Date(plan.start_date);
        if (today !== startDate.getDate()) { skipped++; continue; }
        if (now < startDate) { skipped++; continue; }

        // Idempotency
        const { data: existingTx } = await supabase
          .from("sip_transactions").select("id")
          .eq("sip_id", plan.id)
          .gte("executed_at", `${todayStr}T00:00:00.000Z`)
          .lte("executed_at", `${todayStr}T23:59:59.999Z`)
          .limit(1);
        if (existingTx && existingTx.length > 0) { skipped++; continue; }

        // 1. Check portfolio balance (deduct from matching market)
        const market = plan.asset_type === "crypto" ? "crypto" : "stock";
        const { data: bal } = await supabase
          .from("portfolio_balance").select("*")
          .eq("user_id", plan.user_id).eq("market", market).maybeSingle();

        if (!bal || Number(bal.balance) < Number(plan.monthly_budget)) {
          failed++;
          await supabase.functions.invoke("send-sip-failure", {
            body: {
              userId: plan.user_id,
              symbol: plan.symbol,
              amount: plan.monthly_budget,
              reason: "Insufficient balance",
            },
          }).catch((e) => console.error("failure email error", e));
          continue;
        }

        // 2. Fetch live price
        const price = await fetchLivePrice(plan.symbol, plan.asset_type);
        if (!price || price <= 0) {
          failed++;
          await supabase.functions.invoke("send-sip-failure", {
            body: {
              userId: plan.user_id,
              symbol: plan.symbol,
              amount: plan.monthly_budget,
              reason: "Market data unavailable",
            },
          }).catch((e) => console.error("failure email error", e));
          continue;
        }

        const quantity = plan.monthly_budget / price;

        // 3. Deduct from portfolio_balance
        const { error: balErr } = await supabase
          .from("portfolio_balance")
          .update({
            balance: Number(bal.balance) - Number(plan.monthly_budget),
            updated_at: new Date().toISOString(),
          })
          .eq("id", bal.id);
        if (balErr) throw balErr;

        // 4. Insert sip_transaction
        await supabase.from("sip_transactions").insert({
          sip_id: plan.id,
          user_id: plan.user_id,
          symbol: plan.symbol,
          price, quantity,
          total: plan.monthly_budget,
          action: "buy",
          reason: `Monthly ${plan.sip_type} SIP execution`,
        });

        // 5. Insert paper_trade for portfolio history
        await supabase.from("paper_trades").insert({
          user_id: plan.user_id,
          symbol: plan.symbol,
          market,
          side: "buy",
          price, quantity,
          total: plan.monthly_budget,
          currency: "INR",
        });

        // 6. Update sip_holdings
        const { data: existing } = await supabase
          .from("sip_holdings").select("*")
          .eq("user_id", plan.user_id).eq("symbol", plan.symbol).maybeSingle();

        if (existing) {
          const newInvested = Number(existing.total_invested) + Number(plan.monthly_budget);
          const newQty = Number(existing.total_qty) + quantity;
          await supabase.from("sip_holdings").update({
            total_invested: newInvested,
            total_qty: newQty,
            avg_price: newInvested / newQty,
            updated_at: new Date().toISOString(),
          }).eq("id", existing.id);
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

        // 7. Send execution success email
        const nextDate = nextMonthDate(now);
        await supabase.functions.invoke("send-sip-execution", {
          body: {
            userId: plan.user_id,
            symbol: plan.symbol,
            amount: plan.monthly_budget,
            price, quantity,
            nextDate,
          },
        }).catch((e) => console.error("execution email error", e));

        processed++;
      } catch (e) {
        console.error(`Error processing SIP ${plan.id}:`, e);
        failed++;
      }
    }

    return new Response(JSON.stringify({ processed, skipped, failed, total: plans.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("SIP cron error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
