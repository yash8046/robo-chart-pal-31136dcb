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

const STORAGE_KEY = 'symbol-directory-v2';
const TTL_MS = 24 * 60 * 60 * 1000;

type Directory = Record<string, string>; // UPPERCASE symbol -> yahoo_symbol

let memory: Directory | null = null;
let names: Record<string, string> = {}; // UPPERCASE symbol -> company name
let inflight: Promise<Directory> | null = null;

function readPersisted(maxAge = TTL_MS): Directory | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; map?: Directory; names?: Record<string, string> };
    if (!parsed?.map || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > maxAge) return null;
    names = parsed.names ?? {};
    return parsed.map;
  } catch {
    return null;
  }
}

function persist(map: Directory) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ts: Date.now(), map, names }));
    localStorage.removeItem('symbol-directory-v1');
  } catch {
    // Storage full / unavailable — memory cache still applies.
  }
}

/** The last list on this device, however old: a name or a ticker seldom changes, and the page asks the server anyway. */
let shown: Directory | null = null;

/** Name and ticker of a listed stock without waiting for the server, null when this device does not know it. */
export function knownListing(symbol: string): { yahooSymbol: string; name: string | null } | null {
  const key = symbol.toUpperCase();
  shown = memory ?? shown ?? readPersisted(Infinity);
  const yahooSymbol = shown?.[key];
  return yahooSymbol ? { yahooSymbol, name: names[key] ?? null } : null;
}

/** Listed stocks whose symbol or name fits what was typed, best first. Call getSymbolDirectory() before. */
export function searchListings(query: string, limit = 8): { symbol: string; name: string; yahooSymbol: string }[] {
  const q = query.trim().toUpperCase();
  shown = memory ?? shown ?? readPersisted(Infinity);
  if (!q || !shown) return [];
  const rank = (symbol: string, name: string) =>
    symbol === q ? 0 : symbol.startsWith(q) ? 1 : name.startsWith(q) ? 2 : name.includes(` ${q}`) ? 3 : symbol.includes(q) || name.includes(q) ? 4 : 9;
  return Object.entries(shown)
    .map(([symbol, yahooSymbol]) => ({ symbol, yahooSymbol, name: names[symbol] ?? symbol }))
    .map(row => ({ row, at: rank(row.symbol, row.name.toUpperCase()) }))
    .filter(r => r.at < 9)
    .sort((a, b) => a.at - b.at || a.row.symbol.length - b.row.symbol.length || a.row.symbol.localeCompare(b.row.symbol))
    .slice(0, limit)
    .map(r => r.row);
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
        .select('symbol, name, yahoo_symbol')
        .limit(5000);
      const map: Directory = {};
      const listed: Record<string, string> = {};
      (data || []).forEach((row: any) => {
        if (!row?.symbol || !row?.yahoo_symbol) return;
        const key = String(row.symbol).toUpperCase();
        map[key] = String(row.yahoo_symbol);
        if (row.name) listed[key] = String(row.name);
      });
      // Only cache a non-empty result so a transient failure isn't sticky.
      if (Object.keys(map).length > 0) {
        memory = map;
        names = listed;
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

