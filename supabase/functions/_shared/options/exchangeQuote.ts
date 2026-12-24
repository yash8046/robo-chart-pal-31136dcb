// MCX practice quote, built from the same contract source the chain and futures list show. MCX expiries
// follow each commodity's own calendar and prices are rupees per exchange lot unit, so neither the
// weekday rule nor the US dollar contract can stand in: when the source is down there is no quote.
import { source } from '../fno/source.ts';
import { requireRights } from '../fno/adapter.ts';
import { contractExpired, DEFAULT_POLICY, SourceError, validSnapshot, type ContractKind, type Snapshot } from '../fno/model.ts';
import { commodityContractId, fetchCommoditySettlement, SOURCE_ID } from '../fno/stocksAdapter.ts';
import { contractKey, type ListedContracts } from './chain.ts';
import { isMarketOpenFor, type FnoInstrument } from './instruments.ts';
import type { FnoPosition } from './ledger.ts';
import type { FnoServerQuote } from './quote.ts';

const TIMEOUT_MS = 8_000;

async function snapshot(inst: FnoInstrument, kind: ContractKind): Promise<Snapshot> {
  requireRights(source, DEFAULT_POLICY);
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SourceError('unavailable', 'Exchange feed timed out.')), TIMEOUT_MS) as unknown as number; });
  try {
    const snap = await Promise.race([source.fetch({ symbol: inst.symbol, name: inst.name, category: 'commodity', enabled: true }, kind, new Date().toISOString()), late]);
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
    listed.prices[contractKey({ kind: row.kind === 'futures' ? 'future' : 'option', strike: row.strike ?? undefined, optionType: row.optionType ?? undefined }, row.expiry)] = row.ltp;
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

/** Exchange close that an MCX position settles against. Null keeps the position open for the next run. */
export async function exchangeSettlementClose(inst: FnoInstrument, ymd: string, position: Pick<FnoPosition, 'expiry' | 'legs'>): Promise<number | null> {
  if (source.id !== SOURCE_ID) return null;
  return fetchCommoditySettlement(commodityContractId(inst.symbol, position.legs[0], position.expiry), ymd);
}
