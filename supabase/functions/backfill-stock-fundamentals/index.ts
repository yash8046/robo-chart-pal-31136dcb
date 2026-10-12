import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// Refresh fundamentals for stocks that are pending, partial, or stale (>7 days).
// Processes a small batch per invocation to stay within the function timeout.
serve(async (req) => {
  if (req.method !== "OPTIONS") {
    const deny = await rejectUntrustedJobCaller(req, corsHeaders);
    if (deny) return deny;
  }

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? "40"), 80);
    const staleDays = Number(url.searchParams.get("stale_days") ?? "7");
    const staleCutoff = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000).toISOString();

    // Pick rows that are pending OR partial OR checked too long ago.
    // Order: pending first (oldest data), then partial, then stale-valid.
    const { data: rows, error } = await supabase
      .from("watchlist_stocks")
      .select("symbol, yahoo_symbol, fundamentals_status, fundamentals_checked_at")
      .eq("is_active", true)
      .or(
        `fundamentals_status.eq.pending,fundamentals_status.eq.partial,fundamentals_checked_at.lt.${staleCutoff},fundamentals_checked_at.is.null`,
      )
      .order("fundamentals_checked_at", { ascending: true, nullsFirst: true })
      .limit(limit);

    if (error) throw error;
    if (!rows?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "nothing to backfill" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const fnUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/yahoo-finance-fundamentals`;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    let success = 0;
    let failed = 0;

    // Sequential with small delay to avoid rate-limiting upstream sources.
    for (const row of rows) {
      const symbol = row.yahoo_symbol || row.symbol;
      try {
        const res = await fetch(fnUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
          },
          body: JSON.stringify({ symbol }),
        });
        const body = await res.json().catch(() => null);
        if (res.ok && body && !body.error) success++;
        else failed++;
      } catch {
        failed++;
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    return new Response(
      JSON.stringify({ processed: rows.length, success, failed }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("Backfill error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
