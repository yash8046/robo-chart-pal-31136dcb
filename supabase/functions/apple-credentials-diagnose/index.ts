// TEMPORARY diagnostic (scheduler/service-role only). Reports only the SHAPE of
// the Apple credentials and the HTTP status Apple returns — never their values.
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { getAppleApiToken } from "../_shared/apple-payments.ts";

const H = { "Content-Type": "application/json" };

Deno.serve(async (req) => {
  const denied = await rejectUntrustedJobCaller(req, H);
  if (denied) return denied;
  const issuer = Deno.env.get("APPLE_ISSUER_ID") ?? "";
  const keyId = Deno.env.get("APPLE_KEY_ID") ?? "";
  const pk = Deno.env.get("APPLE_PRIVATE_KEY") ?? "";
  const bid = Deno.env.get("APPLE_BUNDLE_ID") ?? "";
  const shape = {
    issuer_is_uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(issuer.trim()),
    issuer_has_whitespace: issuer !== issuer.trim(),
    issuer_len: issuer.length,
    key_id_len: keyId.length,
    key_id_alnum10: /^[A-Z0-9]{10}$/.test(keyId.trim()),
    key_id_has_whitespace: keyId !== keyId.trim(),
    pk_has_begin_private_key: pk.includes("-----BEGIN PRIVATE KEY-----"),
    pk_has_real_newlines: pk.includes("\n"),
    pk_has_literal_backslash_n: pk.includes("\\n"),
    pk_len: pk.length,
    bundle_id_matches: bid.trim() === "com.algo.insight",
    bundle_id_has_whitespace: bid !== bid.trim(),
  };
  let tokenError: string | null = null;
  let token = "";
  try { token = await getAppleApiToken(); } catch (e) { tokenError = String((e as Error).message ?? e); }
  const { transactionId } = await req.json().catch(() => ({}));
  const results: Record<string, unknown> = {};
  if (token && transactionId) {
    for (const [name, base] of [["production", "https://api.storekit.itunes.apple.com"], ["sandbox", "https://api.storekit-sandbox.itunes.apple.com"]]) {
      const r = await fetch(`${base}/inApps/v1/transactions/${encodeURIComponent(String(transactionId))}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await r.text();
      results[name] = { status: r.status, body: r.ok ? "ok (signed transaction returned)" : body.slice(0, 200) };
    }
  }
  return new Response(JSON.stringify({ shape, tokenError, results }), { headers: H });
});
