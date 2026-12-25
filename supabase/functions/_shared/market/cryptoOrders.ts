// When a waiting crypto practice order is done, and at which price. Used by paper-trade
// (the app is open) and watch-prices (it is not), so both follow the same rule.

export interface CryptoOrder {
  id: string; user_id: string; pair: string; side: "buy" | "sell"; order_category: string;
  limit_price_usd: number | string; account_price_inr: number | string; quantity: number | string;
  display_currency: string | null; status: string; expires_at: string;
}

export function cryptoOrderHit(o: Pick<CryptoOrder, "side" | "order_category" | "limit_price_usd">, last: number): boolean {
  const limit = Number(o.limit_price_usd);
  if (!(last > 0) || !(limit > 0)) return false;
  return o.order_category === "stop_loss" ? last <= limit : o.side === "sell" ? last >= limit : last <= limit;
}

/** Limit and target orders get the market price when it is better; a stop-loss gets the market price. */
export function cryptoFillUsd(o: Pick<CryptoOrder, "side" | "order_category" | "limit_price_usd">, last: number): number {
  const limit = Number(o.limit_price_usd);
  if (o.order_category === "stop_loss") return Math.min(limit, last);
  return o.side === "sell" ? Math.max(limit, last) : Math.min(limit, last);
}

export type FillResult = Record<string, unknown> & { result?: string; error?: string };
export interface FillTools {
  rpc(name: string, args: Record<string, unknown>): Promise<FillResult>;
  /** Fees in account rupees for a trade of this size. */
  charges(notionalInr: number): { total: number; breakdown: unknown };
}

/** Fills, ends or leaves the order. The database function checks and moves the money in one step. */
export async function settleCryptoOrder(o: CryptoOrder, last: number | null, tools: FillTools, now = Date.now()): Promise<FillResult> {
  if (o.status !== "pending") return { result: "already_final_or_not_found" };
  if (Date.parse(o.expires_at) <= now) {
    return { ...await tools.rpc("pt_crypto_cancel_order", { _user_id: o.user_id, _order_id: o.id, _reason: "expired", _status: "expired" }), ended: true };
  }
  if (last === null) return { result: "no_price" };
  if (!cryptoOrderHit(o, last)) return { result: "not_triggered", price_usd: last };
  const usd = cryptoFillUsd(o, last);
  const accountPrice = Number(o.account_price_inr) * (usd / Number(o.limit_price_usd));
  const fee = tools.charges(accountPrice * Number(o.quantity));
  const done = await tools.rpc("pt_crypto_fill_order", {
    _user_id: o.user_id, _order_id: o.id, _fill_price_usd: usd, _fill_account_price_inr: accountPrice,
    _charges: fee.total, _breakdown: fee.breakdown,
  });
  return { ...done, fill_price_usd: usd, account_price_inr: accountPrice };
}
