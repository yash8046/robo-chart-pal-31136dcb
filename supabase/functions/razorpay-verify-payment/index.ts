// Confirms a website payment when the browser returns from Razorpay Checkout.
//
// The signature proves the payment belongs to the order or subscription. What
// was bought, by whom and whether it is paid is then read from Razorpay; the
// product the browser names is ignored. The webhook does the same work with the
// same idempotency keys, so whichever arrives first grants, once.
import { json, serveCustomer } from "../_shared/payments/razorpayHttp.ts";
import { captureRazorpayPayment, fetchRazorpayOrder, fetchRazorpayPayment, fetchRazorpaySubscription } from "../_shared/payments/razorpay.ts";
import { signatureMatches, subscriptionIsPaid } from "../_shared/payments/razorpayPolicy.ts";
import { applyRazorpayCharge, creditRazorpayOrder } from "../_shared/payments/razorpayProcessor.ts";

const pending = (status: string) => json({ success: false, pending: true, retryable: true, status }, 202);

serveCustomer("razorpay-verify-payment", async ({ user, admin, keys, body }) => {
  const paymentId = String(body?.razorpay_payment_id ?? "");
  const orderId = String(body?.razorpay_order_id ?? "");
  const subscriptionId = String(body?.razorpay_subscription_id ?? "");
  const signature = body?.razorpay_signature;
  if (!paymentId || !signature || (!orderId && !subscriptionId)) return json({ error: "Missing fields" }, 400);

  const signed = subscriptionId ? `${paymentId}|${subscriptionId}` : `${orderId}|${paymentId}`;
  if (!(await signatureMatches(keys.keySecret, signed, signature))) return json({ error: "Signature mismatch" }, 400);

  if (subscriptionId) {
    const subscription = await fetchRazorpaySubscription(subscriptionId, keys);
    if (subscription.notes?.user_id !== user.id) return json({ error: "This payment belongs to a different account." }, 403);
    if (!subscriptionIsPaid(subscription)) return pending(subscription.status);
    const res = await applyRazorpayCharge(admin, {
      userId: user.id, subscription, payment: { id: paymentId }, event: "checkout.verify", source: "verify",
    });
    if (!res.ok) {
      console.error("website subscription not granted yet", { subscriptionId, error: res.error });
      return pending("processing");
    }
    return json({ success: true, verified: true, productType: "subs", plan: res.planLabel, creditsAdded: res.creditsAdded, alreadyProcessed: res.alreadyProcessed });
  }

  const [order, fetched] = await Promise.all([fetchRazorpayOrder(orderId, keys), fetchRazorpayPayment(paymentId, keys)]);
  if (order.notes?.user_id !== user.id) return json({ error: "This payment belongs to a different account." }, 403);
  // Accounts without automatic capture leave the money authorised only, and
  // Razorpay then returns it to the customer after a few days.
  const payment = fetched.status === "authorized" && fetched.order_id === order.id && fetched.amount === order.amount
    ? await captureRazorpayPayment(fetched, keys)
    : fetched;
  const res = await creditRazorpayOrder(admin, { order, payment, source: "verify" });
  if (!res.ok) {
    console.error("website credit pack not granted", { orderId, paymentId, error: res.error });
    return res.category === "non_retryable" ? json({ error: "This payment could not be verified.", code: res.error }, 400) : pending(res.error);
  }
  return json({
    success: true, verified: true, productId: res.productId, productType: "inapp",
    creditsAdded: res.creditsAdded, alreadyProcessed: res.alreadyProcessed, result: res.result,
  });
});
