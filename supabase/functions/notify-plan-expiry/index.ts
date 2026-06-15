import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { planExpiringCopy, planExpiredCopy } from "../_shared/notificationCopy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    const now = new Date();
    const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const in1Day = new Date(now.getTime() + 1 * 24 * 60 * 60 * 1000).toISOString();

    // Find entitlements expiring within 3 days
    const { data: expiring, error } = await supabase
      .from("user_entitlements")
      .select("user_id, plan, current_period_end, status")
      .eq("status", "active")
      .neq("plan", "starter")
      .lte("current_period_end", in3Days)
      .gt("current_period_end", now.toISOString());

    if (error) throw error;
    if (!expiring?.length) {
      return new Response(JSON.stringify({ message: "No expiring plans", count: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let sent = 0;
    for (const ent of expiring) {
      const expiryDate = new Date(ent.current_period_end);
      const hoursLeft = Math.round((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60));
      const daysLeft = Math.ceil(hoursLeft / 24);

      const isUrgent = expiryDate.getTime() <= new Date(in1Day).getTime();
      const emoji = isUrgent ? "🚨" : "⏰";
      const timeText = daysLeft <= 1 ? `${hoursLeft} hours` : `${daysLeft} days`;
      const planName = ent.plan.charAt(0).toUpperCase() + ent.plan.slice(1);

      const title = `${emoji} ${planName} Plan Expiring`;
      const body = isUrgent
        ? `Your ${planName} plan expires in ${timeText}! Renew now to keep your premium features.`
        : `Your ${planName} plan expires in ${timeText}. Renew to continue enjoying premium features.`;

      try {
        await supabase.functions.invoke("send-push", {
          body: {
            user_ids: [ent.user_id],
            title,
            body,
            category: "announcement",
            ignore_daily_cap: true,
            data: {
              type: "plan_expiry",
              plan: ent.plan,
              expires_at: ent.current_period_end,
              dedupe_key: `plan_expiry:${ent.user_id}:${expiryDate.toISOString().slice(0, 10)}`,
            },
          },
        });
        sent++;
      } catch (e) {
        console.error(`Plan expiry push failed for ${ent.user_id}:`, e);
      }
    }

    // Also check for already expired plans (expired in last 24h) to notify
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const { data: justExpired } = await supabase
      .from("user_entitlements")
      .select("user_id, plan, current_period_end")
      .eq("status", "active")
      .neq("plan", "starter")
      .lte("current_period_end", now.toISOString())
      .gt("current_period_end", yesterday);

    for (const ent of justExpired || []) {
      try {
        const planName = ent.plan.charAt(0).toUpperCase() + ent.plan.slice(1);
        await supabase.functions.invoke("send-push", {
          body: {
            user_ids: [ent.user_id],
            title: `❌ ${planName} Plan Expired`,
            body: `Your ${planName} plan has expired. Renew now to restore premium features.`,
            category: "announcement",
            ignore_daily_cap: true,
            data: {
              type: "plan_expired",
              plan: ent.plan,
              dedupe_key: `plan_expired:${ent.user_id}:${now.toISOString().slice(0, 10)}`,
            },
          },
        });
        sent++;
      } catch (e) {
        console.error(`Expired plan push failed for ${ent.user_id}:`, e);
      }
    }

    return new Response(JSON.stringify({
      message: "Plan expiry notifications sent",
      expiring: expiring.length,
      justExpired: justExpired?.length || 0,
      sent,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("notify-plan-expiry error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
