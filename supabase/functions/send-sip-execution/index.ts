import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  userId: string;
  symbol: string;
  amount: number;
  price: number;
  quantity: number;
  nextDate: string; // ISO date
}

function parseJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const [, payload] = token.split(".");
    if (!payload) return null;
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)));
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
      return new Response(JSON.stringify({ error: "Email service not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const auth = req.headers.get("Authorization") || "";
    const claims = auth.startsWith("Bearer ") ? parseJwtClaims(auth.slice(7)) : null;
    if (claims?.role !== "service_role") {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { userId, symbol, amount, price, quantity, nextDate } = (await req.json()) as Payload;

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
    const fmtAmount = `Rs ${Number(amount).toLocaleString("en-IN")}`;
    const fmtPrice = `Rs ${Number(price).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    const fmtQty = Number(quantity).toFixed(6);
    const today = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    const next = new Date(nextDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

    const html = `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {
    .bg-page { background:#0b0f1a !important; }
    .bg-card { background:#111827 !important; border-color:#1f2937 !important; }
    .text-primary { color:#f1f5f9 !important; }
    .text-muted { color:#94a3b8 !important; }
    .text-faint { color:#64748b !important; }
    .border-soft { border-color:#1f2937 !important; }
    .row-divider { border-color:#1f2937 !important; }
  }
</style>
</head><body class="bg-page" style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1a1f2e;">
  <table width="100%" cellpadding="0" cellspacing="0" class="bg-card" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">
    <tr><td style="padding:28px;">
      <p class="text-muted" style="margin:0 0 16px;font-size:14px;color:#6b7280;">Algo Insight</p>
      <h1 class="text-primary" style="margin:0 0 18px;font-size:20px;font-weight:600;color:#1a1f2e;">SIP executed</h1>
      <p class="text-primary" style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#1a1f2e;">Hi ${userName},</p>
      <p class="text-primary" style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#1a1f2e;">Your monthly SIP was processed successfully.</p>
      <table width="100%" cellpadding="0" cellspacing="0" class="border-soft" style="border:1px solid #e5e7eb;border-radius:8px;margin-bottom:22px;">
        <tr><td class="row-divider" style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span class="text-muted" style="color:#6b7280;">Asset</span><span class="text-primary" style="float:right;font-weight:600;color:#1a1f2e;">${symbol}</span></td></tr>
        <tr><td class="row-divider" style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span class="text-muted" style="color:#6b7280;">Amount deducted</span><span class="text-primary" style="float:right;font-weight:600;color:#1a1f2e;">${fmtAmount}</span></td></tr>
        <tr><td class="row-divider" style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span class="text-muted" style="color:#6b7280;">Unit price</span><span class="text-primary" style="float:right;font-weight:600;color:#1a1f2e;">${fmtPrice}</span></td></tr>
        <tr><td class="row-divider" style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span class="text-muted" style="color:#6b7280;">Quantity</span><span class="text-primary" style="float:right;font-weight:600;color:#1a1f2e;">${fmtQty}</span></td></tr>
        <tr><td class="row-divider" style="padding:14px 16px;border-bottom:1px solid #f1f3f5;font-size:13px;"><span class="text-muted" style="color:#6b7280;">Execution date</span><span class="text-primary" style="float:right;font-weight:600;color:#1a1f2e;">${today}</span></td></tr>
        <tr><td style="padding:14px 16px;font-size:13px;"><span class="text-muted" style="color:#6b7280;">Next scheduled</span><span class="text-primary" style="float:right;font-weight:600;color:#1a1f2e;">${next}</span></td></tr>
      </table>
      <p class="text-faint" style="margin:24px 0 0;font-size:11px;color:#9ca3af;line-height:1.5;">Educational paper-trading simulation. Not investment advice.</p>
    </td></tr>
  </table>
</body></html>`;

    const FROM = Deno.env.get("RESEND_FROM_ADDRESS") || "AlgoInsight <alerts@algoinsight.in>";

    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({
        from: FROM,
        to: [profile.email],
        subject: "SIP executed",
        html,
      }),
    });
    const result = await resp.json();
    if (!resp.ok) {
      console.warn("[send-sip-execution] Resend rejected (soft-fail):", result?.message || result);
      return new Response(
        JSON.stringify({ success: false, skipped: true, reason: result?.message || "Resend rejected" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ success: true, id: result.id }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("send-sip-execution error:", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
