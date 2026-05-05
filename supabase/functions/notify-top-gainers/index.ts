import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface Gainer {
  symbol: string;
  name: string;
  change: number;
  price: number;
}

async function fetchTopGainers(region: "IN" | "US"): Promise<Gainer[]> {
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
    const gainers = data?.gainers || [];
    return gainers.slice(0, 3).map((g: any) => ({
      symbol: g.symbol || g.ticker,
      name: g.name || g.symbol,
      change: g.changePercent ?? g.change_percent ?? 0,
      price: g.price ?? 0,
    }));
  } catch {
    return [];
  }
}

function formatGainersList(gainers: Gainer[], currency: string): string {
  return gainers
    .map((g, i) => `${i + 1}. ${g.name} ${currency}${g.price.toFixed(2)} (+${g.change.toFixed(2)}%)`)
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

  try {
    // Block US top-gainers notifications after 11:30 PM IST
    if (region === "US") {
      const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
      const istMins = ist.getHours() * 60 + ist.getMinutes();
      if (istMins > 1410) {
        return new Response(JSON.stringify({ message: "US top gainers silenced after 11:30 PM IST", region }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const gainers = await fetchTopGainers(region);
    if (gainers.length === 0) {
      return new Response(JSON.stringify({ message: "No gainers data", region }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const currency = region === "IN" ? "₹" : "$";
    const market = region === "IN" ? "Indian" : "US";
    const title = `🔥 Top ${market} Gainers`;
    const bodyText = formatGainersList(gainers, currency);

    // Send to all users who have device tokens
    const { data: result, error } = await supabase.functions.invoke("send-push", {
      body: {
        all_users: true,
        title,
        body: bodyText,
        category: "market_insight",
        phase: `top_gainers_${region.toLowerCase()}`,
        data: {
          type: "top_gainers",
          region,
          dedupe_key: `top_gainers:${region}:${new Date().toISOString().slice(0, 13)}`,
        },
      },
    });

    return new Response(JSON.stringify({
      message: "Sent top gainers notification",
      region,
      gainers: gainers.length,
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
