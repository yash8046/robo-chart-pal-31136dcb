export type ContractKind = 'options' | 'futures';
export type Quality = 'validated' | 'partial';
export interface Underlying {
  exchange: 'NSE' | 'MCX'; symbol: string; name: string; category: 'index' | 'equity' | 'commodity';
  lastPrice: number | null; marketStatus: 'open' | 'closed' | 'unknown'; lastSuccessfulUpdate: string;
  /** When the underlying last traded, where the source says so (`exchangeAt` is only the time of the fetch). */
  lastTradeAt?: string | null;
}
export interface Contract {
  id: string; underlying: string; expiry: string; kind: ContractKind; strike: number | null;
  optionType: 'CE' | 'PE' | null; ltp: number | null; previousClose: number | null;
  change: number | null; changePercent: number | null; bid: number | null; ask: number | null;
  volume: number | null; oi: number | null; oiChange: number | null; iv: number | null;
  lotSize: number | null; exchangeAt: string; ingestedAt: string; source: string; quality: Quality;
  /** When this contract last traded, where the source says so. */
  lastTradeAt?: string | null;
}
export interface Snapshot {
  source: string; kind: ContractKind; exchangeAt: string; ingestedAt: string;
  underlying: Underlying; contracts: Contract[]; quality: Quality; rejectedRows: number;
  /** Every tradeable expiry for this underlying/kind. Options chain returns
   *  bars for ONE expiry at a time; this list surfaces the full ladder so the
   *  expiry picker can show weekly + monthly even when `contracts` only has
   *  the current expiry's legs. */
  allExpiries?: string[];
}
export interface Rights {
  evidence: string; automatedAccess: boolean; display: boolean; storage: boolean;
  delayed: boolean; historical: boolean; minIntervalSeconds: number;
}
export interface Policy {
  mode: 'snapshot' | 'delayed' | 'replay'; refreshSeconds: number; memorySeconds: number;
  staleSeconds: number; maxAgeSeconds: number; delaySeconds: number; retentionSeconds: number;
}
export const DEFAULT_POLICY: Policy = {
  mode: 'snapshot', refreshSeconds: 300, memorySeconds: 30, staleSeconds: 900,
  maxAgeSeconds: 259200, delaySeconds: 0, retentionSeconds: 0,
};
export interface Instrument { symbol: string; name: string; category: 'index' | 'equity' | 'commodity'; enabled: boolean }
export type DataResult =
  | { status: 'available' | 'degraded'; snapshot: Snapshot; freshness: { ageSeconds: number; stale: boolean; delayed: boolean; marketClosed: boolean }; message?: string; retryAfterSeconds: number }
  | { status: 'unavailable'; code: string; message: string; retryAfterSeconds: number };
export class SourceError extends Error {
  constructor(public code: 'restricted' | 'rate_limited' | 'unavailable' | 'schema_changed' | 'not_configured', message: string) { super(message); }
}
export function isoExpiry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let iso = value;
  const match = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(value);
  if (match) {
    const month = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(match[2].toLowerCase());
    if (month < 0) return null;
    iso = `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1]}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso ? iso : null;
}
export function exchangeTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const local = /^(\d{2}-[A-Za-z]{3}-\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(value);
  const date = local ? isoExpiry(local[1]) : null;
  const candidate = local && date ? `${date}T${local[2]}+05:30` : value;
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(candidate)) return null;
  const time = Date.parse(candidate);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}
export const istDate = (time: number) => new Date(time + 19800000).toISOString().slice(0, 10);
export const contractExpired = (expiry: string, now: number) => expiry < istDate(now);
/** Reject malformed provider-normalized snapshots before storage, not just raw NSE payloads. */
export function validSnapshot(snapshot: Snapshot, source: string, symbol: string, kind: ContractKind): boolean {
  if (!snapshot || snapshot.source !== source || snapshot.underlying?.symbol !== symbol || snapshot.kind !== kind || !exchangeTime(snapshot.exchangeAt) || !exchangeTime(snapshot.ingestedAt) || !Array.isArray(snapshot.contracts) || !snapshot.contracts.length || snapshot.contracts.length > 20000) return false;
  const fields = ['ltp','previousClose','change','changePercent','bid','ask','volume','oi','oiChange','iv','lotSize'] as const;
  if (snapshot.underlying.lastPrice !== null && (!Number.isFinite(snapshot.underlying.lastPrice) || snapshot.underlying.lastPrice < 0)) return false;
  const ids = new Set<string>();
  return snapshot.contracts.every(row => {
    if (!row || !row.id || ids.has(row.id) || row.source !== source || row.underlying !== symbol || row.kind !== kind || !isoExpiry(row.expiry) || !exchangeTime(row.exchangeAt) || !exchangeTime(row.ingestedAt)) return false;
    ids.add(row.id);
    if (kind === 'options' && (!Number.isFinite(row.strike) || Number(row.strike) < 0 || !['CE','PE'].includes(row.optionType ?? ''))) return false;
    if (kind === 'futures' && (row.strike !== null || row.optionType !== null)) return false;
    return fields.every(field => row[field] === null || typeof row[field] === 'number' && Number.isFinite(row[field]) && (['change','changePercent','oiChange'].includes(field) || row[field] >= 0));
  });
}
export function parseRequest(input: unknown): { operation: 'underlyings' | 'expiries' | 'option-chain' | 'futures' | 'status' | 'replay' | 'quote' | 'prices'; underlying?: string; kind: ContractKind; expiry?: string; offset: number; limit: number; at?: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid contract request.');
  const row = input as Record<string, unknown>;
  const operation = row.operation ?? (row.kind === 'futures' ? 'futures' : 'option-chain');
  if (!['underlyings','expiries','option-chain','futures','status','replay','quote','prices'].includes(String(operation))) throw new Error('Invalid operation.');
  if (row.kind !== undefined && row.kind !== 'options' && row.kind !== 'futures') throw new Error('Invalid contract kind.');
  const kind = operation === 'futures' ? 'futures' : row.kind ?? 'options';
  const underlying = row.underlying;
  if (underlying !== undefined && (typeof underlying !== 'string' || !/^[A-Z][A-Z0-9&-]{0,19}$/.test(underlying))) throw new Error('Invalid symbol.');
  if (!['underlyings','status','quote'].includes(String(operation)) && !underlying) throw new Error('Symbol required.');
  if (operation === 'quote' && !underlying) throw new Error('Symbol required.');
  const expiry = row.expiry === undefined ? undefined : isoExpiry(row.expiry);
  if (expiry === null) throw new Error('Invalid expiry.');
  const offset = row.offset ?? 0; const limit = row.limit ?? 100;
  if (!Number.isInteger(offset) || Number(offset) < 0 || Number(offset) > 10000 || !Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 200) throw new Error('Invalid page.');
  const at = row.at === undefined ? undefined : exchangeTime(row.at);
  if (at === null || (operation === 'replay' && !at)) throw new Error('Replay timestamp required.');
  return { operation: operation as ReturnType<typeof parseRequest>['operation'], underlying: underlying as string | undefined, kind: kind as ContractKind, expiry: expiry ?? undefined, offset: Number(offset), limit: Number(limit), at: at ?? undefined };
}