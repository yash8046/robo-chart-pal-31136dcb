import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface SipEmailPayload {
  symbol: string;
  amount: number;
  startDate: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
      console.error("RESEND_API_KEY not configured");
      return new Response(JSON.stringify({ error: "Email service not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) {
      return new Response(JSON.stringify({ error: "User not found" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = (await req.json()) as SipEmailPayload;
    const { symbol, amount, startDate } = body;

    if (!symbol || !amount || !startDate) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Get profile for name
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();

    const userName = profile?.full_name || user.email.split("@")[0];
    const formattedAmount = `₹${Number(amount).toLocaleString("en-IN")}`;
    const formattedDate = new Date(startDate).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1a1f2e;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">
    <tr><td style="padding:28px;">
      <p style="margin:0 0 16px;font-size:14px;color:#6b7280;">Algo Insight</p>
      <h1 style="margin:0 0 18px;font-size:20px;font-weight:600;">SIP created successfully</h1>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;">Hi ${userName},</p>
      <p style="margin:0 0 22px;font-size:14px;line-height:1.6;">Your Systematic Investment Plan has been set up. Below are the details.</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:8px;margin-bottom:22px;">
        <tr><td style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span style="color:#6b7280;">Asset</span><span style="float:right;font-weight:600;">${symbol}</span></td></tr>
        <tr><td style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span style="color:#6b7280;">Monthly amount</span><span style="float:right;font-weight:600;">${formattedAmount}</span></td></tr>
        <tr><td style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span style="color:#6b7280;">Frequency</span><span style="float:right;font-weight:600;">Monthly</span></td></tr>
        <tr><td style="padding:14px 16px;font-size:13px;"><span style="color:#6b7280;">Start date</span><span style="float:right;font-weight:600;">${formattedDate}</span></td></tr>
      </table>
      <p style="margin:0 0 8px;font-size:13px;color:#6b7280;line-height:1.6;">Auto-execution runs at 09:00 AM IST on the same day each month. You can pause or stop the SIP anytime from your dashboard.</p>
      <p style="margin:24px 0 0;font-size:11px;color:#9ca3af;line-height:1.5;">Educational paper-trading simulation. Not investment advice.</p>
    </td></tr>
  </table>
</body></html>`;

    const RAW_FROM = Deno.env.get("RESEND_FROM_ADDRESS") || "";
    // Must look like "email@domain" or "Name <email@domain>"
    const FROM_VALID = /^[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+$|^.+<[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+>$/.test(RAW_FROM.trim());
    const FROM_ADDRESS = FROM_VALID ? RAW_FROM.trim() : "Algo Insight <noreply@algoinsight.in>";
    if (!FROM_VALID) {
      console.error("[send-sip-confirmation] RESEND_FROM_ADDRESS is invalid, using fallback. Got:", RAW_FROM.slice(0, 8) + "…");
    }

    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: FROM_ADDRESS,
        to: [user.email],
        subject: "SIP created successfully",
        html,
      }),
    });

    const result = await resp.json();
    if (!resp.ok) {
      // Soft-fail: never break the SIP flow because of email delivery.
      // Most common cause: Resend domain not verified → only owner inbox allowed.
      console.warn("[send-sip-confirmation] Resend rejected (soft-fail):", result?.message || result);
      return new Response(
        JSON.stringify({ success: false, skipped: true, reason: result?.message || "Resend rejected" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ success: true, id: result.id }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("send-sip-confirmation error:", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
