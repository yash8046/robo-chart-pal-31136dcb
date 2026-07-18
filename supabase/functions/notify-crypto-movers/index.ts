// Crypto top gainers/losers notifications using Binance public 24h ticker API.
// Cron-driven: alternates gainers/losers per call. Crypto trades 24/7, so this
// is intentionally scheduled in "dormant" hours when stock markets are closed.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getBinanceBase } from "../_shared/apiSettings.ts";
import { cryptoMoversCopy } from "../_shared/notificationCopy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface Mover {
  symbol: string;   // BTCUSDT
  base: string;     // BTC
  price: number;    // USD
  change: number;   // % 24h
}

// Major coins only — avoids spam from low-cap pumps/dumps.
const ALLOWED_BASES = new Set([
  "BTC","ETH","BNB","SOL","XRP","ADA","DOGE","TRX","TON","AVAX",
  "LINK","DOT","MATIC","SHIB","LTC","BCH","NEAR","UNI","ATOM","ICP",
  "APT","ARB","OP","FIL","HBAR","INJ","SUI","SEI","TIA","RNDR",
  "PEPE","WIF","BONK","FLOKI","JUP","PYTH","ORDI",
]);

async function fetchBinance24h(): Promise<Mover[]> {
  const res = await fetch(`${await getBinanceBase()}/api/v3/ticker/24hr`);
  if (!res.ok) throw new Error(`binance ${res.status}`);
  const data = await res.json();
  const movers: Mover[] = [];
  for (const t of data) {
    const sym = String(t.symbol || "");
    if (!sym.endsWith("USDT")) continue;
    const base = sym.slice(0, -4);
    if (!ALLOWED_BASES.has(base)) continue;
    const price = parseFloat(t.lastPrice);
    const change = parseFloat(t.priceChangePercent);
    if (!isFinite(price) || !isFinite(change)) continue;
    movers.push({ symbol: sym, base, price, change });
  }
  return movers;
}

function formatList(movers: Mover[], type: "gainers" | "losers"): string {
  const sign = type === "gainers" ? "+" : "";
  return movers
    .map((m, i) => {
      const p = m.price >= 1
        ? m.price.toLocaleString("en-US", { maximumFractionDigits: 2 })
        : m.price.toPrecision(4);
      return `${i + 1}. ${m.base} $${p} (${sign}${m.change.toFixed(2)}%)`;
    })
    .join("\n");
}

function getISTNow(): { hour: number; day: number } {
  // F-14: locale-stable IST parts.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value])) as Record<string, string>;
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { hour: Number(map.hour) % 24, day: wdMap[map.weekday] ?? 0 };
}

/**
 * Schedule (IST):
 *  - Weekdays (Mon–Fri):  16, 17, 18, 19  (4pm–7pm, hourly)  → dormant for IN, US not open yet
 *  - Weekends (Sat–Sun):  9, 11, 13, 15, 17, 19, 21          (9am–10pm, every 2h)
 * Returns "gainers" | "losers" alternating by hour, or null if not scheduled.
 */
function scheduledType(istHour: number, istDay: number): "gainers" | "losers" | null {
  const isWeekend = istDay === 0 || istDay === 6;
  const weekdayHours = [16, 17, 18, 19];
  const weekendHours = [9, 11, 13, 15, 17, 19, 21];

  if (!isWeekend && weekdayHours.includes(istHour)) {
    return istHour % 2 === 0 ? "gainers" : "losers";
  }
  if (isWeekend && weekendHours.includes(istHour)) {
    return istHour % 4 === 1 ? "losers" : "gainers";
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  let body: any = {};
  try { body = await req.json(); } catch {}

  const { hour: istHour, day: istDay } = getISTNow();
  const manualType = body.type as "gainers" | "losers" | undefined;
  const type = manualType ?? scheduledType(istHour, istDay);

  if (!type) {
    return new Response(JSON.stringify({
      message: "No crypto notification scheduled for this hour",
      istHour, istDay,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  try {
    const all = await fetchBinance24h();
    all.sort((a, b) => type === "gainers" ? b.change - a.change : a.change - b.change);
    const top = all.slice(0, 3);
    if (top.length === 0) {
      return new Response(JSON.stringify({ status: "no_data" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { title, body: bodyText } = cryptoMoversCopy(type, top.map(t => ({ base: t.base, change: t.change })));


    // Standout = best gainer or worst loser (top[0] after sort)
    const star = top[0];
    const deepLink = star ? `/crypto/${encodeURIComponent(star.symbol)}` : undefined;
    const ctaLabel = `Tap to view ${star?.base ?? ''} analysis`;

    const { data: pushResult, error } = await supabase.functions.invoke("send-push", {
      body: {
        all_users: true,
        title,
        body: bodyText,
        // P0 fix: use the specific category so users can opt out of crypto
        // movers without disabling all market insights.
        category: "crypto_movers",
        phase: `crypto_${type}`,
        data: {
          type: `crypto_${type}`,
          url: deepLink,
          deep_link: deepLink,
          cta: ctaLabel,
          dedupe_key: `crypto_${type}:${new Date().toISOString().slice(0, 13)}`,
        },
      },
    });

    return new Response(JSON.stringify({
      status: "sent", type, count: top.length, top, pushResult, error: error?.message,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("notify-crypto-movers error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
