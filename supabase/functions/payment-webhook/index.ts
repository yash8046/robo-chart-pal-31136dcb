import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse, verifyAndProcessGooglePlayPurchase } from "../_shared/google-play-payments.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function decodePubSubBody(body: any) {
  const encoded = body?.message?.data;
  if (!encoded || typeof encoded !== "string") return body;
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))));
}

function webhookAllowed(req: Request) {
  const expected = Deno.env.get("GOOGLE_PLAY_WEBHOOK_TOKEN");
  if (!expected) return true;
  return req.headers.get("x-google-play-webhook-token") === expected;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ success: false, credits_added: 0, error: "Method not allowed" }, 405);

  try {
    if (!webhookAllowed(req)) {
      console.warn("payment webhook rejected: invalid signature token");
      return jsonResponse({ success: false, credits_added: 0, error: "Invalid webhook signature" }, 401);
    }

    const rawBody = await req.json().catch(() => null);
    const payload = decodePubSubBody(rawBody);
    const notification = payload?.subscriptionNotification ?? payload?.oneTimeProductNotification;
    const productType = payload?.subscriptionNotification ? "subs" : payload?.oneTimeProductNotification ? "inapp" : null;
    const purchaseToken = notification?.purchaseToken;
    const productId = notification?.subscriptionId ?? notification?.sku ?? notification?.productId;

    console.log("payment webhook received", { productType, productId, hasPurchaseToken: Boolean(purchaseToken) });

    if (!productType || typeof productId !== "string" || typeof purchaseToken !== "string") {
      return jsonResponse({ success: false, credits_added: 0, error: "Unsupported webhook payload" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: existing } = await admin
      .from("google_play_purchases")
      .select("user_id, order_id")
      .eq("purchase_token", purchaseToken)
      .maybeSingle();

    let userId = existing?.user_id as string | undefined;
    if (!userId) {
      console.warn("payment webhook pending: no user mapping for purchase token", { productId, purchaseToken });
      await admin.from("google_play_purchases").upsert({
        user_id: "00000000-0000-0000-0000-000000000000",
        product_id: productId,
        product_type: productType,
        purchase_token: purchaseToken,
        order_id: null,
        purchase_state: "webhook_pending_user_mapping",
        raw_response: payload,
        updated_at: new Date().toISOString(),
      }, { onConflict: "purchase_token" });
      return jsonResponse({ success: false, credits_added: 0, error: "Payment received; waiting for app verification to map user", retryable: true }, 202);
    }

    const result = await verifyAndProcessGooglePlayPurchase({
      userId,
      productId,
      purchaseToken,
      orderId: existing?.order_id ?? null,
      productType,
      source: "webhook",
    });

    return jsonResponse(result, result.success ? 200 : 202);
  } catch (err) {
    console.error("payment webhook error", err);
    return jsonResponse({ success: false, credits_added: 0, error: err instanceof Error ? err.message : "Webhook processing failed", retryable: true }, 500);
  }
});
