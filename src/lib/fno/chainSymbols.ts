// Device-local favourites and recents for the option-chain symbol picker.
import type { FnoInstrument } from '../../../supabase/functions/_shared/options/instruments';

const FAV = 'fno:symbols:fav:v1', RECENT = 'fno:symbols:recent:v1';

export type SymbolFilter = 'recent' | 'favourites' | 'all' | 'index' | 'stock' | 'commodity';
export const SYMBOL_FILTERS: { id: SymbolFilter; label: string }[] = [
  { id: 'recent', label: 'Recent' }, { id: 'favourites', label: 'Favourites' }, { id: 'all', label: 'All' },
  { id: 'index', label: 'Indices' }, { id: 'stock', label: 'Stocks' }, { id: 'commodity', label: 'Commodities' },
];

function read(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}
function write(key: string, value: string[]) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }

export const favouriteSymbols = () => read(FAV);
export const recentSymbols = () => read(RECENT);
export function rememberSymbol(symbol: string) { write(RECENT, [symbol, ...read(RECENT).filter(s => s !== symbol)].slice(0, 12)); }
export function toggleFavouriteSymbol(symbol: string): string[] {
  const now = read(FAV);
  const next = now.includes(symbol) ? now.filter(s => s !== symbol) : [...now, symbol];
  write(FAV, next);
  return next;
}

const matches = (i: FnoInstrument, tokens: string[]) => { const hay = `${i.symbol} ${i.name}`.toLowerCase(); return tokens.every(t => hay.includes(t)); };

/** Typing searches everything; the chips only narrow the list while the field is empty. */
export function filterSymbols(all: readonly FnoInstrument[], { query, filter, favourites, recents }: { query: string; filter: SymbolFilter; favourites: string[]; recents: string[] }): readonly FnoInstrument[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length) {
    const first = tokens.join('');
    const rank = (i: FnoInstrument) => { const s = i.symbol.toLowerCase(); return s === first ? 0 : s.startsWith(tokens[0]) ? 1 : 2; };
    return all.filter(i => matches(i, tokens)).sort((a, b) => rank(a) - rank(b));
  }
  if (filter === 'favourites' || filter === 'recent') {
    const by = new Map(all.map(i => [i.symbol, i]));
    return (filter === 'recent' ? recents : favourites).flatMap(s => by.get(s) ?? []);
  }
  return filter === 'all' ? all : all.filter(i => i.kind === filter);
}
