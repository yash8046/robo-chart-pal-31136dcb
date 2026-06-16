// Returns the localized pricing payload for the calling user (or for a guest
// based on IP). The frontend NEVER computes prices itself — it always asks
// this function.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { ipCountryFromHeaders } from "../_shared/regionalPricing.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    let userId: string | null = null;
    let accountCountry: string | null = null;
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (token) {
      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );
      // Use getUser for this runtime; getClaims is not available in the
      // deployed supabase-js build used by these Edge Functions.
      const { data: userData, error: userErr } = await userClient.auth.getUser(token);
      if (userErr) console.warn("get-pricing auth lookup failed", userErr.message);
      userId = userData?.user?.id ?? null;
      if (userId) {
        const { data: prof } = await admin
          .from("profiles")
          .select("account_country, user_region, display_currency, country")
          .eq("id", userId)
          .maybeSingle();
        const region = (prof?.user_region || "").toUpperCase();
        const displayCurrency = (prof?.display_currency || "").toUpperCase();

        // Web pricing follows the user's explicit app region/profile setting.
        // Older accounts may have account_country locked from IP before region
        // selection existed, so do not let that stale lock override INDIA/INR.
        if (region === "INDIA" || displayCurrency === "INR") accountCountry = "IN";
        else if (region === "GLOBAL" || displayCurrency === "USD") accountCountry = "US";
        else accountCountry = prof?.account_country?.toUpperCase() || null;

        if (!accountCountry && prof?.country && /^[A-Z]{2}$/i.test(prof.country)) {
          accountCountry = prof.country.toUpperCase();
        }
      }
    }

    const ip = ipCountryFromHeaders(req);
    let source: "account" | "billing" | "ip" | "default" = "default";
    let country = "US";
    if (accountCountry) { country = accountCountry; source = "account"; }
    else if (ip) { country = ip; source = "ip"; }


    // Verify country exists in our map; otherwise fall back to US.
    const { data: map } = await admin
      .from("country_pricing_map")
      .select("country_code, country_name, currency_code, currency_symbol, tier_code")
      .eq("country_code", country)
      .maybeSingle();
    let countryRow = map;
    let fallback = false;
    if (!countryRow) {
      fallback = true;
      const { data: usRow } = await admin
        .from("country_pricing_map")
        .select("country_code, country_name, currency_code, currency_symbol, tier_code")
        .eq("country_code", "US")
        .maybeSingle();
      countryRow = usRow;
      country = "US";
      source = "default";
    }

    const { data: prices } = await admin
      .from("plan_prices")
      .select("plan_code, billing_period, country_code, currency_code, amount, play_product_id")
      .eq("country_code", country)
      .eq("active", true);

    const symbol = countryRow?.currency_symbol || "$";
    const enriched = (prices || []).map((p) => ({
      ...p,
      amount: Number(p.amount),
      currency_symbol: symbol,
    }));

    return json({
      country: countryRow,
      prices: enriched,
      fallback,
      source,
    });
  } catch (err) {
    console.error("get-pricing error", err);
    return json({ error: err instanceof Error ? err.message : "unknown" }, 500);
  }
});
