// Exchange prices for practice orders, from the same contract source the chain and futures list show, so
// an order fills at the price on the screen.
// MCX takes its whole quote from here: its expiries follow each commodity's own calendar and prices are
// rupees per exchange lot unit, so neither the weekday rule nor the US dollar contract can stand in.
// NSE and BSE take the contract prices (`withExchangePrices`). No price means no fill, never a formula.
import { source } from '../fno/source.ts';
import { requireRights } from '../fno/adapter.ts';
import { contractExpired, DEFAULT_POLICY, SourceError, validSnapshot, type Contract, type ContractKind, type Snapshot } from '../fno/model.ts';
import { commodityContractId, fetchCommoditySettlement, SOURCE_ID } from '../fno/stocksAdapter.ts';
import { contractKey, type ListedContracts } from './chain.ts';
import { isMarketOpenFor, type FnoInstrument } from './instruments.ts';
import type { FnoPosition } from './ledger.ts';
import type { FnoServerQuote } from './quote.ts';
import type { LegSpec } from './strategy.ts';

const TIMEOUT_MS = 8_000;

async function snapshot(inst: FnoInstrument, kind: ContractKind, month?: string): Promise<Snapshot> {
  requireRights(source, DEFAULT_POLICY);
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SourceError('unavailable', 'Exchange feed timed out.')), TIMEOUT_MS) as unknown as number; });
  try {
    const snap = await Promise.race([source.fetch({ symbol: inst.symbol, name: inst.name, category: inst.kind === 'stock' ? 'equity' : inst.kind === 'index' ? 'index' : 'commodity', enabled: true }, kind, new Date().toISOString(), month), late]);
    if (!validSnapshot(snap, source.id, inst.symbol, kind)) throw new SourceError('schema_changed', 'Invalid exchange snapshot.');
    return snap;
  } finally { clearTimeout(timer); }
}

/** Pure: turns the feed's snapshots into the server quote. Throws when neither carries a price. */
export function exchangeQuoteFrom(inst: FnoInstrument, options: Snapshot | null, futures: Snapshot | null, now: number): FnoServerQuote {
  const live = <T extends { expiry: string }>(rows: T[] | undefined) => (rows ?? []).filter(row => !contractExpired(row.expiry, now));
  const optionRows = live(options?.contracts), futureRows = live(futures?.contracts);
  const months = (list: string[]) => [...new Set(list)].filter(expiry => !contractExpired(expiry, now)).sort();
  const expiries = months(options?.allExpiries?.length ? options.allExpiries : optionRows.map(row => row.expiry));
  const futuresExpiries = months(futureRows.map(row => row.expiry));

  const listed: ListedContracts = { prices: {}, estimated: expiries.filter(expiry => !optionRows.some(row => row.expiry === expiry)) };
  const lots: Record<string, number> = {};
  for (const row of [...optionRows, ...futureRows]) {
    if (row.lotSize !== null && row.lotSize > 0) lots[row.expiry] ??= row.lotSize;
    if (row.ltp === null || !(row.ltp > 0)) continue;
    listed.prices[keyOf(row)] = row.ltp;
  }

  // Some commodities have futures only; their nearest contract is the underlying.
  const spot = options?.underlying.lastPrice || futureRows.find(row => row.ltp)?.ltp;
  if (!(spot && spot > 0)) throw new Error('no_spot');
  const strikes = [...new Set(optionRows.map(row => Number(row.strike)))].sort((a, b) => a - b);
  const gaps = strikes.slice(1).map((strike, i) => Number((strike - strikes[i]).toFixed(2)));
  const lotSize = lots[expiries[0] ?? futuresExpiries[0]] ?? inst.lotSize;
  const tradedAt = Date.parse((options ?? futures)?.underlying.lastTradeAt ?? '');
  return {
    symbol: inst.symbol, spot, prevClose: null, iv: inst.fallbackIv, ivSource: 'fallback', pricedAt: now,
    asOf: Number.isFinite(tradedAt) ? tradedAt : 0, marketOpen: isMarketOpenFor(inst, now),
    expiries, futuresExpiries, lotSize, strikeStep: gaps.length ? Math.min(...gaps) : inst.strikeStep,
    lotSizesByExpiry: Object.fromEntries([...expiries, ...futuresExpiries].map(expiry => [expiry, lots[expiry] ?? lotSize])),
    listed,
  };
}

export async function loadExchangeQuote(inst: FnoInstrument): Promise<FnoServerQuote> {
  const [options, futures] = await Promise.allSettled([snapshot(inst, 'options'), snapshot(inst, 'futures')]);
  if (options.status === 'rejected' && futures.status === 'rejected') throw futures.reason;
  return exchangeQuoteFrom(inst, options.status === 'fulfilled' ? options.value : null, futures.status === 'fulfilled' ? futures.value : null, Date.now());
}

const keyOf = (row: Contract) => contractKey({ kind: row.kind === 'futures' ? 'future' : 'option', strike: row.strike ?? undefined, optionType: row.optionType ?? undefined }, row.expiry);

const SHARED_MS = 1_000;
const recent = new Map<string, { at: number; job: Promise<Snapshot> }>();
/** One request per contract month, shared by everything that asks within a second. */
function sharedSnapshot(inst: FnoInstrument, month: string | 'FUT'): Promise<Snapshot> {
  const key = `${inst.symbol}:${month}`, known = recent.get(key);
  if (known && Date.now() - known.at < SHARED_MS) return known.job;
  const job = month === 'FUT' ? snapshot(inst, 'futures') : snapshot(inst, 'options', month);
  job.catch(() => recent.delete(key));
  if (recent.size >= 100) recent.delete(recent.keys().next().value ?? '');
  recent.set(key, { at: Date.now(), job });
  return job;
}

/** Adds what the exchange pays for these contract months to an NSE or BSE quote. A month that does not
 *  answer simply has no prices, and `hasContractPrice` then stops the order. Only without any approved
 *  source does the calculated price stay. */
export async function withExchangePrices(quote: FnoServerQuote, inst: FnoInstrument, contracts: { kind: LegSpec['kind']; expiry: string }[]): Promise<FnoServerQuote> {
  if (inst.exchange === 'MCX' || source.id === 'unconfigured' || !contracts.length) return quote;
  const months = [...new Set(contracts.map(c => (c.kind === 'future' ? 'FUT' : c.expiry)))];
  const snapshots = await Promise.all(months.map(month => sharedSnapshot(inst, month).catch(e => {
    console.warn('exchange prices unavailable', inst.symbol, month, e instanceof Error ? e.message : e);
    return null;
  })));
  const prices = { ...quote.listed?.prices };
  let tradedAt = 0;
  for (const row of snapshots.flatMap(s => s?.contracts ?? [])) {
    if (row.ltp !== null && row.ltp > 0) prices[keyOf(row)] = row.ltp;
    tradedAt = Math.max(tradedAt, Date.parse(row.lastTradeAt ?? '') || 0);
  }
  return { ...quote, asOf: Math.max(quote.asOf, tradedAt), listed: { prices, estimated: [] } };
}

/** Exchange close that an MCX position settles against. Null keeps the position open for the next run. */
export async function exchangeSettlementClose(inst: FnoInstrument, ymd: string, position: Pick<FnoPosition, 'expiry' | 'legs'>): Promise<number | null> {
  if (source.id !== SOURCE_ID) return null;
  return fetchCommoditySettlement(commodityContractId(inst.symbol, position.legs[0], position.expiry), ymd);
}
