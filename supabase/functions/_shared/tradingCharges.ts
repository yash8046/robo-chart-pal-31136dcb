// Mirror of src/lib/tradingCharges.ts for Deno edge runtimes (no import alias).
// Keep this file in sync with the client helper — same rates, same rounding.

export type ChargeMarket = "in_stock" | "us_stock" | "crypto";
export type ChargeMode = "regular" | "sip";

const round2 = (v: number) => Math.round(v * 100) / 100;

function rates(market: ChargeMarket, mode: ChargeMode, usdInr: number) {
  if (mode === "sip") {
    if (market === "crypto") return { brokerage: 0.0003, exchange: 0, gst: 0, slippage: 0, minInr: 0 };
    return { brokerage: 0.0001, exchange: 0, gst: 0, slippage: 0, minInr: 1 };
  }
  switch (market) {
    case "in_stock":
      return { brokerage: 0.0003, exchange: 0.0002, gst: 0.18, slippage: 0, minInr: 1 };
    case "us_stock":
      return { brokerage: 0.0005, exchange: 0.0001, gst: 0, slippage: 0, minInr: 0.10 * usdInr };
    case "crypto":
      return { brokerage: 0.001, exchange: 0, gst: 0, slippage: 0.0005, minInr: 0 };
  }
}

export interface SharedCharges {
  brokerage: number;
  exchange: number;
  gst: number;
  slippage: number;
  total: number;
}

export function calculateCharges(input: {
  market: ChargeMarket;
  mode?: ChargeMode;
  notional: number;
  usdInr?: number;
}): SharedCharges {
  const mode = input.mode ?? "regular";
  const notional = Math.max(0, Number(input.notional) || 0);
  const r = rates(input.market, mode, input.usdInr ?? 85.5);
  const brokerage = round2(notional * r.brokerage);
  const exchange = round2(notional * r.exchange);
  const gst = round2(brokerage * r.gst);
  const slippage = round2(notional * r.slippage);
  let total = round2(brokerage + exchange + gst + slippage);
  if (r.minInr > 0 && total < r.minInr && notional > 0) total = round2(r.minInr);
  return { brokerage, exchange, gst, slippage, total };
}
