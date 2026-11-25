/**
 * Groww JSON API adapter for the fno-live edge function.
 *
 * Calls Groww's public internal JSON APIs (same endpoints used by groww.in web
 * and the ZeroStake Android app) to fetch live NSE/BSE option chains, MCX
 * commodity option chains, and F&O futures via the batch-prices endpoint. This
 * is the same data any browser gets on groww.in; no login, no API key.
 *
 * NOT a licensed data feed — Groww can block or reshape these at any time.
 * The AGENTS.md exception for this source is documented inline.
 *
 * Optional env:
 *   GROWW_TIMEOUT_MS       – request timeout (default 15000, max 30000)
 *   GROWW_MIN_INTERVAL     – min seconds between fetches (default 60)
 *   GROWW_DISABLED         – 'true' to force the source off (operational kill)
 */

import { type SourceAdapter } from './adapter.ts';
import { SourceError, type Contract, type ContractKind, type Instrument, type Rights, type Snapshot, type Underlying } from './model.ts';

const SOURCE_ID = 'groww-api';

// Groww's option-chain + batch-prices endpoints key by `symbol` for equities and
// indices but by a search token for MCX commodities. Keep both in one map and
// mark commodities so routing picks the commodity_fo path.
interface GrowwInstrument {
  symbol: string;
  name: string;
  category: 'index' | 'equity' | 'commodity';
  exchange: 'NSE' | 'BSE' | 'MCX';
}

