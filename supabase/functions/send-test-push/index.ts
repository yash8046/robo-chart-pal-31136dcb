// One-shot test push helper. Sends a sample of every notification category
// to a single hardcoded test user (yashhh2004@gmail.com).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

const TARGET_USER_ID = "bcda3638-bdc8-4d98-8d0a-c7fd9b732a15";

interface Sample {
  category: string;
  title: string;
  body: string;
  deep_link?: string;
}

const SAMPLES: Sample[] = [
  {
    category: "watchlist",
    title: "📈 Watchlist alert: RELIANCE +4.2%",
    body: "RELIANCE is moving sharply today. Open the app to see the chart.",
    deep_link: "/charts?symbol=RELIANCE.NS",
  },
  {
    category: "portfolio_update",
    title: "💼 Portfolio mover: TCS +5.1%",
    body: "One of your holdings (TCS) gained 5.1% today.",
    deep_link: "/portfolio",
  },
  {
    category: "sip",
    title: "🔁 SIP executed",
    body: "Your monthly SIP for NIFTYBEES of ₹5,000 has been allocated successfully.",
    deep_link: "/sip",
  },
  {
    category: "stop_loss_hit",
    title: "🛑 Stop-loss hit: INFY",
    body: "Your stop-loss order on INFY was triggered at ₹1,420.50.",
    deep_link: "/orders",
  },
  {
    category: "take_profit_hit",
    title: "🎯 Take-profit hit: HDFCBANK",
    body: "Your target order on HDFCBANK filled at ₹1,710.00.",
    deep_link: "/orders",
  },
  {
    category: "limit_filled",
    title: "✅ Limit order filled: ICICIBANK",
    body: "Your limit BUY order for 10 ICICIBANK filled at ₹1,185.25.",
    deep_link: "/orders",
  },
  {
    category: "price_alert",
    title: "🔔 Price alert: BTC crossed ₹60,00,000",
    body: "BTC just crossed your alert level of ₹60,00,000.",
    deep_link: "/charts?symbol=BTCUSDT",
  },
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const results: any[] = [];
  for (const s of SAMPLES) {
    const dedupe = `manual-sample:${s.category}:${Date.now()}`;
    const { data, error } = await admin.functions.invoke("send-push", {
      body: {
        user_ids: [TARGET_USER_ID],
        title: s.title,
        body: s.body,
        category: s.category,
        ignore_daily_cap: true,
        ignore_quiet_hours: true,
        dedupe_key: dedupe,
        data: { deep_link: s.deep_link ?? "/notifications", dedupe_key: dedupe },
      },
      headers: { Authorization: `Bearer ${SERVICE_ROLE}` },
    });
    results.push({ category: s.category, ok: !error, ...(data || {}), error: error?.message });
    // small spacing so device shows each as separate notification
    await new Promise((r) => setTimeout(r, 350));
  }

  return new Response(JSON.stringify({ sent: results.length, results }, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
