// TEMPORARY DIAGNOSTIC — remove after client_email is confirmed.
// Logs ONLY the service-account client_email and project_id from
// GOOGLE_PLAY_SERVICE_ACCOUNT_JSON. Never logs the private key or any other field.
import { corsHeaders } from "../_shared/google-play-payments.ts";

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const raw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!raw) {
    const msg = "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not set";
    console.error("[diag-play-sa-email]", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let clientEmail: string | null = null;
  let projectId: string | null = null;
  let privateKeyPresent = false;
  let privateKeyFingerprint: string | null = null;

  try {
    const sa = JSON.parse(raw);
    clientEmail = typeof sa.client_email === "string" ? sa.client_email : null;
    projectId = typeof sa.project_id === "string" ? sa.project_id : null;
    privateKeyPresent = typeof sa.private_key === "string" && sa.private_key.length > 0;
    // Non-reversible fingerprint: length + first/last 4 chars of the header line only.
    if (privateKeyPresent) {
      const pk: string = sa.private_key;
      privateKeyFingerprint = `len=${pk.length}`;
    }
  } catch (err) {
    const msg = `Failed to parse GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: ${err instanceof Error ? err.message : String(err)}`;
    console.error("[diag-play-sa-email]", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  console.log("[diag-play-sa-email] client_email:", clientEmail);
  console.log("[diag-play-sa-email] project_id:", projectId);
  console.log("[diag-play-sa-email] private_key_present:", privateKeyPresent, privateKeyFingerprint);

  return new Response(
    JSON.stringify({
      ok: true,
      client_email: clientEmail,
      project_id: projectId,
      private_key_present: privateKeyPresent,
      private_key_fingerprint: privateKeyFingerprint,
      package_name_targeted: "com.algo.insight",
      note: "Grant this client_email access to com.algo.insight in Play Console → Users and permissions.",
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
