import { exchangeTime, isoExpiry, SourceError, type Contract, type ContractKind, type Instrument, type Snapshot } from './model.ts';
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' ? value : '';
export function numberOrNull(value: unknown, signed = false): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean' || typeof value === 'object') return null;
  const result = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(result) && (signed || result >= 0) ? result : null;
}
/** Pure NSE-schema parser; using this parser never authorizes accessing the website. */
export function normalizeNse(payload: unknown, instrument: Instrument, kind: ContractKind, source: string, ingestedAt: string): Snapshot {
  const root = object(payload); const records = object(root.records);
  const exchangeAt = exchangeTime(records.timestamp ?? root.fut_timestamp ?? root.timestamp);
  const ingestion = exchangeTime(ingestedAt);
  if (!exchangeAt || !ingestion || Date.parse(exchangeAt) > Date.parse(ingestion) + 60000) throw new SourceError('schema_changed', 'Missing or invalid exchange timestamp.');
  const contracts: Contract[] = []; let rejectedRows = 0; let missingRows = 0;
  const append = (raw: unknown, fallback: Record<string, unknown>, side: 'CE' | 'PE' | null, stats?: unknown) => {
    const row = object(raw); const info = object(stats ?? row);
    const expiry = isoExpiry(row.expiryDate ?? fallback.expiryDate);
    const strike = kind === 'options' ? numberOrNull(row.strikePrice ?? fallback.strikePrice) : null;
    const id = text(row.identifier);
    const symbol = text(row.underlying);
    if (!expiry || !id || (symbol && symbol !== instrument.symbol) || (kind === 'options' && (strike === null || !side))) { rejectedRows++; return; }
    const rowTime = row.timestamp === undefined ? exchangeAt : exchangeTime(row.timestamp);
    if (!rowTime || Date.parse(rowTime) > Date.parse(ingestion) + 60000) { rejectedRows++; return; }
    const ltp = numberOrNull(row.lastPrice);
    if (ltp === null) missingRows++;
    contracts.push({ id, underlying: instrument.symbol, expiry, kind, strike, optionType: side,
      ltp, previousClose: numberOrNull(row.previousClose), change: numberOrNull(row.change, true),
      changePercent: numberOrNull(row.pChange, true), bid: numberOrNull(row.bidprice ?? row.bidPrice), ask: numberOrNull(row.askPrice ?? row.askprice),
      volume: numberOrNull(row.totalTradedVolume ?? row.numberOfContractsTraded), oi: numberOrNull(info.openInterest),
      oiChange: numberOrNull(info.changeinOpenInterest ?? info.changeInOpenInterest, true), iv: numberOrNull(row.impliedVolatility),
      lotSize: numberOrNull(info.marketLot ?? row.marketLot), exchangeAt: rowTime, ingestedAt: ingestion, source, quality: ltp === null ? 'partial' : 'validated' });
  };
  if (kind === 'options' && Array.isArray(records.data)) {
    for (const raw of records.data) { const row = object(raw); for (const side of ['CE','PE'] as const) if (row[side] !== undefined) append(row[side], row, side); }
  } else if (Array.isArray(root.data)) {
    for (const raw of root.data) {
      const row = object(raw); const type = text(row.instrumentType);
      if (kind === 'futures' ? type.startsWith('FUT') : type.startsWith('OPT')) append(row, {}, row.optionType === 'CE' || row.optionType === 'PE' ? row.optionType : null);
    }
  } else if (kind === 'futures' && Array.isArray(root.stocks)) {
    for (const raw of root.stocks) { const row = object(raw); const meta = object(row.metadata); if (text(meta.instrumentType).startsWith('FUT')) append(meta, {}, null, object(row.marketDeptOrderBook).tradeInfo); }
  } else throw new SourceError('schema_changed', 'Contract response structure changed.');
  if (!contracts.length) throw new SourceError('schema_changed', 'No valid contract identifiers received.');
  if (new Set(contracts.map(row => row.id)).size !== contracts.length) throw new SourceError('schema_changed', 'Duplicate contract identifiers.');
  const status = root.marketStatus;
  return { source, kind, exchangeAt, ingestedAt: ingestion, underlying: { exchange: 'NSE', symbol: instrument.symbol, name: instrument.name, category: instrument.category,
    lastPrice: numberOrNull(records.underlyingValue ?? root.underlyingValue), marketStatus: status === 'open' || status === 'closed' ? status : 'unknown', lastSuccessfulUpdate: ingestion },
    contracts: contracts.sort((a,b) => a.expiry.localeCompare(b.expiry) || (a.strike ?? 0) - (b.strike ?? 0)), quality: rejectedRows || missingRows ? 'partial' : 'validated', rejectedRows };
}