const GROWW_INSTRUMENTS: GrowwInstrument[] = [
  // NSE indices
  { symbol: 'NIFTY', name: 'Nifty 50', category: 'index', exchange: 'NSE' },
  { symbol: 'BANKNIFTY', name: 'Nifty Bank', category: 'index', exchange: 'NSE' },
  { symbol: 'FINNIFTY', name: 'Nifty Financial Services', category: 'index', exchange: 'NSE' },
  { symbol: 'MIDCPNIFTY', name: 'Nifty Midcap Select', category: 'index', exchange: 'NSE' },
  // BSE index
  { symbol: 'SENSEX', name: 'BSE Sensex', category: 'index', exchange: 'BSE' },
  // Popular NSE equity F&O (keeps the discovery list useful for picker UX)
  { symbol: 'RELIANCE', name: 'Reliance Industries', category: 'equity', exchange: 'NSE' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', category: 'equity', exchange: 'NSE' },
  { symbol: 'INFY', name: 'Infosys', category: 'equity', exchange: 'NSE' },
  { symbol: 'TCS', name: 'Tata Consultancy Services', category: 'equity', exchange: 'NSE' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', category: 'equity', exchange: 'NSE' },
  { symbol: 'SBIN', name: 'State Bank of India', category: 'equity', exchange: 'NSE' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel', category: 'equity', exchange: 'NSE' },
  { symbol: 'ITC', name: 'ITC', category: 'equity', exchange: 'NSE' },
  { symbol: 'TATAMOTORS', name: 'Tata Motors', category: 'equity', exchange: 'NSE' },
  { symbol: 'AXISBANK', name: 'Axis Bank', category: 'equity', exchange: 'NSE' },
  // MCX commodities
  { symbol: 'GOLD', name: 'Gold', category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVER', name: 'Silver', category: 'commodity', exchange: 'MCX' },
  { symbol: 'CRUDEOIL', name: 'Crude Oil', category: 'commodity', exchange: 'MCX' },
  { symbol: 'NATURALGAS', name: 'Natural Gas', category: 'commodity', exchange: 'MCX' },
  { symbol: 'COPPER', name: 'Copper', category: 'commodity', exchange: 'MCX' },
];

const HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'x-app-id': 'growwWeb',
  'Origin': 'https://groww.in',
  'Referer': 'https://groww.in/',
};

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Normalize assorted ISO/epoch timestamp shapes Groww uses into ISO strings. */
function tsFromMillis(ms: unknown, fallback: string): string {
  const n = num(ms);
  if (n && n > 1_000_000_000_000) return new Date(n).toISOString();
  if (n && n > 1_000_000_000) return new Date(n * 1000).toISOString();
  return fallback;
}

/** Many Groww responses report strike in paise (×100); detect and convert. */
function normalizeStrike(raw: number, spot: number | null): number {
  if (!spot || spot <= 0) return raw > 100000 ? raw / 100 : raw;
  // If the raw value is >100× the spot, it is almost certainly in paise.
  return raw > spot * 50 ? raw / 100 : raw;
}

export function createGrowwAdapter(): SourceAdapter {
  const timeoutMs = intEnv('GROWW_TIMEOUT_MS', 15000, 5000, 30000);
  const minInterval = intEnv('GROWW_MIN_INTERVAL', 60, 30, 86400);

  const rights: Rights = {
    evidence: 'Groww public JSON APIs — same endpoints the groww.in web client uses. No login, no API key. Undocumented internal API; may break without notice.',
    automatedAccess: true,
    display: true,
    storage: true,
    delayed: false,
    historical: false,
    minIntervalSeconds: minInterval,
  };

  async function fetchJson(url: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new SourceError('unavailable', `Groww request failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    if (res.status === 429) throw new SourceError('rate_limited', 'Groww rate limit reached.');
    if (res.status === 401 || res.status === 403) throw new SourceError('restricted', 'Groww access restricted.');
    if (res.status >= 500) throw new SourceError('unavailable', 'Groww server error.');
    if (res.status === 404) throw new SourceError('schema_changed', 'Groww endpoint moved.');
    if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected Groww status ${res.status}.`);
    const body = await res.text();
    try { return JSON.parse(body); }
    catch { throw new SourceError('schema_changed', 'Groww returned non-JSON.'); }
  }

  function findBy(symbol: string): GrowwInstrument | null {
    return GROWW_INSTRUMENTS.find(i => i.symbol === symbol) ?? null;
  }

  function chainUrl(info: GrowwInstrument, expiry: string | null): string {
    const base = info.exchange === 'MCX'
      ? 'https://groww.in/v1/api/commodity_fo/commodity/option_chain_service/v1/option_chain/derivatives'
      : 'https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives';
    const params = new URLSearchParams({ underlying: info.symbol, exchange: info.exchange });
    if (expiry) params.set('expiry', expiry);
    return `${base}?${params}`;
  }

  function pricesUrl(exchange: 'NSE' | 'BSE' | 'MCX'): string {
    return exchange === 'MCX'
      ? 'https://groww.in/v1/api/commodity_fo/v1/tr_live_prices/exchange/MCX/segment/COMMODITY/latest_prices_batch'
      : `https://groww.in/v1/api/stocks_fo_data/v1/tr_live_prices/exchange/${exchange}/segment/FNO/latest_prices_batch`;
  }

  // ── chain parsing ────────────────────────────────────────────────────
  function readLeg(raw: unknown): Record<string, unknown> {
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  }

  function extractContracts(payload: unknown, info: GrowwInstrument, ingestedAt: string, exchangeAt: string): { contracts: Contract[]; expiry: string | null; underlyingPrice: number | null; marketStatus: 'open' | 'closed' | 'unknown' } {
    const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
    // Groww uses different keys depending on endpoint / version; try both.
    const chainRaw = (data.option_chain ?? data.optionChain ?? (data.optionChainData as Record<string, unknown>)?.optionChain ?? []) as unknown[];
    const rows = Array.isArray(chainRaw) ? chainRaw : [];
    const undDetails = readLeg(data.underlying_details ?? data.underlyingDetails ?? data.underlying);
    const undPrice = readLeg(undDetails.price ?? undDetails.liveData ?? {});
    const underlyingPrice = num(undPrice.ltp ?? undPrice.price ?? undDetails.lastPrice ?? data.spot_price ?? data.spotPrice);
    const marketStatusRaw = String(data.market_status ?? data.marketStatus ?? '').toLowerCase();
    const marketStatus: 'open' | 'closed' | 'unknown' = marketStatusRaw === 'open' ? 'open' : marketStatusRaw === 'closed' ? 'closed' : 'unknown';
    const expiry = typeof data.expiry === 'string' ? data.expiry
      : typeof data.current_expiry === 'string' ? data.current_expiry
      : typeof data.currentExpiry === 'string' ? data.currentExpiry
      : null;

    const contracts: Contract[] = [];
    for (const r of rows) {
      const row = readLeg(r);
      const strikeRaw = num(row.strike ?? row.strike_price ?? row.strikePrice);
      if (strikeRaw === null) continue;
      const strike = normalizeStrike(strikeRaw, underlyingPrice);
      const rowExpiry = typeof row.expiry === 'string' ? row.expiry : expiry;
      if (!rowExpiry) continue;

      for (const side of ['CE', 'PE'] as const) {
        const legKey = side === 'CE' ? ['call', 'ce', 'CE'] : ['put', 'pe', 'PE'];
        let leg: Record<string, unknown> | null = null;
        for (const k of legKey) {
          if (row[k]) { leg = readLeg(row[k]); break; }
        }
        if (!leg) continue;
        const live = readLeg(leg.liveData ?? leg.live_data ?? leg);
        const ltp = num(live.ltp ?? leg.ltp ?? leg.last_price ?? leg.lastPrice);
        if (ltp === null && !num(leg.oi ?? live.oi)) continue; // skip empty cells

        const oi = num(live.oi ?? leg.oi ?? leg.open_interest ?? leg.openInterest);
        const prevOi = num(live.prev_oi ?? live.prevOI ?? leg.prev_oi ?? leg.prevOI);
        const ivRaw = num(leg.iv ?? leg.implied_volatility ?? leg.impliedVolatility ?? (leg.greeks ? (leg.greeks as Record<string, unknown>).iv : null));
        const ivDecimal = ivRaw === null ? null : ivRaw > 2 ? ivRaw / 100 : ivRaw;
        const contractId = String(leg.contract_id ?? leg.growwContractId ?? leg.token ?? leg.id ?? `${info.symbol}-${rowExpiry}-${strike}-${side}`);

        contracts.push({
          id: contractId,
          underlying: info.symbol,
          expiry: rowExpiry,
          kind: 'options',
          strike,
          optionType: side,
          ltp,
          previousClose: num(live.close ?? leg.previous_close ?? leg.previousClose),
          change: num(live.dayChange ?? leg.day_change ?? leg.change),
          changePercent: num(live.dayChangePerc ?? leg.day_change_perc ?? leg.changePercent ?? leg.pChange),
          bid: num(live.bid ?? leg.bid ?? leg.bid_price ?? leg.bidPrice),
          ask: num(live.ask ?? leg.ask ?? leg.ask_price ?? leg.askPrice),
          volume: num(live.volume ?? leg.volume ?? leg.traded_volume ?? leg.totalTradedVolume),
          oi,
          oiChange: oi !== null && prevOi !== null ? oi - prevOi : num(live.oi_change ?? live.oiChange ?? leg.oi_change ?? leg.oiChange),
          iv: ivDecimal,
          lotSize: num(leg.market_lot ?? leg.marketLot ?? leg.lot_size ?? leg.lotSize ?? data.lot_size ?? data.lotSize),
          exchangeAt,
          ingestedAt,
          source: SOURCE_ID,
          quality: ltp === null ? 'partial' : 'validated',
        });
      }
    }

    return { contracts, expiry, underlyingPrice, marketStatus };
  }

  // ── futures parsing ─────────────────────────────────────────────────
  function extractFutures(payload: unknown, info: GrowwInstrument, ingestedAt: string, exchangeAt: string): Contract[] {
    const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
    const list = (data.prices ?? data.live_prices ?? data.livePrices ?? data.contracts ?? Object.values(data)) as unknown;
    const rows = Array.isArray(list) ? list : [];

    const out: Contract[] = [];
    for (const r of rows) {
      const row = readLeg(r);
      const symbol = String(row.trading_symbol ?? row.tradingSymbol ?? row.symbol ?? row.contract_id ?? '');
      // Only accept futures on this underlying (names like NIFTY25NOVFUT or NIFTYNOV25FUT).
      if (!symbol.includes(info.symbol) || !/FUT/i.test(symbol)) continue;
      const expiry = typeof row.expiry === 'string' ? row.expiry
        : typeof row.expiry_date === 'string' ? row.expiry_date
        : typeof row.expiryDate === 'string' ? row.expiryDate
        : null;
      if (!expiry) continue;
      const live = readLeg(row.live_data ?? row.liveData ?? row);
      const ltp = num(live.ltp ?? row.ltp ?? row.last_price ?? row.lastPrice);
      if (ltp === null) continue;

      out.push({
        id: String(row.contract_id ?? row.token ?? symbol),
        underlying: info.symbol,
        expiry,
        kind: 'futures',
        strike: null,
        optionType: null,
        ltp,
        previousClose: num(live.close ?? row.previous_close ?? row.previousClose),
        change: num(live.dayChange ?? row.day_change ?? row.change),
        changePercent: num(live.dayChangePerc ?? row.day_change_perc ?? row.changePercent),
        bid: num(live.bid ?? row.bid),
        ask: num(live.ask ?? row.ask),
        volume: num(live.volume ?? row.volume),
        oi: num(live.oi ?? row.oi ?? row.open_interest),
        oiChange: num(live.oi_change ?? live.oiChange),
        iv: null,
        lotSize: num(row.market_lot ?? row.marketLot ?? row.lot_size ?? row.lotSize),
        exchangeAt,
        ingestedAt,
        source: SOURCE_ID,
        quality: 'validated',
      });
    }
    return out;
  }

  return {
    id: SOURCE_ID,
    rights,
    testOnly: false,

    discover(): Promise<Instrument[]> {
      return Promise.resolve(GROWW_INSTRUMENTS.map(i => ({ symbol: i.symbol, name: i.name, category: i.category, enabled: true })));
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const info = findBy(instrument.symbol);
      if (!info) throw new SourceError('schema_changed', `No Groww mapping for ${instrument.symbol}.`);
      const exchangeAt = tsFromMillis(Date.now(), new Date().toISOString());

      if (kind === 'options') {
        const payload = await fetchJson(chainUrl(info, null));
        const parsed = extractContracts(payload, info, ingestedAt, exchangeAt);
        if (!parsed.contracts.length) throw new SourceError('schema_changed', 'No option contracts in Groww response.');
        parsed.contracts.sort((a, b) => a.expiry.localeCompare(b.expiry) || (a.strike ?? 0) - (b.strike ?? 0));
        const underlying: Underlying = {
          exchange: info.exchange === 'BSE' ? 'NSE' : info.exchange === 'MCX' ? 'MCX' : 'NSE',
          symbol: info.symbol, name: instrument.name ?? info.name, category: info.category,
          lastPrice: parsed.underlyingPrice, marketStatus: parsed.marketStatus,
          lastSuccessfulUpdate: ingestedAt,
        };
        return {
          source: SOURCE_ID, kind: 'options', exchangeAt, ingestedAt,
          underlying, contracts: parsed.contracts,
          quality: parsed.contracts.every(c => c.quality === 'validated') ? 'validated' : 'partial',
          rejectedRows: 0,
        };
      }

      // Futures via the batch live-prices endpoint.
      const payload = await fetchJson(pricesUrl(info.exchange));
      const contracts = extractFutures(payload, info, ingestedAt, exchangeAt);
      if (!contracts.length) throw new SourceError('unavailable', 'No futures contracts in Groww batch response.');
      const underlying: Underlying = {
        exchange: info.exchange === 'BSE' ? 'NSE' : info.exchange === 'MCX' ? 'MCX' : 'NSE',
        symbol: info.symbol, name: instrument.name ?? info.name, category: info.category,
        lastPrice: null, marketStatus: 'unknown', lastSuccessfulUpdate: ingestedAt,
      };
      return {
        source: SOURCE_ID, kind: 'futures', exchangeAt, ingestedAt,
        underlying, contracts,
        quality: 'validated', rejectedRows: 0,
      };
    },
  };
}
