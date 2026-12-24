// One rule for a crypto price that money moves on: ask Binance, then its public
// data address (the first one is blocked in some regions), and accept only a price
// that is fresh. A delisted pair keeps answering with its last price for ever.

export const BINANCE_BASES = ["https://api.binance.com", "https://data-api.binance.vision"];

export type CryptoQuote = { usd: number } | { error: "unknown_pair" | "unavailable" };

export async function freshCryptoUsd(
  pair: string,
  { maxAgeMs, bases = BINANCE_BASES, get = fetch }: { maxAgeMs: number; bases?: string[]; get?: typeof fetch },
): Promise<CryptoQuote> {
  for (const base of bases) {
    try {
      const r = await get(`${base}/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`, { signal: AbortSignal.timeout(4500) });
      if (r.status === 400) return { error: "unknown_pair" };
      if (!r.ok) continue;
      const t = await r.json();
      const usd = Number(t?.lastPrice);
      const at = Number(t?.closeTime);
      if (usd > 0 && at && Date.now() - at <= maxAgeMs) return { usd };
    } catch { /* try the next address */ }
  }
  return { error: "unavailable" };
}
