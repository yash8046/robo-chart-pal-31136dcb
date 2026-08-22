/**
 * Client-called verification for Apple App Store purchases (iOS only).
 * The client sends ONLY a transactionId — the authoritative purchase state is
 * fetched from Apple's App Store Server API server-side.
 */
import {
  corsHeaders,
  jsonResponse,
  resolveAppleRequestUser,
  verifyAndProcessApplePurchase,
} from "../_shared/apple-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let userId: string;
  try {
    userId = await resolveAppleRequestUser(req.headers.get("Authorization"));
  } catch (resp) {
    if (resp instanceof Response) return resp;
    return jsonResponse({ error: "Unauthorized", success: false }, 401);
  }

  let body: { transactionId?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
  }

  const transactionId = typeof body.transactionId === "string" ? body.transactionId.trim() : "";
  if (!transactionId || transactionId.length > 64 || !/^[0-9A-Za-z._-]+$/.test(transactionId)) {
    return jsonResponse({ success: false, error: "Invalid transactionId" }, 400);
  }

  try {
    const result = await verifyAndProcessApplePurchase({ userId, transactionId, source: "client_verify" });
    return jsonResponse(result as Record<string, unknown>, 200);
  } catch (err) {
    console.error("verify-apple-purchase failed", { transactionId, error: err instanceof Error ? err.message : String(err) });
    return jsonResponse({ success: false, error: "Payment verification failed. Please retry.", retryable: true }, 200);
  }
});
