import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface Mover {
  symbol: string;
  name: string;
  change: number;
  price: number;
}

async function fetchTopMovers(region: "IN" | "US", type: "gainers" | "losers"): Promise<Mover[]> {
  try {
    const url = `${SUPABASE_URL}/functions/v1/market-movers?region=${region}&count=3`;
    const res = await fetch(url, {
      headers: {
        "apikey": Deno.env.get("SUPABASE_ANON_KEY") || "",
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = data?.[type] || [];
    return list.slice(0, 3).map((g: any) => ({
      symbol: g.symbol || g.ticker,
      name: g.name || g.symbol,
      change: g.changePercent ?? g.change_percent ?? 0,
      price: g.price ?? 0,
    }));
  } catch {
    return [];
  }
}

function formatMoversList(movers: Mover[], currency: string, type: "gainers" | "losers"): string {
  const sign = type === "gainers" ? "+" : "";
  return movers
    .map((g, i) => `${i + 1}. ${g.name} ${currency}${g.price.toFixed(2)} (${sign}${g.change.toFixed(2)}%)`)
    .join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  let body: any = {};
  try { body = await req.json(); } catch {}
  const region: "IN" | "US" = body.region || "IN";
  const type: "gainers" | "losers" = body.type || "gainers";

  try {
    // Block US notifications after 11:30 PM IST
    if (region === "US") {
      const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
      const istMins = ist.getHours() * 60 + ist.getMinutes();
      if (istMins > 1410) {
        return new Response(JSON.stringify({ message: "US movers silenced after 11:30 PM IST", region }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const movers = await fetchTopMovers(region, type);
    if (movers.length === 0) {
      return new Response(JSON.stringify({ message: `No ${type} data`, region }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const currency = region === "IN" ? "₹" : "$";
    const market = region === "IN" ? "Indian" : "US";
    const emoji = type === "gainers" ? "🔥" : "📉";
    const label = type === "gainers" ? "Gainers" : "Losers";
    const title = `${emoji} Top ${market} ${label}`;
    const bodyText = formatMoversList(movers, currency, type);

    const { data: result, error } = await supabase.functions.invoke("send-push", {
      body: {
        all_users: true,
        title,
        body: bodyText,
        category: "market_insight",
        phase: `top_${type}_${region.toLowerCase()}`,
        data: {
          type: `top_${type}`,
          region,
          dedupe_key: `top_${type}:${region}:${new Date().toISOString().slice(0, 13)}`,
        },
      },
    });

    return new Response(JSON.stringify({
      message: `Sent top ${type} notification`,
      region,
      type,
      movers: movers.length,
      pushResult: result,
      error: error?.message,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("notify-top-gainers error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
