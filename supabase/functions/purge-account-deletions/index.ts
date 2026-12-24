// Daily job: permanently deletes accounts whose 30-day deletion window has
// ended. Signing back in cancels a request, so those rows are never "pending".
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { deleteAccount } from "../_shared/accountDeletion.ts";
import * as razorpay from "../_shared/payments/razorpay.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: due, error } = await admin
    .from("account_deletion_requests")
    .select("id, user_id")
    .eq("status", "pending")
    .lte("scheduled_purge_at", new Date().toISOString())
    .limit(200);
  if (error) {
    console.error("purge-account-deletions lookup failed", error.message);
    return json({ error: "Could not read the deletion requests" }, 500);
  }

  let failed = 0;
  for (const row of due ?? []) {
    try {
      await deleteAccount(admin, row.user_id, razorpay);
      // The request row is removed together with the account, so the audit log
      // is what shows that the deletion ran.
      const { error: auditError } = await admin.from("admin_audit_logs").insert({
        actor_id: null, action: "user.purge", target_type: "user", target_id: row.user_id, metadata: { request_id: row.id },
      });
      if (auditError) console.error("purge audit entry failed", row.user_id, auditError.message);
    } catch (err) {
      failed++;
      console.error("purge failed, will retry tomorrow", row.user_id, err instanceof Error ? err.message : String(err));
    }
  }
  return json({ ok: failed === 0, considered: due?.length ?? 0, failed }, failed ? 500 : 200);
});
