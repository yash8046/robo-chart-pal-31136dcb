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

import { type SourceAdapter } from './adapter.ts';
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
  GOLD: 'gold',
  SILVER: 'silver',
  CRUDEOIL: 'crudeoil',
  NATURALGAS: 'naturalgas',
  COPPER: 'copper',
};

const COMMODITY_SYMBOLS = new Set(['GOLD', 'SILVER', 'CRUDEOIL', 'NATURALGAS', 'COPPER']);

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
        category: COMMODITY_SYMBOLS.has(symbol) ? 'commodity' as const : indices.has(symbol) ? 'index' as const : 'equity' as const,
        enabled: true,
      }));
      discoveryCache = { until: Date.now() + 3600_000, items };
      return items;
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const searchId = searchIdFor(instrument.symbol);
      if (!searchId) throw new SourceError('schema_changed', `No Groww mapping for ${instrument.symbol}.`);

      if (kind === 'futures') {
        // The Groww SSR options page does not include futures prices.
        // A licensed proxy (FNO_PROXY_URL) is required for live futures data.
        throw new SourceError('unavailable', 'Futures live prices are not available from the Groww web source. Configure a licensed data proxy.');
      }

      // MCX commodities live at a different URL path.
      const isCommodity = COMMODITY_SYMBOLS.has(instrument.symbol) || instrument.category === 'commodity';
      const url = isCommodity
        ? `https://groww.in/commodities/${encodeURIComponent(searchId)}`
        : `https://groww.in/options/${encodeURIComponent(searchId)}`;
      const html = await fetchPage(url);
      const data = extractSSRData(html);
      return normalizeGrowwOptions(data, instrument, SOURCE_ID, ingestedAt);
    },
  };
}
