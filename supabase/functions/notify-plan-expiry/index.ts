// Daily job: tells a customer when a plan that will not renew is about to end.
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { adminClient } from "../_shared/edgeGuard.ts";
import { corsHeaders } from "../_shared/http/cors.ts";
import { createPushBatcher, must, startJobRun } from "../_shared/notifications/jobRun.ts";
import { planEndedCopy, planEndingCopy } from "../_shared/notificationCopy.ts";
import { planReminders, type Entitlement } from "./planReminders.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;

  const admin = adminClient();
  const now = Date.now();
  const run = await startJobRun(admin, "notify-plan-expiry");
  try {
    const rows = must("entitlements", await admin.from("user_entitlements")
      .select("user_id, plan, source, current_period_end")
      .eq("status", "active").neq("plan", "starter")
      .gt("current_period_end", new Date(now - 86_400_000).toISOString())
      .lte("current_period_end", new Date(now + 3 * 86_400_000).toISOString())
      .limit(1000)) as Entitlement[];
    const ids = rows.map((r) => r.user_id);
    const cancelled = ids.length ? must("cancelled renewals", await admin.from("user_subscriptions")
      .select("user_id").in("user_id", ids).eq("subscription_cancel_at_cycle_end", true)) as { user_id: string }[] : [];
    const appleOff = ids.length ? must("apple renewals", await admin.from("apple_subscriptions")
      .select("user_id").in("user_id", ids).eq("auto_renew", false)) as { user_id: string }[] : [];

    const reminders = planReminders(rows, {
      cancelAtEnd: new Set(cancelled.map((r) => r.user_id)), appleOff: new Set(appleOff.map((r) => r.user_id)),
    }, now);
    const batcher = createPushBatcher(admin, run.counters, "notify-plan-expiry");
    for (const r of reminders) {
      const { title, body } = r.kind === "ending" ? planEndingCopy(r.plan, r.daysLeft) : planEndedCopy(r.plan);
      await batcher.add({
        user_ids: [r.user_id], category: "announcement", server_track: true, title, body,
        data: { type: `plan_${r.kind}`, dedupe_key: r.key, url: "/credits", deep_link: "/credits" },
      });
    }
    await batcher.flush();
    run.counters.records_examined = rows.length;
    await run.complete({ reminders: reminders.length });
    return json({ ok: true, examined: rows.length, reminders: reminders.length });
  } catch (err) {
    await run.fail(err);
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
