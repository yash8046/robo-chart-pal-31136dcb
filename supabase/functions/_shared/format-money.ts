// Single source of truth for money formatting inside edge functions /
// notification pipelines. Always call this instead of hardcoding ₹ or $.
//
// Currency comes from EXPLICIT instrument/order metadata:
//   - price_currency ("USD" / "INR") on an order row, OR
//   - resolveCurrencyFromSymbol(symbol) as a last-resort fallback for legacy
//     rows where price_currency was never persisted.

export type Currency = "USD" | "INR";

/**
 * Infer the trading currency from a Yahoo-style ticker.
 * Only use this when explicit order/instrument metadata is missing.
 */
export function resolveCurrencyFromSymbol(symbol?: string | null): Currency {
  const s = String(symbol || "").toUpperCase();
  if (!s) return "INR";
  if (s.endsWith(".NS") || s.endsWith(".BO") || s.startsWith("^NSE") || s.startsWith("^BSE") || s.startsWith("NSE:") || s.startsWith("BSE:")) {
    return "INR";
  }
  return "USD";
}

/**
 * Format an amount already denominated in `currency`. Never converts.
 * Callers must convert first if they want to display in a different currency.
 */
export function formatMoney(amount: number, currency: Currency): string {
  const n = Number.isFinite(amount) ? amount : 0;
  if (currency === "USD") {
    return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
