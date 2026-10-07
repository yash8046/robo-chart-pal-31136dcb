// TEMPORARY self-test harness for idempotent broadcast delivery. Removed after verification.
// Invokes send-push in test_mode (stub sender, never contacts FCM, never writes feed rows).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const GATE = "selftest-7f3c2a91";

Deno.serve(async (req) => {
  const body = await req.json().catch(() => ({}));
  if (body?.gate !== GATE) return new Response("forbidden", { status: 403 });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const key = `selftest-${Date.now()}`;
  const alertKey = `test:crypto_movers:${key}`;
  const attempts: any[] = [];
  for (let i = 1; i <= 4; i++) {
    const { data, error } = await admin.functions.invoke("send-push", {
      body: {
        all_users: true, category: "crypto_movers", title: "TEST", body: "TEST",
        test_mode: true, test_page_size: 100, test_fail_page: 3, test_transient_every: 7,
        data: { dedupe_key: key },
      },
    });
    let d: any = data;
    if (error) { try { d = JSON.parse(await error.context?.text?.()); } catch { d = { error: String(error) }; } }
    attempts.push({ attempt: i, ...Object.fromEntries(["status", "skipped", "error", "pages", "eligible_users", "devices", "sent", "failed", "skipped_already_sent", "retried_devices", "retryable_failed", "skipped_retry_exhausted"].map((k) => [k, d?.[k]])) });
  }
  const { data: rows } = await admin.from("push_deliveries").select("device_id, status, attempt_count").eq("alert_key", alertKey);
  const byStatus: Record<string, number> = {};
  const byAttempts: Record<string, number> = {};
  for (const r of rows || []) { byStatus[r.status] = (byStatus[r.status] || 0) + 1; byAttempts[r.attempt_count] = (byAttempts[r.attempt_count] || 0) + 1; }
  const distinctDevices = new Set((rows || []).map((r: any) => r.device_id)).size;
  const { data: alert } = await admin.from("push_alerts").select("status, attempts").eq("alert_key", alertKey).maybeSingle();
  const { count: eligibleDevices } = await admin.from("device_tokens").select("id", { count: "exact", head: true });
  // Cleanup test rows (cascade deletes deliveries).
  await admin.from("push_alerts").delete().eq("alert_key", alertKey);
  const { count: left } = await admin.from("push_deliveries").select("id", { count: "exact", head: true }).eq("alert_key", alertKey);
  return new Response(JSON.stringify({ alertKey, attempts, final: { alert, delivery_rows: rows?.length, distinct_devices: distinctDevices, by_status: byStatus, by_attempt_count: byAttempts, device_tokens_total: eligibleDevices }, cleanup_remaining_rows: left }, null, 1), { headers: { "Content-Type": "application/json" } });
});
