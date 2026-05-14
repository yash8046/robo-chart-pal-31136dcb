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

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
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

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: banned } = await admin.rpc("is_user_banned", { _user_id: user.id });
    if (banned === true) {
      return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), {
        status: 403,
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

    const userName = escapeHtml(profile?.full_name || user.email.split("@")[0]);
    const assetSymbol = escapeHtml(symbol.toUpperCase());
    const formattedAmount = `₹${Number(amount).toLocaleString("en-IN")}`;
    // startDate arrives as YYYY-MM-DD. Format it directly to avoid UTC→IST timezone shift.
    const formattedDate = (() => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate);
      if (!m) return startDate;
      const [, y, mo, d] = m;
      const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      return `${parseInt(d, 10)} ${monthNames[parseInt(mo, 10) - 1]} ${y}`;
    })();

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>SIP Created</title>
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {
    .bg-page { background:#0b0f1a !important; }
    .bg-card { background:#111827 !important; box-shadow:0 8px 32px rgba(0,0,0,0.5) !important; }
    .bg-highlight { background:#0e2a33 !important; border-color:#155e75 !important; }
    .text-primary { color:#f1f5f9 !important; }
    .text-muted { color:#94a3b8 !important; }
    .text-accent { color:#67e8f9 !important; }
    .text-accent-strong { color:#cffafe !important; }
    .border-soft { border-color:#1f2937 !important; }
    .text-faint { color:#64748b !important; }
  }
  /* Gmail dark-mode hint */
  u + .body .gmail-fix { display:none; }
</style>
</head>
<body class="body bg-page" style="margin:0;padding:0;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" class="bg-page" style="background:#f4f6fa;padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" class="bg-card" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,0.06);">
        <tr><td style="background:linear-gradient(135deg,#0891b2 0%,#06b6d4 100%);padding:36px 32px;text-align:center;">
          <div style="color:#ffffff;font-size:13px;font-weight:600;letter-spacing:2px;text-transform:uppercase;opacity:0.9;">Algo Insight</div>
          <h1 style="margin:12px 0 0;color:#ffffff;font-size:24px;font-weight:700;">SIP Created Successfully 🚀</h1>
        </td></tr>
        <tr><td style="padding:36px 32px 16px;">
          <p class="text-primary" style="margin:0 0 24px;color:#1a1f2e;font-size:16px;line-height:1.6;">Hi <strong>${userName}</strong>,</p>
          <p class="text-muted" style="margin:0 0 28px;color:#55606e;font-size:15px;line-height:1.6;">Your Systematic Investment Plan has been set up. Here are your details:</p>
          <table width="100%" cellpadding="0" cellspacing="0" class="bg-highlight" style="background:linear-gradient(135deg,#ecfeff 0%,#f0fdfa 100%);border:1px solid #a5f3fc;border-radius:16px;padding:24px;margin-bottom:24px;">
            <tr><td>
              <div class="text-accent" style="color:#0e7490;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:6px;">Investment</div>
              <div class="text-accent-strong" style="color:#0c4a6e;font-size:32px;font-weight:800;letter-spacing:-0.5px;">${formattedAmount}<span class="text-accent" style="font-size:14px;font-weight:500;color:#0e7490;"> /month</span></div>
              <div style="height:1px;background:#a5f3fc;margin:18px 0;"></div>
              <div class="text-accent" style="color:#0e7490;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:6px;">Asset</div>
              <div class="text-accent-strong" style="color:#0c4a6e;font-size:22px;font-weight:700;">${assetSymbol}</div>
            </td></tr>
          </table>
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
            <tr><td class="border-soft" style="padding:12px 0;border-bottom:1px solid #eef0f4;">
              <span class="text-muted" style="color:#8a94a6;font-size:13px;">Start Date</span>
              <span class="text-primary" style="float:right;color:#1a1f2e;font-size:14px;font-weight:600;">${formattedDate}</span>
            </td></tr>
          </table>
          <p class="text-muted" style="margin:0 0 8px;color:#55606e;font-size:14px;line-height:1.6;">You can manage, pause, or stop this SIP anytime from your dashboard.</p>
        </td></tr>
        <tr><td style="padding:0 32px 36px;text-align:center;">
          <p class="text-faint" style="margin:24px 0 0;color:#9ca3af;font-size:11px;line-height:1.5;">This is a paper-trading simulation for educational purposes only.<br/>Not investment advice. SEBI/SEC compliant non-advisory tool.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    const FROM_ADDRESS = Deno.env.get("RESEND_FROM_ADDRESS") || "AlgoInsight <alerts@algoinsight.in>";

    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: FROM_ADDRESS,
        to: [user.email],
        subject: "SIP Created Successfully",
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
