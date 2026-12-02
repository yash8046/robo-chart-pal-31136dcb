import type { ChainRow, FutureQuote } from '../../../supabase/functions/_shared/options/chain';

/** One F&O instrument card: an underlying index, a futures contract or an option. */
export interface FnoContractItem {
  key: string;
  symbol: string;
  type: 'IDX' | 'FUT' | 'CE' | 'PE';
  strike?: number;
  expiry?: string;
  ltp: number;
  changePct: number | null;
}

export const contractKey = (symbol: string, type: FnoContractItem['type'], expiry?: string, strike?: number) =>
  [symbol, type, expiry ?? '', strike ?? ''].join(':');

export const contractName = (c: Pick<FnoContractItem, 'symbol' | 'type' | 'strike'>) =>
  c.type === 'IDX' ? c.symbol : c.type === 'FUT' ? `${c.symbol} FUT` : `${c.symbol} ${c.strike} ${c.type}`;

/** Absolute change implied by a percentage change from the previous close; null when unknown. */
export function absChange(ltp: number, pct: number | null): number | null {
  if (pct == null || !Number.isFinite(pct) || pct <= -100) return null;
  return ltp - ltp / (1 + pct / 100);
}

function optionItem(symbol: string, expiry: string, r: ChainRow, side: 'ce' | 'pe'): FnoContractItem | null {
  const q = r[side];
  if (!(q.ltp > 0)) return null;
  const type = side === 'ce' ? 'CE' : 'PE';
  return { key: contractKey(symbol, type, expiry, r.strike), symbol, type, strike: r.strike, expiry, ltp: q.ltp, changePct: q.changePct };
}

function futureItem(symbol: string, f: FutureQuote): FnoContractItem | null {
  if (!(f.ltp > 0)) return null;
  return { key: contractKey(symbol, 'FUT', f.expiry), symbol, type: 'FUT', expiry: f.expiry, ltp: f.ltp, changePct: f.changePct };
}

/** Most-traded style contracts: near future, ATM CE/PE, then the nearest OTM call and put. Only priced contracts. */
export function popularContracts(symbol: string, expiry: string, rows: ChainRow[], board: FutureQuote[], atm: number | null, limit = 5): FnoContractItem[] {
  const out: (FnoContractItem | null)[] = [];
  if (board[0]) out.push(futureItem(symbol, board[0]));
  const i = atm == null ? -1 : rows.findIndex(r => r.strike === atm);
  if (i >= 0) {
    out.push(optionItem(symbol, expiry, rows[i], 'ce'), optionItem(symbol, expiry, rows[i], 'pe'));
    if (rows[i + 1]) out.push(optionItem(symbol, expiry, rows[i + 1], 'ce'));
    if (rows[i - 1]) out.push(optionItem(symbol, expiry, rows[i - 1], 'pe'));
  }
  return out.filter((x): x is FnoContractItem => !!x).slice(0, limit);
}

/** Biggest gainers or losers among priced contracts with a known change; zero-change contracts are excluded. */
export function topMovers(symbol: string, expiry: string, rows: ChainRow[], board: FutureQuote[], dir: 'gainers' | 'losers', limit = 6): FnoContractItem[] {
  const all: FnoContractItem[] = [];
  for (const r of rows) for (const s of ['ce', 'pe'] as const) { const it = optionItem(symbol, expiry, r, s); if (it) all.push(it); }
  for (const f of board) { const it = futureItem(symbol, f); if (it) all.push(it); }
  return all
    .filter(c => c.changePct != null && Number.isFinite(c.changePct) && (dir === 'gainers' ? c.changePct > 0 : c.changePct < 0))
    .sort((a, b) => dir === 'gainers' ? b.changePct! - a.changePct! : a.changePct! - b.changePct!)
    .slice(0, limit);
}

/** Calendar days from today (IST) until an expiry date (YYYY-MM-DD). */
export function daysToExpiry(expiry: string, nowMs = Date.now()): number {
  const today = new Date(nowMs + 330 * 60_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

// ── Device-local lists (recently viewed, watchlist): no cloud writes. ──
const RECENT_KEY = 'fno:recent:v1';
const WATCH_KEY = 'fno:watch:v1';
export interface SavedContract extends FnoContractItem { at: number }

function read(key: string): SavedContract[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(key: string, v: SavedContract[]) {
  try { localStorage.setItem(key, JSON.stringify(v)); window.dispatchEvent(new Event('fno-lists')); } catch { /* storage full */ }
}

export function pushRecent(list: SavedContract[], item: FnoContractItem, max = 10, now = Date.now()): SavedContract[] {
  return [{ ...item, at: now }, ...list.filter(x => x.key !== item.key)].slice(0, max);
}

export const readRecent = () => read(RECENT_KEY);
export const recordRecent = (item: FnoContractItem) => write(RECENT_KEY, pushRecent(read(RECENT_KEY), item));
export const readWatch = () => read(WATCH_KEY);
export const isWatched = (key: string) => read(WATCH_KEY).some(x => x.key === key);
export function toggleWatch(item: FnoContractItem) {
  const list = read(WATCH_KEY);
  write(WATCH_KEY, list.some(x => x.key === item.key) ? list.filter(x => x.key !== item.key) : [{ ...item, at: Date.now() }, ...list].slice(0, 50));
}

/** Overlay live prices onto saved items whose contract is in the current live set. */
export function withLive(saved: SavedContract[], live: Map<string, FnoContractItem>): (SavedContract & { live: boolean })[] {
  return saved.map(s => { const l = live.get(s.key); return l ? { ...s, ltp: l.ltp, changePct: l.changePct, live: true } : { ...s, live: false }; });
}
