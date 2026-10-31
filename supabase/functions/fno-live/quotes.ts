export type LiveKind = 'futures' | 'options';
export interface FnoQuote {
  id: string;
  expiry: string;
  kind: LiveKind;
  strike: number | null;
  optionType: 'CE' | 'PE' | null;
  price: number;
  openInterest: number | null;
  volume: number | null;
  lotSize: number | null;
}
export interface FnoSnapshot {
  source: string;
  sourceTimestamp: string;
  fetchedAt: string;
  underlying: string;
  kind: LiveKind;
  quotes: FnoQuote[];
}
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const numeric = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const result = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(result) && result >= 0 ? result : null;
};
const text = (value: unknown) => typeof value === 'string' ? value : '';

/** Contract prices only: never use records.underlyingValue as an option premium. */
export function parseFnoSnapshot(payload: unknown, underlying: string, kind: LiveKind, fetchedAt: string): FnoSnapshot {
  const root = object(payload);
  const quotes: FnoQuote[] = [];
  let sourceTimestamp = '';
  if (Array.isArray(root.data)) {
    sourceTimestamp = text(root.timestamp);
    for (const raw of root.data) {
      const row = object(raw);
      const instrument = text(row.instrumentType);
      if (!(kind === 'futures' ? instrument.startsWith('FUT') : instrument.startsWith('OPT'))) continue;
      const price = numeric(row.lastPrice);
      const expiry = text(row.expiryDate);
      const strike = kind === 'options' ? numeric(row.strikePrice) : null;
      const side = row.optionType === 'CE' || row.optionType === 'PE' ? row.optionType : null;
      if (price === null || price <= 0 || !expiry || (kind === 'options' && (strike === null || !side))) continue;
      quotes.push({ id: text(row.identifier) || `${underlying}:${expiry}:${strike ?? 'FUT'}:${side ?? ''}`, expiry, kind, strike, optionType: side, price, openInterest: numeric(row.openInterest), volume: numeric(row.totalTradedVolume), lotSize: numeric(row.marketLot) });
    }
  } else if (kind === 'options') {
    const records = object(root.records);
    sourceTimestamp = text(records.timestamp);
    for (const raw of Array.isArray(records.data) ? records.data : []) {
      const row = object(raw);
      for (const optionType of ['CE', 'PE'] as const) {
        const leg = object(row[optionType]);
        const price = numeric(leg.lastPrice);
        const strike = numeric(leg.strikePrice ?? row.strikePrice);
        const expiry = text(leg.expiryDate ?? row.expiryDate);
        if (price === null || price <= 0 || strike === null || !expiry) continue;
        quotes.push({ id: text(leg.identifier) || `${underlying}:${expiry}:${strike}:${optionType}`, expiry, strike, optionType, kind, price, openInterest: numeric(leg.openInterest), volume: numeric(leg.totalTradedVolume), lotSize: numeric(leg.marketLot) });
      }
    }
  } else {
    sourceTimestamp = text(root.fut_timestamp) || text(root.opt_timestamp) || text(root.timestamp);
    for (const raw of Array.isArray(root.stocks) ? root.stocks : []) {
      const row = object(raw);
      const metadata = object(row.metadata);
      if (!text(metadata.instrumentType).startsWith('FUT')) continue;
      const price = numeric(metadata.lastPrice);
      const expiry = text(metadata.expiryDate);
      if (price === null || price <= 0 || !expiry) continue;
      const tradeInfo = object(object(row.marketDeptOrderBook).tradeInfo);
      quotes.push({ id: text(metadata.identifier) || `${underlying}:${expiry}:FUT`, expiry, kind, strike: null, optionType: null, price, openInterest: numeric(tradeInfo.openInterest), volume: numeric(metadata.numberOfContractsTraded), lotSize: numeric(tradeInfo.marketLot) });
    }
  }
  if (!sourceTimestamp || !quotes.length) throw new Error('Contract quotes are unavailable from the public source.');
  return { source: 'NSE public market snapshot', sourceTimestamp, fetchedAt, underlying, kind, quotes };
}

const cache = new Map<string, { expires: number; value?: FnoSnapshot; error?: string }>();
const pending = new Map<string, Promise<FnoSnapshot>>();
export async function fetchFnoSnapshot(underlying: string, kind: LiveKind): Promise<FnoSnapshot> {
  const key = `${underlying}:${kind}`;
  const saved = cache.get(key);
  if (saved && saved.expires > Date.now()) {
    if (saved.value) return saved.value;
    throw new Error(saved.error);
  }
  const running = pending.get(key);
  if (running) return running;
  const request = (async () => {
    try {
      const response = await fetch(`https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getSymbolDerivativesData&symbol=${encodeURIComponent(underlying)}`, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Public F&O source unavailable (HTTP ${response.status}).`);
      const value = parseFnoSnapshot(await response.json(), underlying, kind, new Date().toISOString());
      cache.set(key, { expires: Date.now() + 60000, value });
      return value;
    } catch (error) {
      const message = error instanceof Error && error.name === 'TimeoutError'
        ? 'Public F&O source timed out. Try again later.'
        : error instanceof Error && error.message.startsWith('Public F&O')
          ? error.message
          : error instanceof Error && error.message.startsWith('Contract quotes')
            ? error.message
            : 'Public F&O source did not return contract data. Try again later.';
      console.warn('[fno-live] Source request failed', { underlying, kind, reason: message, errorType: error instanceof Error ? error.name : 'Unknown' });
      cache.set(key, { expires: Date.now() + 60000, error: message });
      throw new Error(message);
    } finally { pending.delete(key); }
  })();
  pending.set(key, request);
  return request;
}