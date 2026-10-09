import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { topMoversCopy, topMoversClosingHint } from "../_shared/notificationCopy.ts";
import { isTradingDay } from "../_shared/tradingCalendar.ts";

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

async function fetchTopMovers(market: "IN" | "US", type: "gainers" | "losers"): Promise<Mover[]> {
  try {
    const url = `${SUPABASE_URL}/functions/v1/market-movers`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "apikey": Deno.env.get("SUPABASE_ANON_KEY") || "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ market, count: 3 }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = data?.[type] || [];
    return list.slice(0, 3).map((g: any) => ({
      symbol: g.symbol || g.ticker,
      name: g.name || g.symbol,
      change: g.change ?? g.changePercent ?? g.change_percent ?? 0,
      price: g.price ?? 0,
    }));
  } catch {
    return [];
  }
}

function formatMoversList(movers: Mover[], currency: string, type: "gainers" | "losers"): string {
  const sign = type === "gainers" ? "+" : "";
  return movers
    .map((g, i) => `${i + 1}. ${g.name} ${currency}${g.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })} (${sign}${g.change.toFixed(2)}%)`)
    .join("\n");
}

/** IST hour → what to send for Indian market (Mon-Fri 10am-4pm) */
const INDIAN_SCHEDULE: Record<number, "gainers" | "losers"> = {
  10: "gainers",
  11: "losers",
  12: "gainers",
  13: "losers",
  14: "gainers",
  15: "gainers", // closing hour — special message added
  16: "gainers", // after close summary (optional if market still in session)
};

/** IST hour → what to send for US market (IST 8pm-12am) */
const US_SCHEDULE: Record<number, "gainers" | "losers"> = {
  20: "gainers",
  21: "losers",
  22: "gainers",
  23: "losers",
  0: "losers",
};

function getISTNow(): { hour: number; day: number } {
  // F-14: parse IST parts directly via formatToParts — locale-stable,
  // does not depend on Deno's en-US date-string format.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value])) as Record<string, string>;
  const hour = Number(map.hour) % 24;
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = wdMap[map.weekday] ?? 0;
  return { hour, day };
}

function getClosingBellSuffix(region: "IN" | "US", istHour: number): string {
  if (region === "IN") {
    // Indian market closes at 3:30 PM IST
    if (istHour === 14) return "\n\n⏰ Market closes in ~1.5 hours — trade now!";
    if (istHour === 15) return "\n\n🔔 Closing Bell! Market closes in 30 mins!";
  }
  if (region === "US") {
    // US market closes at ~1:30 AM IST (4 PM ET) — but for user context 11 PM IST ≈ closing
    if (istHour === 21) return "\n\n⏰ US market closes in ~4 hours";
    if (istHour === 22) return "\n\n⏰ US market closes in ~3 hours — trade now!";
    if (istHour === 23) return "\n\n🔔 US Closing Bell approaching! ~2 hours left";
  }
  return "";
}

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  let body: any = {};
  try { body = await req.json(); } catch {}

  const { hour: istHour, day: istDay } = getISTNow();
  const isWeekday = istDay >= 1 && istDay <= 5;

  // If called with explicit region/type, use those (manual trigger)
  // Otherwise auto-determine from schedule
  const manualRegion = body.region as "IN" | "US" | undefined;
  const manualType = body.type as "gainers" | "losers" | undefined;

  const tasks: { region: "IN" | "US"; type: "gainers" | "losers" }[] = [];

  if (manualRegion && manualType) {
    tasks.push({ region: manualRegion, type: manualType });
  } else {
    // Auto-schedule based on IST hour
    if (isWeekday && INDIAN_SCHEDULE[istHour]) {
      tasks.push({ region: "IN", type: INDIAN_SCHEDULE[istHour] });
    }
    // US market is open Mon–Fri ET (9:30am–4pm ET ≈ IST 8pm–1:30am next day).
    // Valid IST windows: Mon–Fri 20–23 (US Mon–Fri session) OR Tue–Sat 00 (carry-over to next IST day).
    const isUSSessionEvening = istHour >= 20 && istHour <= 23 && istDay >= 1 && istDay <= 5;
    const isUSSessionMidnight = istHour === 0 && istDay >= 2 && istDay <= 6;
    if (US_SCHEDULE[istHour] !== undefined && (isUSSessionEvening || isUSSessionMidnight)) {
      tasks.push({ region: "US", type: US_SCHEDULE[istHour] });
    }
  }

  // Drop tasks for any exchange that's on holiday today (weekend already
  // filtered above). Prevents top-gainers blasts on NSE/NYSE holidays.
  const filteredTasks = tasks.filter((t) => {
    if (manualRegion && manualType) return true; // honour manual override
    return isTradingDay(Date.now(), t.region);
  });
  if (filteredTasks.length !== tasks.length) {
    console.log("[top-gainers] dropped closed-market tasks", {
      kept: filteredTasks.map((t) => t.region),
      dropped: tasks.filter((t) => !filteredTasks.includes(t)).map((t) => t.region),
    });
  }
  tasks.length = 0;
  tasks.push(...filteredTasks);


  if (tasks.length === 0) {
    return new Response(JSON.stringify({
      message: "No scheduled notifications for this hour",
      istHour,
      istDay,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const results: any[] = [];

  for (const task of tasks) {
    try {
      const movers = await fetchTopMovers(task.region, task.type);
      if (movers.length === 0) {
        results.push({ region: task.region, type: task.type, status: "no_data" });
        continue;
      }

      const market = task.region === "IN" ? "Indian" : "US";
      const closingHint = topMoversClosingHint(task.region, istHour);
      const { title, body: bodyText } = topMoversCopy(task.region, task.type, movers, closingHint);

      // Pick the standout mover for deep link:
      // - Gainers: highest % change (most profitable)
      // - Losers: most negative % change (worst performer)
      const sorted = [...movers].sort((a, b) =>
        task.type === "gainers" ? b.change - a.change : a.change - b.change
      );
      const star = sorted[0];
      const deepLink = star?.symbol ? `/stock/${encodeURIComponent(star.symbol)}` : undefined;
      const ctaLabel = `Tap to view ${star.name} analysis`;


      const { data: pushResult, error } = await supabase.functions.invoke("send-push", {
        body: {
          all_users: true,
          title,
          body: bodyText,
          // P0 fix: use the specific category so per-feature opt-out works
          // (was "market_insight" — bucketed with unrelated insights).
          category: task.type === "gainers" ? "top_gainers" : "top_losers",
          phase: `top_${task.type}_${task.region.toLowerCase()}`,
          market_region: task.region,
          data: {
            type: `top_${task.type}`,
            region: task.region,
            url: deepLink,
            deep_link: deepLink,
            cta: ctaLabel,
            dedupe_key: `top_${task.type}:${task.region}:${new Date().toISOString().slice(0, 13)}`,
          },
        },
      });

      results.push({
        region: task.region,
        type: task.type,
        status: "sent",
        movers: movers.length,
        pushResult,
        error: error?.message,
      });
    } catch (err) {
      console.error(`notify error for ${task.region}/${task.type}:`, err);
      results.push({ region: task.region, type: task.type, status: "error", error: String(err) });
    }
  }

  return new Response(JSON.stringify({
    message: "Notification run complete",
    istHour,
    tasks: results,
  }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
