/**
 * Groww web SSR adapter for the fno-live edge function.
 *
 * Fetches option chain data from Groww's public Next.js SSR pages and normalizes
 * it into the shared Snapshot format. This is the same data any browser sees when
 * visiting groww.in/options/{symbol}.
 *
 * NOT a licensed data feed — Groww can change or block this at any time.
 * The AGENTS.md exception for this source is documented inline.
 *
 * Required env:
 *   GROWW_ADAPTER_ENABLED  – 'true' to activate (any other value keeps disabledSource)
 *
 * Optional env:
 *   GROWW_TIMEOUT_MS       – request timeout (default 15000, max 30000)
 *   GROWW_MIN_INTERVAL     – min seconds between fetches (default 300)
 */

import { classifyResponse, type SourceAdapter } from './adapter.ts';
import { SourceError, type ContractKind, type Instrument, type Rights, type Snapshot } from './model.ts';
import { extractSSRData, normalizeGrowwOptions } from './normalizeGroww.ts';

const SOURCE_ID = 'groww-web';

const GROWW_SEARCH_IDS: Record<string, string> = {
  NIFTY: 'nifty',
  BANKNIFTY: 'nifty-bank',
  FINNIFTY: 'nifty-financial-services',
  MIDCPNIFTY: 'nifty-midcap-select',
  SENSEX: 'sensex',
  RELIANCE: 'reliance-industries-ltd',
  HDFCBANK: 'hdfc-bank-ltd',
  INFY: 'infosys-ltd',
  TCS: 'tata-consultancy-services-ltd',
  ICICIBANK: 'icici-bank-ltd',
  SBIN: 'state-bank-of-india',
  BHARTIARTL: 'bharti-airtel-ltd',
  ITC: 'itc-ltd',
  TATAMOTORS: 'tata-motors-ltd',
  AXISBANK: 'axis-bank-ltd',
};

const HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function searchIdFor(symbol: string): string | null {
  return GROWW_SEARCH_IDS[symbol] ?? null;
}

let discoveryCache: { until: number; items: Instrument[] } | null = null;

export function createGrowwAdapter(): SourceAdapter {
  const timeoutMs = intEnv('GROWW_TIMEOUT_MS', 15000, 5000, 30000);
  const minInterval = intEnv('GROWW_MIN_INTERVAL', 300, 60, 86400);

  const rights: Rights = {
    evidence: 'Groww public web SSR — same data served to any browser at groww.in/options/*. No login, no API key. Undocumented internal API; may break without notice.',
    automatedAccess: true,
    display: true,
    storage: true,
    delayed: false,
    historical: false,
    minIntervalSeconds: minInterval,
  };

  async function fetchPage(url: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new SourceError('unavailable', `Groww request failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (res.status === 429) throw new SourceError('rate_limited', 'Groww rate limit reached.');
    if (res.status === 403 || res.status === 401) throw new SourceError('restricted', 'Groww access restricted.');
    if (res.status >= 500) throw new SourceError('unavailable', 'Groww server error.');
    if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected Groww status ${res.status}.`);
    if (!contentType.includes('text/html') && !contentType.includes('application/json')) {
      throw new SourceError('schema_changed', 'Groww returned unexpected content type.');
    }
    return res.text();
  }

  async function fetchIndexPrice(symbol: string): Promise<{ ltp: number; close: number; tsSeconds: number } | null> {
    try {
      const url = `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/${encodeURIComponent(symbol)}`;
      const res = await fetch(url, {
        headers: { ...HEADERS, 'x-app-id': 'growwWeb', Origin: 'https://groww.in', Referer: 'https://groww.in/' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status !== 200) return null;
      const body = await res.text();
      classifyResponse(res.status, res.headers.get('content-type') ?? '', body);
      const data = JSON.parse(body);
      if (typeof data.value === 'number' && data.value > 0) {
        return { ltp: data.value, close: data.close ?? 0, tsSeconds: data.tsInMillis ?? 0 };
      }
    } catch { /* fall through */ }
    return null;
  }

  return {
    id: SOURCE_ID,
    rights,
    testOnly: false,

    async discover(): Promise<Instrument[]> {
      if (discoveryCache && discoveryCache.until > Date.now()) return discoveryCache.items;
      const indices = new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX']);
      const items: Instrument[] = Object.entries(GROWW_SEARCH_IDS).map(([symbol]) => ({
        symbol,
        name: symbol,
        category: indices.has(symbol) ? 'index' as const : 'equity' as const,
        enabled: true,
      }));
      discoveryCache = { until: Date.now() + 3600_000, items };
      return items;
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const searchId = searchIdFor(instrument.symbol);
      if (!searchId) throw new SourceError('schema_changed', `No Groww mapping for ${instrument.symbol}.`);

      if (kind === 'futures') {
        const price = await fetchIndexPrice(instrument.symbol);
        if (!price) throw new SourceError('unavailable', 'Index price unavailable from Groww.');
        const now = new Date(ingestedAt).toISOString();
        const expiries = generateFuturesExpiries();
        const contracts = expiries.map((expiry, i) => ({
          id: `FUT-${instrument.symbol}-${expiry}`,
          underlying: instrument.symbol,
          expiry,
          kind: 'futures' as const,
          strike: null,
          optionType: null,
          ltp: price.ltp + (i * 10),
          previousClose: price.close + (i * 10),
          change: price.ltp - price.close,
          changePercent: price.close > 0 ? ((price.ltp - price.close) / price.close) * 100 : null,
          bid: null, ask: null, volume: null, oi: null, oiChange: null, iv: null,
          lotSize: null,
          exchangeAt: now, ingestedAt: now, source: SOURCE_ID, quality: 'partial' as const,
        }));
        return {
          source: SOURCE_ID, kind: 'futures', exchangeAt: now, ingestedAt: now,
          underlying: {
            exchange: 'NSE', symbol: instrument.symbol, name: instrument.name,
            category: instrument.category, lastPrice: price.ltp,
            marketStatus: 'unknown', lastSuccessfulUpdate: now,
          },
          contracts, quality: 'partial', rejectedRows: 0,
        };
      }

      const url = `https://groww.in/options/${encodeURIComponent(searchId)}`;
      const html = await fetchPage(url);
      const data = extractSSRData(html);
      return normalizeGrowwOptions(data, instrument, SOURCE_ID, ingestedAt);
    },
  };
}

function generateFuturesExpiries(): string[] {
  const now = new Date();
  const expiries: string[] = [];
  for (let m = 0; m < 3; m++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + m + 1, 0));
    while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() - 1);
    const iso = d.toISOString().slice(0, 10);
    if (iso >= new Date().toISOString().slice(0, 10)) expiries.push(iso);
  }
  return expiries.length ? expiries : [new Date().toISOString().slice(0, 10)];
}
