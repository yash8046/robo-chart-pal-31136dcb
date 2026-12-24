// Starts a one-time website purchase of a credit pack. The price and product
// are fixed here and stored in the order's notes, which is what verification
// and the webhook read later. Subscriptions use razorpay-create-subscription.
import { json, serveCustomer } from "../_shared/payments/razorpayHttp.ts";
import { createRazorpayOrder } from "../_shared/payments/razorpay.ts";
import { RAZORPAY_PACKS } from "../_shared/payments/razorpayPolicy.ts";

serveCustomer("razorpay-create-order", async ({ user, keys, body }) => {
  const productId = String(body?.productId ?? "");
  const pack = RAZORPAY_PACKS[productId];
  if (!pack) return json({ error: "Unknown credit pack" }, 400);

  const order = await createRazorpayOrder({
    amount: pack.amountInr * 100,
    currency: "INR",
    receipt: `rcpt_${user.id.slice(0, 8)}_${Date.now()}`,
    notes: { user_id: user.id, product_id: productId, product_type: "inapp" },
  }, keys);

  return json({
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    keyId: keys.keyId,
    productId,
    productType: "inapp",
    label: `${pack.credits} credits`,
  });
});
