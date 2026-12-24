// _shared/market/symbols.ts
// Canonical stock symbol -> price-provider symbol resolution for server jobs.
//
// The exchange comes from the stock master (watchlist_stocks.yahoo_symbol) or
// a symbol that already carries its exchange (".NS", ".BO", "^" index, "=F").
// A bare symbol is only treated as US when it is in the known US universe.
// Nothing is ever suffixed blindly: unknown bare symbols are reported as
// unresolved instead of guessed.

import { US_POOL } from "../usStockUniverse.ts";

/** Stock master stores some symbols URL-encoded (e.g. "M%26M.NS"); store/compare decoded. */
export function decodeSymbol(s: string): string {
  try { return decodeURIComponent(s).toUpperCase(); } catch { return s.toUpperCase(); }
}

/** Shares that were renamed, or that the price provider writes differently. */
const RENAMED: Record<string, string> = {
  "ZOMATO.NS": "ETERNAL.NS",
  "TATAMOTORS.NS": "TMPV.NS",
  "TATAMOTORS.BO": "TMPV.BO",
  "AEGISCHEM.NS": "AEGISLOG.NS",
  "MOTHERSUMI.NS": "MOTHERSON.NS",
  "M_M.NS": "M&M.NS",
  "M_MFIN.NS": "M&MFIN.NS",
  SQ: "XYZ",
  FB: "META",
  "BRK.A": "BRK-A",
  "BRK.B": "BRK-B",
  "BRK.A.NS": "BRK-A",
  "BRK.B.NS": "BRK-B",
  "BF.A": "BF-A",
  "BF.B": "BF-B",
};

/** Today's symbol of a renamed share, or undefined. Takes "ZOMATO" and "ZOMATO.NS". */
export function renamedSymbol(raw: string): string | undefined {
  const s = decodeSymbol(raw.trim());
  return RENAMED[s] ?? RENAMED[`${s}.NS`];
}

/** Symbol to ask the price provider for. */
export function providerSymbol(raw: string): string {
  return renamedSymbol(raw) ?? decodeSymbol(raw);
}

export type StockRegion = "IN" | "US";

const INDIAN_INDICES = new Set(["^NSEI", "^BSESN", "^NSEBANK", "^CNXIT", "^CNXAUTO", "^CNXPHARMA", "^CNXFMCG", "^CNXMETAL", "^CNXENERGY", "^CNXREALTY"]);
const US_SET = new Set(US_POOL.map((s) => s.toUpperCase()));

/** Region of an already-resolved provider symbol. */
export function providerRegion(providerSymbol: string): StockRegion {
  const s = providerSymbol.toUpperCase();
  if (s.endsWith(".NS") || s.endsWith(".BO") || INDIAN_INDICES.has(s)) return "IN";
  return "US";
}

/** Symbol already carries exchange information and needs no lookup. */
export function isQualifiedSymbol(raw: string): boolean {
  return raw.includes(".") || raw.startsWith("^") || raw.includes("=");
}

/** Display form for notifications (strip exchange suffix). */
export function displaySymbol(providerSymbol: string): string {
  return providerSymbol.replace(/\.(NS|BO)$/i, "");
}

export interface SymbolResolution {
  /** raw stored symbol -> provider symbol */
  map: Map<string, string>;
  /** raw symbols whose exchange could not be determined */
  unresolved: string[];
}

/**
 * Resolve stored stock symbols to provider symbols using the stock master.
 * One indexed `IN (...)` query per 150 symbols.
 */
export async function resolveStockSymbols(admin: any, raws: Iterable<string>): Promise<SymbolResolution> {
  const map = new Map<string, string>();
  const bare: string[] = [];
  for (const r of new Set([...raws].map((s) => String(s || "").trim()).filter(Boolean))) {
    if (isQualifiedSymbol(r)) map.set(r, providerSymbol(r));
    else bare.push(r);
  }
  for (let i = 0; i < bare.length; i += 150) {
    const { data, error } = await admin.from("watchlist_stocks")
      .select("symbol, yahoo_symbol").in("symbol", bare.slice(i, i + 150));
    if (error) throw new Error(`lookup_failed: watchlist_stocks: ${error.message || error}`);
    for (const m of data || []) if (m.yahoo_symbol) map.set(m.symbol, providerSymbol(String(m.yahoo_symbol)));
  }
  const unresolved: string[] = [];
  for (const r of bare) {
    if (map.has(r)) continue;
    const renamed = renamedSymbol(r);
    if (renamed) map.set(r, renamed);
    else if (US_SET.has(r.toUpperCase())) map.set(r, r.toUpperCase());
    else unresolved.push(r);
  }
  return { map, unresolved };
}
