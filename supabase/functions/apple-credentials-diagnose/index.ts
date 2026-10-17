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
  // Key-type probe: an App Store Connect *team* API key (wrong type for the
  // App Store Server API) authenticates against the App Store Connect API.
  try {
    const b64url = (s: string | ArrayBuffer) => {
      const bytes = typeof s === "string" ? new TextEncoder().encode(s) : new Uint8Array(s);
      let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    };
    const body = pk.replace(/-----BEGIN [A-Z ]+-----/g, "").replace(/-----END [A-Z ]+-----/g, "").replace(/\s/g, "");
    const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", der.buffer, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const now = Math.floor(Date.now() / 1000);
    const h = b64url(JSON.stringify({ alg: "ES256", kid: keyId.trim(), typ: "JWT" }));
    const p = b64url(JSON.stringify({ iss: issuer.trim(), iat: now, exp: now + 600, aud: "appstoreconnect-v1" }));
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${h}.${p}`));
    const r = await fetch("https://api.appstoreconnect.apple.com/v1/apps?limit=1&fields[apps]=bundleId", { headers: { Authorization: `Bearer ${h}.${p}.${b64url(sig)}` } });
    const t = await r.text();
    results.appStoreConnectApi = { status: r.status, body: r.ok ? "ok" : t.slice(0, 200) };
  } catch (e) {
    results.appStoreConnectApi = { error: String((e as Error).message ?? e) };
  }
  return new Response(JSON.stringify({ shape, tokenError, results }), { headers: H });
});
