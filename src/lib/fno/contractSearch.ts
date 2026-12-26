// F&O search: "nifty" lists the index, its nearest future and the options around the price; "nifty 25500",
// "nifty 25500 ce" and "gold feb fut" narrow that down.
//
// Every contract comes from the search service (which has its own fallbacks) or from the live option chain
// and futures list, with the exchange's own contract code. Nothing is worked out from strike steps or expiry rules: that listed contracts nobody can trade.
import type { FnoInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { contractKey, type FnoContractItem } from './explore';

export interface FnoSearchQuery {
  /** The name part, lower case, words separated by one space. */
  text: string;
  /** Digits as typed; "255" also finds 25500 and 25550. */
  strike: string | null;
  side: 'CE' | 'PE' | null;
  kind: 'FUT' | 'OPT' | null;
  /** Expiry month 1–12 and day, when one was typed. */
  month: number | null;
  day: number | null;
}

export type FnoSearchItem = Pick<FnoContractItem, 'key' | 'symbol' | 'type' | 'strike' | 'expiry' | 'contractId'> & Partial<Pick<FnoContractItem, 'ltp' | 'changePct'>> & { instrument: FnoInstrument };

/** One row of `market-data` with action `search`. */
export interface SearchHit { title?: string | null; entityType?: string | null; symbol?: string | null; exchange?: string | null; nseScriptCode?: string | null; upstreamContractId?: string | null; expiry?: string | null; strike?: number | null; optionType?: string | null }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SIDES: Record<string, 'CE' | 'PE'> = { ce: 'CE', call: 'CE', calls: 'CE', c: 'CE', pe: 'PE', put: 'PE', puts: 'PE', p: 'PE' };
const KINDS: Record<string, 'FUT' | 'OPT'> = { fut: 'FUT', future: 'FUT', futures: 'FUT', opt: 'OPT', option: 'OPT', options: 'OPT', chain: 'OPT' };

export function parseFnoQuery(input: string): FnoSearchQuery {
  const out: FnoSearchQuery = { text: '', strike: null, side: null, kind: null, month: null, day: null };
  const words: string[] = [];
  // "25500ce" and "29dec" are written together as often as apart.
  const tokens = input.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').split(/[^a-z0-9&.-]+/).filter(Boolean);
  tokens.forEach((token, i) => {
    const month = MONTHS.indexOf(token.slice(0, 3));
    const isMonth = month >= 0 && (token.length === 3 || new Date(2000, month, 1).toLocaleString('en-US', { month: 'long' }).toLowerCase().startsWith(token));
    // The first word is always the name: "p" or "may" alone starts a symbol, not a filter.
    if (words.length && SIDES[token]) out.side = SIDES[token];
    else if (words.length && KINDS[token]) out.kind = KINDS[token];
    else if (words.length && isMonth) out.month = month + 1;
    else if (words.length && /^\d+(\.\d+)?$/.test(token)) {
      const next = tokens[i + 1]?.slice(0, 3);
      if (token.length <= 2 && next && MONTHS.includes(next)) out.day = Number(token);
      else out.strike = token;
    } else words.push(token);
  });
  out.text = words.join(' ');
  return out;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Names of the search service that differ from ours. */
const SAME: Record<string, string> = { NIFTYMIDSELECT: 'MIDCPNIFTY', NIFTYFINSERVICE: 'FINNIFTY', NIFTYFINSRV25_50: 'FINNIFTY' };

/** Instruments for the name part, best match first. `found` are the symbols the search service adds,
 *  which also knows company names and other spellings. */
export function matchInstruments(instruments: readonly FnoInstrument[], text: string, found: readonly string[] = []): FnoInstrument[] {
  const wanted = squash(text);
  if (!wanted) return [];
  const words = text.split(' ').map(squash).filter(Boolean);
  const kinds: Record<FnoInstrument['kind'], number> = { index: 0, stock: 1, commodity: 1 };
  const extra = new Map(found.map((symbol, i) => [SAME[symbol.toUpperCase()] ?? symbol.toUpperCase(), i]));
  const score = (i: FnoInstrument): number | null => {
    const symbol = squash(i.symbol), name = squash(i.name);
    if (symbol === wanted) return 0;
    if (symbol.startsWith(wanted)) return 10 + kinds[i.kind];
    if (name.startsWith(wanted)) return 20 + kinds[i.kind];
    if (symbol.includes(wanted)) return 30 + kinds[i.kind];
    if (words.every(w => name.includes(w) || symbol.includes(w))) return 40 + kinds[i.kind];
    const service = extra.get(i.symbol);
    return service === undefined ? null : 50 + service;
  };
  return instruments
    .flatMap(i => { const rank = score(i); return rank === null ? [] : [{ i, rank }]; })
    .sort((a, b) => a.rank - b.rank || a.i.symbol.length - b.i.symbol.length || a.i.symbol.localeCompare(b.i.symbol))
    .map(m => m.i);
}

/** Symbols that the search service names for a text, e.g. TMPV for "tata motors". */
export const hitSymbols = (hits: readonly SearchHit[]): string[] =>
  [...new Set(hits.flatMap(h => h.entityType === 'Future' || h.entityType === 'Option' || h.entityType === 'OPTION_CHAIN' ? h.symbol ?? [] : h.nseScriptCode ?? []))];

const pad = (n: number | string) => String(n).padStart(2, '0');
const monthOf = (name: string) => pad(MONTHS.indexOf(name.toLowerCase()) + 1);

/** Reads a listed contract. The code holds the year, the strike and the side; NSE and BSE monthly codes
 *  leave out the day, which is in the title. Null for anything that is not a complete contract. */
export function readContract(hit: SearchHit): Pick<FnoSearchItem, 'symbol' | 'type' | 'strike' | 'expiry' | 'contractId'> | null {
  const { symbol, upstreamContractId: contractId, title } = hit;
  if (!symbol) return null;
  // A fallback service sends the parts instead of the code.
  if (!contractId) {
    if (!hit.expiry || Number.isNaN(Date.parse(hit.expiry))) return null;
    if (hit.entityType === 'Future') return { symbol, type: 'FUT', strike: undefined, expiry: hit.expiry, contractId: null };
    return hit.strike && (hit.optionType === 'CE' || hit.optionType === 'PE') ? { symbol, type: hit.optionType, strike: hit.strike, expiry: hit.expiry, contractId: null } : null;
  }
  const code = contractId.replace(/^MCX_/, '');
  if (!code.startsWith(symbol)) return null;
  const rest = code.slice(symbol.length);
  const make = (expiry: string, strike: string | undefined, type: string) => {
    if (Number.isNaN(Date.parse(expiry)) || (type === 'FUT') === !!strike) return null;
    return { symbol, type: type as FnoContractItem['type'], strike: strike ? Number(strike) : undefined, expiry, contractId };
  };
  const dated = /^(\d{2})([A-Z]{3})(\d{2})(\d+(?:\.\d+)?)?(CE|PE|FUT)$/.exec(rest);
  if (contractId.startsWith('MCX_')) return dated && make(`20${dated[3]}-${monthOf(dated[2])}-${dated[1]}`, dated[4], dated[5]);
  const monthly = /^(\d{2})([A-Z]{3})(\d+(?:\.\d+)?)?(CE|PE|FUT)$/.exec(rest);
  if (monthly) {
    const day = new RegExp(`\\b(\\d{1,2}) ${monthly[2]}\\b`, 'i').exec(title ?? '')?.[1];
    return day ? make(`20${monthly[1]}-${monthOf(monthly[2])}-${pad(day)}`, monthly[3], monthly[4]) : null;
  }
  const weekly = /^(\d{2})([1-9OND])(\d{2})(\d+(?:\.\d+)?)(CE|PE)$/.exec(rest);
  if (!weekly) return null;
  const month = { O: '10', N: '11', D: '12' }[weekly[2]] ?? pad(weekly[2]);
  return make(`20${weekly[1]}-${month}-${weekly[3]}`, weekly[4], weekly[5]);
}

const join = (...parts: (string | number)[]) => parts.filter(Boolean).join(' ');
const monthWord = (q: FnoSearchQuery) => (q.month === null ? '' : MONTHS[q.month - 1]);

/** What to ask the service first. With a strike one question is enough; a name is also asked for its futures. */
export function searchTexts(q: FnoSearchQuery): string[] {
  if (!q.text) return [];
  if (q.strike !== null) return [join(q.text, monthWord(q), q.strike, q.side?.toLowerCase() ?? '')];
  return q.kind === 'OPT' || q.side ? [q.text] : [q.text, join(q.text, 'fut')];
}
/** Expiries that fit the typed day and month, nearest first. */
export const matchingExpiries = (q: FnoSearchQuery, expiries: readonly string[]) =>
  expiries.filter(e => (q.month === null || Number(e.slice(5, 7)) === q.month) && (q.day === null || Number(e.slice(8, 10)) === q.day));
/** Expiry whose chain is read for a search without a strike. */
export const chainExpiry = (q: FnoSearchQuery, expiries: readonly string[]): string | null =>
  (q.strike !== null || q.kind === 'FUT' ? null : matchingExpiries(q, expiries)[0] ?? null);
/** A row of the live option chain, or of the futures list (then without a strike). */
export interface ChainContract { id: string; expiry: string; strike: number | null; optionType: string | null; ltp: number | null; changePercent: number | null }
/** Calls and puts at the listed strikes closest to the price. */
export function atTheMoney(contracts: readonly ChainContract[], spot: number, strikes = 3): ChainContract[] {
  const near = [...new Set(contracts.flatMap(c => c.strike ?? []))].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot)).slice(0, strikes);
  return contracts.filter(c => c.strike !== null && near.includes(c.strike));
}

