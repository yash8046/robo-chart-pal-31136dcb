import { createClient } from "npm:@supabase/supabase-js@2";
import { sendTemplateViaResend } from "../_shared/resendEmail.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  userId: string;
  symbol: string;
  amount: number;
  reason: string;
  planId?: string;
  cycleDate?: string;
  reasonCode?: string;
}

function parseJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const [, payload] = token.split(".");
    if (!payload) return null;
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)));
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization") || "";
    const claims = auth.startsWith("Bearer ") ? parseJwtClaims(auth.slice(7)) : null;
    if (claims?.role !== "service_role") {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { userId, symbol, amount, reason, planId, cycleDate, reasonCode } = (await req.json()) as Payload;
    const UUID = /^[0-9a-f-]{36}$/i;
    if (!UUID.test(String(userId)) || typeof symbol !== "string" || !symbol || symbol.length > 40
      || !Number.isFinite(Number(amount)) || typeof reason !== "string" || reason.length > 300
      || (planId !== undefined && !UUID.test(String(planId)))
      || (cycleDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(cycleDate)))) {
      return new Response(JSON.stringify({ error: "Invalid payload" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // One logical failure email per SIP plan, cycle and failure kind. Retries
    // of the same cycle reuse this key, so they never send a second email.
    const idempotencyKey = planId && cycleDate
      ? `sip-failure:${planId}:${cycleDate}:${reasonCode || "failed"}`
      : `sip-fail-${userId}-${symbol}-${new Date().toISOString().slice(0, 10)}`;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: profile } = await supabase
      .from("profiles").select("email, full_name").eq("id", userId).maybeSingle();
    if (!profile?.email) {
      return new Response(JSON.stringify({ error: "User has no email" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userName = profile.full_name || profile.email.split("@")[0];

    // Delivered through the project's Resend account.
    const sent = await sendTemplateViaResend(supabase, {
      templateName: "sip-failure",
      to: profile.email,
      idempotencyKey,
      data: { userName, symbol, amount, reason },
    });
    if (!sent.ok) {
      console.warn("[send-sip-failure] send failed (soft):", sent.skipped || sent.error);
      return new Response(
        JSON.stringify({ success: false, skipped: true, reason: sent.skipped || sent.error }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const data = { provider: "resend" };

    return new Response(JSON.stringify({ success: true, ...data }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("send-sip-failure error:", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
