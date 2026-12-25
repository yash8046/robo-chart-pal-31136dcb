// Message for a crypto practice order that was filled or ended. One key per order, so the app
// and the scheduler can both report it and the user still gets one message.
import { orderEndedCopy, orderFillCopy } from "../notificationCopy.ts";
import type { CryptoOrder } from "../market/cryptoOrders.ts";

const money = (n: number, usd: boolean) => `${usd ? "$" : "₹"}${n.toLocaleString(usd ? "en-US" : "en-IN", {
  minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 6 : 2,
})}`;

export function cryptoOrderPush(o: CryptoOrder, filled: { usd: number; accountInr: number } | null) {
  const usd = o.display_currency === "USD";
  const at = (inUsd: number, inInr: number) => money(usd ? inUsd : inInr, usd);
  const kind = o.order_category === "stop_loss" ? "stop_loss" : o.order_category === "target" ? "target" : "limit";
  const url = `/crypto/${encodeURIComponent(o.pair)}`;
  const text = filled
    ? orderFillCopy({ category: kind, symbol: o.pair, side: o.side, quantity: Number(o.quantity), fillPriceText: at(filled.usd, filled.accountInr) })
    : orderEndedCopy({ symbol: o.pair, side: o.side, quantity: Number(o.quantity), priceText: at(Number(o.limit_price_usd), Number(o.account_price_inr)), reason: "expired" });
  return {
    user_ids: [o.user_id], server_track: true, ...text,
    category: filled && kind === "stop_loss" ? "stop_loss_hit" : filled && kind === "target" ? "take_profit_hit" : "limit_filled",
    data: {
      type: filled ? "crypto_order_filled" : "crypto_order_ended", pair: o.pair, orderId: o.id,
      dedupe_key: `${filled ? "crypto_fill" : "crypto_ended"}:${o.id}`, url, deep_link: url,
    },
  };
}
