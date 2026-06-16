// Persists the account country on first login (immutable thereafter), and
// records every detection event for abuse review.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { ipCountryFromHeaders } from "../_shared/regionalPricing.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function ipApiFallback(): Promise<string | null> {
  try {
    const r = await fetch("https://ipapi.co/country/", { signal: AbortSignal.timeout(2500) });
    const t = (await r.text()).trim().toUpperCase();
    return /^[A-Z]{2}$/.test(t) ? t : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Try to resolve user, but don't fail the request if the token is
    // missing/invalid — guest sessions still need a country for pricing.
    let userId: string | null = null;
    if (token) {
      try {
        const userClient = createClient(
          Deno.env.get("SUPABASE_URL")!,
          Deno.env.get("SUPABASE_ANON_KEY")!,
          { global: { headers: { Authorization: authHeader } } },
        );
        const { data: userData, error: userErr } = await userClient.auth.getUser(token);
        if (!userErr && userData?.user?.id) userId = userData.user.id;
      } catch (e) {
        console.warn("detect-country auth lookup failed", (e as Error)?.message);
      }
    }


    const body = await req.json().catch(() => ({}));
    const billingCountry: string | null =
      (typeof body?.billing_country === "string" && /^[A-Z]{2}$/i.test(body.billing_country))
        ? body.billing_country.toUpperCase() : null;

    let ipCountry = ipCountryFromHeaders(req);
    if (!ipCountry) ipCountry = await ipApiFallback();

    // Guest / unauth path — return IP-derived country only, no DB writes.
    if (!userId) {
      const guess = (billingCountry || ipCountry || "US").toUpperCase();
      return json({
        account_country: guess,
        billing_country: billingCountry,
        ip_country: ipCountry,
        locked: false,
        mismatch: false,
        guest: true,
      });
    }

    // Load profile.
    const { data: prof } = await admin
      .from("profiles")
      .select("id, account_country")
      .eq("id", userId)
      .maybeSingle();

    let accountCountry = prof?.account_country?.toUpperCase() || null;
    let locked = !!accountCountry;

    // Lock the account country on first detection (prefers billing > IP).
    if (!accountCountry) {
      const initial = billingCountry || ipCountry || "US";
      // Validate against country map.
      const { data: known } = await admin
        .from("country_pricing_map")
        .select("country_code")
        .eq("country_code", initial)
        .maybeSingle();
      const final = known?.country_code || "US";

      await admin.from("profiles").upsert({
        id: userId,
        account_country: final,
        account_country_locked_at: new Date().toISOString(),
        billing_country: billingCountry,
        last_ip_country: ipCountry,
      }, { onConflict: "id" });
      accountCountry = final;
      locked = true;
    } else {
      // Update billing/IP signals only (account_country is locked).
      await admin.from("profiles").update({
        billing_country: billingCountry ?? undefined,
        last_ip_country: ipCountry ?? undefined,
      }).eq("id", userId);
    }

    // Compute mismatch.
    const mismatch = [billingCountry, ipCountry].filter(Boolean).some((c) => c !== accountCountry);

    await admin.from("pricing_country_audit").insert({
      user_id: userId,
      account_country: accountCountry,
      billing_country: billingCountry,
      payment_country: null,
      ip_country: ipCountry,
      resolved_country: accountCountry,
      mismatch,
      source: "detect-country",
    });

    return json({
      account_country: accountCountry,
      billing_country: billingCountry,
      ip_country: ipCountry,
      locked,
      mismatch,
    });
  } catch (err) {
    console.error("detect-country error", err);
    return json({ error: err instanceof Error ? err.message : "unknown" }, 500);
  }
});
