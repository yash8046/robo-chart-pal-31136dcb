// symbolDirectory.ts
// COST OPTIMIZATION (safe tier): symbol -> yahoo_symbol is static reference data
// that was being re-queried from `watchlist_stocks` hundreds of thousands of
// times (single-symbol lookups on nearly every chart/price/position render).
//
// This module loads the mapping ONCE per session, keeps it in memory, and
// persists it to localStorage for 24h so a cold app start also avoids the
// round-trip. It intentionally reuses the existing table and the existing
// localStorage caching pattern used elsewhere in the app — no new backend,
// no new table, no new service.
import { supabase } from '@/integrations/supabase/client';

const STORAGE_KEY = 'symbol-directory-v1';
const TTL_MS = 24 * 60 * 60 * 1000;

type Directory = Record<string, string>; // UPPERCASE symbol -> yahoo_symbol

let memory: Directory | null = null;
let inflight: Promise<Directory> | null = null;

function readPersisted(): Directory | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; map?: Directory };
    if (!parsed?.map || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > TTL_MS) return null;
    return parsed.map;
  } catch {
    return null;
  }
}

function persist(map: Directory) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ts: Date.now(), map }));
  } catch {
    // Storage full / unavailable — memory cache still applies.
  }
}

/** Loads (and caches) the full symbol -> yahoo_symbol directory. */
export async function getSymbolDirectory(): Promise<Directory> {
  if (memory) return memory;
  const persisted = readPersisted();
  if (persisted) {
    memory = persisted;
    return persisted;
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, yahoo_symbol')
        .limit(5000);
      const map: Directory = {};
      (data || []).forEach((row: any) => {
        if (row?.symbol && row?.yahoo_symbol) map[String(row.symbol).toUpperCase()] = String(row.yahoo_symbol);
      });
      // Only cache a non-empty result so a transient failure isn't sticky.
      if (Object.keys(map).length > 0) {
        memory = map;
        persist(map);
        return map;
      }
      return {};
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * Resolves one symbol to its Yahoo symbol using the cached directory.
 * Falls back to a targeted single-row query only when the symbol is genuinely
 * absent from the directory (new listing added since the cache was built).
 */
export async function lookupYahooSymbol(symbol: string): Promise<string | null> {
  if (!symbol) return null;
  const key = symbol.toUpperCase();
  const dir = await getSymbolDirectory();
  if (dir[key]) return dir[key];

  const { data } = await supabase
    .from('watchlist_stocks')
    .select('yahoo_symbol')
    .eq('symbol', symbol)
    .maybeSingle();
  const resolved = (data as any)?.yahoo_symbol as string | undefined;
  if (resolved && memory) memory[key] = resolved; // remember for the rest of the session
  return resolved || null;
}

/** Batch variant — resolves many symbols with zero extra queries when cached. */
export async function lookupYahooSymbols(symbols: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (symbols.length === 0) return out;
  const dir = await getSymbolDirectory();
  const missing: string[] = [];
  symbols.forEach((s) => {
    const hit = dir[String(s).toUpperCase()];
    if (hit) out.set(s, hit);
    else missing.push(s);
  });
  if (missing.length > 0) {
    const { data } = await supabase
      .from('watchlist_stocks')
      .select('symbol, yahoo_symbol')
      .in('symbol', missing);
    (data || []).forEach((row: any) => {
      if (row?.symbol && row?.yahoo_symbol) {
        out.set(row.symbol, row.yahoo_symbol);
        if (memory) memory[String(row.symbol).toUpperCase()] = String(row.yahoo_symbol);
      }
    });
  }
  return out;
}

/** Clears the cached directory (used by admin screens after editing stocks). */
export function invalidateSymbolDirectory() {
  memory = null;
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
}