const order: Record<FnoContractItem['type'], number> = { IDX: 0, FUT: 1, CE: 2, PE: 3 };

/** The list on screen: the best match with its listed contracts, then other instruments with that name. */
export function searchResults(matches: readonly FnoInstrument[], q: FnoSearchQuery, hits: readonly SearchHit[], chain: readonly ChainContract[], spot: number | null, today: string): FnoSearchItem[] {
  const [best, ...others] = matches;
  if (!best) return [];
  const narrowed = q.strike !== null || q.side !== null || q.kind !== null || q.month !== null;
  const underlying = (instrument: FnoInstrument): FnoSearchItem => ({ key: contractKey(instrument.symbol, 'IDX'), symbol: instrument.symbol, type: 'IDX', instrument });

  type Found = Omit<FnoSearchItem, 'key' | 'instrument'>;
  const listed = new Map<string, FnoSearchItem>();
  const add = (c: Found | null) => {
    if (!c?.expiry || c.expiry < today) return;
    if (q.month !== null && Number(c.expiry.slice(5, 7)) !== q.month) return;
    if (q.day !== null && Number(c.expiry.slice(8, 10)) !== q.day) return;
    if (q.kind === 'FUT' ? c.type !== 'FUT' : (q.kind === 'OPT' || q.side || q.strike !== null) && c.type === 'FUT') return;
    if (q.side && c.type !== q.side) return;
    if (q.strike !== null && !String(c.strike).startsWith(q.strike)) return;
    const key = contractKey(c.symbol, c.type, c.expiry, c.strike);
    // The first source that names a contract also says its price and code.
    if (!listed.has(key)) listed.set(key, { ...c, key, instrument: best });
  };
  for (const c of chain) {
    const type = c.strike === null ? 'FUT' : c.optionType === 'CE' || c.optionType === 'PE' ? c.optionType : null;
    if (type) add({ symbol: best.symbol, type, strike: c.strike ?? undefined, expiry: c.expiry, contractId: c.id, ltp: c.ltp ?? 0, changePct: c.changePercent });
  }
  // With a chain the options around the price are known; the few the service names as popular would mix in.
  const chained = q.strike === null && chain.some(c => c.strike !== null);
  for (const hit of hits) {
    // The same commodity is also listed on NSE; orders and prices here are those of its own exchange.
    if (hit.symbol !== best.symbol || (hit.exchange && hit.exchange !== best.exchange)) continue;
    const c = readContract(hit);
    if (c && (c.type === 'FUT' || !chained)) add(c);
  }

  const target = q.strike !== null && listed.size && [...listed.values()].some(c => String(c.strike) === q.strike) ? Number(q.strike) : spot;
  const away = (c: FnoSearchItem) => (target === null || c.strike === undefined ? 0 : Math.abs(c.strike - target));
  const contracts = [...listed.values()].sort((a, b) =>
    Number(b.type === 'FUT') - Number(a.type === 'FUT') || a.expiry!.localeCompare(b.expiry!) || away(a) - away(b) || (a.strike ?? 0) - (b.strike ?? 0) || order[a.type] - order[b.type]);
  const futures = contracts.filter(c => c.type === 'FUT').slice(0, narrowed ? 6 : 1);
  const options = contracts.filter(c => c.type !== 'FUT').slice(0, narrowed ? 16 : 8);
  return [...(narrowed ? [] : [underlying(best)]), ...futures, ...options, ...(narrowed ? [] : others.slice(0, 8).map(underlying))];
}
