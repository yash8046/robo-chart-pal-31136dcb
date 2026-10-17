// TEMPORARY read-only diagnostic: looks up a transaction with Apple and checks its
// signature. Never credits, never writes. Trusted backend callers only.
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { corsHeaders, jsonResponse, lookupAppleTransaction } from "../_shared/apple-payments.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;
  const { transactionId } = await req.json().catch(() => ({}));
  if (typeof transactionId !== "string" || !/^[0-9]{1,32}$/.test(transactionId)) {
    return jsonResponse({ ok: false, error: "bad transactionId" }, 400);
  }
  try {
    const tx = await lookupAppleTransaction(transactionId);
    return jsonResponse({
      ok: true, verified: true, productId: tx.productId, type: tx.type, environment: tx.environment,
      bundleId: tx.bundleId, quantity: tx.quantity, revoked: Boolean(tx.revocationDate),
      ownership: tx.inAppOwnershipType, hasAccountToken: Boolean(tx.appAccountToken),
      accountTokenMatchesBuyer: tx.appAccountToken?.toLowerCase() === "295d495c-8784-4770-892b-2efc2b02613e",
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
