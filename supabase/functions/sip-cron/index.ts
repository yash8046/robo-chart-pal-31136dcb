// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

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
      const fnUrl = `${supabaseUrl}/functions/v1/yahoo-finance`;
      const r = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
          "apikey": anonKey,
        },
        body: JSON.stringify({ symbol: ySymbol, interval: "1d", range: "5d", symbolIsYahoo: true }),
      });
      if (r.ok) {
        const d = await r.json();
        if (d?.regularMarketPrice) return Number(d.regularMarketPrice);
        if (d?.candles?.length) return Number(d.candles[d.candles.length - 1].close) || 0;
      }
    }
  } catch (e) {
    console.error(`Price fetch failed for ${symbol}:`, e);
  }
  return 0;
}

function computeNextRunAt(from: Date, sipDay: number): string {
  const istNow = new Date(from.getTime() + 5.5 * 3600 * 1000);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth() + 1;
  const lastDayNextMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(sipDay, lastDayNextMonth);
  const istTarget = new Date(Date.UTC(year, month, day, 9, 0, 0));
  const utcTarget = new Date(istTarget.getTime() - 5.5 * 3600 * 1000);
  return utcTarget.toISOString();
}

async function processSip(
  supabase: ReturnType<typeof createClient>,
  plan: Record<string, unknown>,
): Promise<{ result: "success" | "failed"; reason?: string; price?: number; quantity?: number }> {
  const planId = String(plan.id);
  try {
    const market = plan.asset_type === "crypto" ? "crypto" : "stock";
    const monthlyBudget = Number(plan.monthly_budget);
    const symbol = String(plan.symbol);
    const assetType = String(plan.asset_type);
    const userId = String(plan.user_id);

    console.log(`[SIP ${planId}] start: user=${userId} ${assetType}/${symbol} ₹${monthlyBudget}`);

    const { data: bal, error: balReadErr } = await supabase
      .from("portfolio_balance").select("*")
      .eq("user_id", userId).eq("market", market).maybeSingle();

    if (balReadErr) {
      console.error(`[SIP ${planId}] balance read error`, balReadErr);
      return { result: "failed", reason: "Balance read failed" };
    }
    if (!bal) {
      return { result: "failed", reason: "Portfolio balance not initialized" };
    }
    if (Number(bal.balance) < monthlyBudget) {
      try {
        await supabase.functions.invoke("send-sip-failure", {
          body: { userId, symbol, amount: monthlyBudget, reason: "Insufficient balance" },
        });
      } catch (e) { console.error("failure email error", e); }
      return { result: "failed", reason: "Insufficient balance" };
    }

    const price = await fetchLivePrice(symbol, assetType);
    if (!price || price <= 0) {
      try {
        await supabase.functions.invoke("send-sip-failure", {
          body: { userId, symbol, amount: monthlyBudget, reason: "Market data unavailable" },
        });
      } catch (e) { console.error("failure email error", e); }
      return { result: "failed", reason: "Market data unavailable" };
    }

    const quantity = monthlyBudget / price;

    const { error: balErr } = await supabase
      .from("portfolio_balance")
      .update({ balance: Number(bal.balance) - monthlyBudget, updated_at: new Date().toISOString() })
      .eq("id", bal.id);
    if (balErr) {
      return { result: "failed", reason: "Balance update failed" };
    }

    const { error: txErr } = await supabase.from("sip_transactions").insert({
      sip_id: planId, user_id: userId, symbol, price, quantity,
      total: monthlyBudget, action: "buy",
      reason: `Monthly ${plan.sip_type ?? "fixed"} SIP execution`,
    });
    if (txErr) console.error(`[SIP ${planId}] sip_transactions insert error`, txErr);

    const { error: tradeErr } = await supabase.from("paper_trades").insert({
      user_id: userId, symbol, market, side: "buy",
      price, quantity, total: monthlyBudget, currency: "INR",
    });
    if (tradeErr) console.error(`[SIP ${planId}] paper_trades insert error`, tradeErr);

    const { data: existing } = await supabase
      .from("sip_holdings").select("*")
      .eq("user_id", userId).eq("symbol", symbol).maybeSingle();

    if (existing) {
      const newInvested = Number(existing.total_invested) + monthlyBudget;
      const newQty = Number(existing.total_qty) + quantity;
      await supabase.from("sip_holdings").update({
        total_invested: newInvested, total_qty: newQty,
        avg_price: newInvested / newQty, updated_at: new Date().toISOString(),
      }).eq("id", existing.id);
    } else {
      await supabase.from("sip_holdings").insert({
        user_id: userId, symbol, asset_type: assetType,
        avg_price: price, total_qty: quantity, total_invested: monthlyBudget,
      });
    }

    const startDate = new Date(String(plan.start_date));
    const sipDay = startDate.getUTCDate();
    const nextRunAt = computeNextRunAt(new Date(), sipDay);
    await supabase.from("sip_plans").update({
      next_run_at: nextRunAt, updated_at: new Date().toISOString(),
    }).eq("id", planId);

    try {
      const emailResp = await fetch(`${supabaseUrl}/functions/v1/send-sip-execution`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
          "apikey": anonKey,
        },
        body: JSON.stringify({
          userId, symbol, amount: monthlyBudget, price, quantity,
          nextDate: nextRunAt.split("T")[0],
        }),
      });
      if (!emailResp.ok) {
        console.error(`[SIP ${planId}] execution email error ${emailResp.status}`);
      }
    } catch (e) {
      console.error(`[SIP ${planId}] execution email throw`, e);
    }

    console.log(`[SIP ${planId}] success: qty=${quantity} @ ₹${price}`);
    return { result: "success", price, quantity };
  } catch (e) {
    console.error(`[SIP ${planId}] processSip exception:`, e);
    return { result: "failed", reason: (e as Error).message };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const token = authHeader.slice(7).trim();

  // Determine if this is the service_role key (for cron jobs)
  const isServiceRole = token === serviceKey;

  // For non-service-role callers, verify the JWT properly via Supabase auth
  let verifiedUserId: string | null = null;
  if (!isServiceRole) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data, error } = await userClient.auth.getUser();
    if (error || !data?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    verifiedUserId = data.user.id;
  }

  try {
    const supabase = createClient(supabaseUrl, serviceKey);

    let planId: string | undefined;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        planId = body?.planId;
      } catch { /* no body */ }
    }

    // ===== Mode A: Immediate execution of one plan (user-triggered) =====
    if (planId) {
      const { data: plan, error: planErr } = await supabase
        .from("sip_plans").select("*").eq("id", planId).maybeSingle();

      if (planErr) {
        return new Response(JSON.stringify({ error: "Plan lookup failed" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!plan) {
        return new Response(JSON.stringify({ error: "Plan not found" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Non-service-role users can only execute their own plans
      if (!isServiceRole && plan.user_id !== verifiedUserId) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const result = await processSip(supabase, plan);
      return new Response(JSON.stringify({ planId, ...result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ===== Mode B: Cron sweep — process all due plans =====
    if (!isServiceRole) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nowIso = new Date().toISOString();
    const { data: plans, error: plansErr } = await supabase
      .from("sip_plans").select("*")
      .eq("status", "active")
      .lte("next_run_at", nowIso);

    if (plansErr) throw plansErr;
    if (!plans?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "No due SIPs" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let success = 0, failed = 0;
    for (const plan of plans) {
      const r = await processSip(supabase, plan);
      if (r.result === "success") success++;
      else failed++;
    }

    return new Response(JSON.stringify({ success, failed, total: plans.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("SIP cron error:", error);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
