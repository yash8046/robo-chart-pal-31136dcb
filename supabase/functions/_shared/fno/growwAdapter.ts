/**
 * Groww adapter for the fno-live edge function.
 *
 * Captured against groww.in (built-in browser pane, 2026-11-25) — this is what
 * the web client actually serves, not guesses:
 *
 *   1. Option chain is NOT a REST endpoint. Groww renders it server-side inside
 *      `/options/<slug>` as `__NEXT_DATA__.props.pageProps.data.optionChain`
 *      with `optionContracts[]` (each has { ce, pe, strikePrice }) and
 *      `aggregatedDetails` ({ currentExpiry, expiryDates, lotSize, freezeQty }).
 *      Each leg carries { growwContractId, token, marketLot, liveData, greeks }.
 *      strikePrice is paise (×100).
 *
 *   2. Live refresh of LTP/OI uses a POST with a plain JSON-array body:
 *        POST /v1/api/stocks_fo_data/v1/tr_live_prices/exchange/{E}/segment/FNO/latest_prices_batch
 *        Body: ["NIFTY26D0126500CE","NIFTY26D0126500PE", ...]
 *      Response: { "<growwContractId>": { type:"LIVE_PRICE", ltp, openInterest, volume, ... } }.
 *      Commodity batch endpoint is `/v1/api/commodity_fo/.../latest_prices_batch`.
 *
 *   3. Index spot: GET /v1/api/stocks_data/v1/accord_points/exchange/{E}/segment/CASH/latest_indices_ohlc/{SYMBOL}
 *      returns `{ value, close, dayChange, dayChangePerc, ..., type:"LIVE_INDEX" }`.
 *
 *   4. Futures: SSR at `/futures/<slug>`. `pageProps.contractData` has
 *      { underlyingAsset.livePrice, contractDetails (front month), futures[] (others) }.
 *
 * Working slugs today: nifty, sp-bse-sensex, sp-bse-bankex. Other indices (BANKNIFTY,
 * FINNIFTY, MIDCPNIFTY) and MCX commodities are NOT reliably served by Groww's public
 * surface — the SSR pages return 0 contracts, likely because Groww rolls out option-chain
 * UI per segment. For those instruments the adapter returns `unavailable` (per AGENTS.md:
 * no fabricated prices); configure FNO_PROXY_URL + licensed rights for coverage beyond
 * the three working indices.
 *
 * NOT a licensed data feed. Groww can block or reshape these responses at any time.
 *
 * Optional env:
 *   GROWW_TIMEOUT_MS       – request timeout (default 15000, max 30000)
 *   GROWW_MIN_INTERVAL     – min seconds between fetches per instrument (default 30)
 *   GROWW_DISABLED         – 'true' to force the source off (operational kill)
 */

import { type SourceAdapter } from './adapter.ts';
import { SourceError, type Contract, type ContractKind, type Instrument, type Rights, type Snapshot, type Underlying } from './model.ts';

const SOURCE_ID = 'groww-api';

interface GrowwInstrument {
  symbol: string;              // our canonical symbol (NIFTY, SENSEX, …)
  name: string;
  slug: string;                // Groww's URL slug (nifty, sp-bse-sensex, …)
  category: 'index' | 'equity' | 'commodity';
  exchange: 'NSE' | 'BSE' | 'MCX';
  chainVerified: boolean;      // true when Groww's SSR serves this chain reliably
}

// Only instruments whose chain SSR we have verified return live data. For the rest,
// discovery still lists them (so the UI can show the picker) but a fetch returns
// `unavailable` with a clear message rather than fake model prices.
const GROWW_INSTRUMENTS: GrowwInstrument[] = [
  { symbol: 'NIFTY',       name: 'Nifty 50',                    slug: 'nifty',          category: 'index',     exchange: 'NSE', chainVerified: true  },
  { symbol: 'SENSEX',      name: 'BSE Sensex',                  slug: 'sp-bse-sensex',  category: 'index',     exchange: 'BSE', chainVerified: true  },
  { symbol: 'BANKEX',      name: 'BSE Bankex',                  slug: 'sp-bse-bankex',  category: 'index',     exchange: 'BSE', chainVerified: true  },
  { symbol: 'BANKNIFTY',   name: 'Nifty Bank',                  slug: 'banknifty',      category: 'index',     exchange: 'NSE', chainVerified: false },
  { symbol: 'FINNIFTY',    name: 'Nifty Financial Services',    slug: 'finnifty',       category: 'index',     exchange: 'NSE', chainVerified: false },
  { symbol: 'MIDCPNIFTY',  name: 'Nifty Midcap Select',         slug: 'midcpnifty',     category: 'index',     exchange: 'NSE', chainVerified: false },
  { symbol: 'GOLD',        name: 'Gold',                        slug: 'mcx_gold',       category: 'commodity', exchange: 'MCX', chainVerified: false },
  { symbol: 'SILVER',      name: 'Silver',                      slug: 'mcx_silver',     category: 'commodity', exchange: 'MCX', chainVerified: false },
  { symbol: 'CRUDEOIL',    name: 'Crude Oil',                   slug: 'mcx_crudeoil',   category: 'commodity', exchange: 'MCX', chainVerified: false },
  { symbol: 'NATURALGAS',  name: 'Natural Gas',                 slug: 'mcx_naturalgas', category: 'commodity', exchange: 'MCX', chainVerified: false },
  { symbol: 'COPPER',      name: 'Copper',                      slug: 'mcx_copper',     category: 'commodity', exchange: 'MCX', chainVerified: false },
];

const BASE = 'https://groww.in';
const HEADERS_PAGE: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': 'https://groww.in/',
};
const HEADERS_JSON: Record<string, string> = {
  'User-Agent': HEADERS_PAGE['User-Agent'],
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

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** Groww consistently reports option strikes as paise (×100). */
const unpaise = (strikeRaw: number): number => strikeRaw / 100;

export function createGrowwAdapter(): SourceAdapter {
  const timeoutMs = intEnv('GROWW_TIMEOUT_MS', 15000, 5000, 30000);
  const minInterval = intEnv('GROWW_MIN_INTERVAL', 30, 10, 86400);

  const rights: Rights = {
    evidence: 'Groww public web endpoints (SSR option-chain pages + batch live-prices POST + accord_points index OHLC). Same surface the groww.in web client uses — no login, no API key. Not a licensed feed; may break without notice.',
    automatedAccess: true,
    display: true,
    storage: true,
    delayed: false,
    historical: false,
    minIntervalSeconds: minInterval,
  };

  async function fetchText(url: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(url, { headers: HEADERS_PAGE, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new SourceError('unavailable', `Groww page request failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    if (res.status === 429) throw new SourceError('rate_limited', 'Groww rate limit reached.');
    if (res.status === 401 || res.status === 403) throw new SourceError('restricted', 'Groww access restricted.');
    if (res.status >= 500) throw new SourceError('unavailable', 'Groww server error.');
    if (res.status === 404) throw new SourceError('schema_changed', 'Groww page moved.');
    if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected Groww status ${res.status}.`);
    return res.text();
  }

  async function postJson<T>(url: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { ...HEADERS_JSON, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new SourceError('unavailable', `Groww batch POST failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    if (res.status === 429) throw new SourceError('rate_limited', 'Groww rate limit reached.');
    if (res.status === 401 || res.status === 403) throw new SourceError('restricted', 'Groww access restricted.');
    if (res.status >= 500) throw new SourceError('unavailable', 'Groww server error.');
    if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected Groww POST status ${res.status}.`);
    const text = await res.text();
    try { return JSON.parse(text) as T; }
    catch { throw new SourceError('schema_changed', 'Groww returned non-JSON on batch endpoint.'); }
  }

  async function getJson<T>(url: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, { headers: HEADERS_JSON, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new SourceError('unavailable', `Groww request failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    if (res.status === 429) throw new SourceError('rate_limited', 'Groww rate limit reached.');
    if (res.status === 401 || res.status === 403) throw new SourceError('restricted', 'Groww access restricted.');
    if (res.status >= 500) throw new SourceError('unavailable', 'Groww server error.');
    if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected Groww status ${res.status}.`);
    const text = await res.text();
    try { return JSON.parse(text) as T; }
    catch { throw new SourceError('schema_changed', 'Groww returned non-JSON.'); }
  }

  function extractNextData(html: string): Record<string, unknown> | null {
    // __NEXT_DATA__ is a single <script id="__NEXT_DATA__" ...>…</script> JSON blob.
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) return null;
    try {
      const parsed = JSON.parse(match[1]) as Record<string, unknown>;
      const props = asRecord(parsed.props);
      return asRecord(props.pageProps);
    } catch {
      return null;
    }
  }

  // ── option chain ────────────────────────────────────────────────────
  async function fetchOptionChain(info: GrowwInstrument, ingestedAt: string, exchangeAt: string): Promise<Snapshot> {
    if (!info.chainVerified) {
      // AGENTS.md: unavailable, not fabricated. The UI falls back to analytical model prices with a clear badge.
      throw new SourceError('unavailable', `${info.name} option chain is not available on the free Groww surface; configure a licensed FNO_PROXY_URL for live coverage.`);
    }

    const html = await fetchText(`${BASE}/options/${info.slug}`);
    const pageProps = extractNextData(html);
    const data = asRecord(pageProps?.data);
    const chain = asRecord(data.optionChain);
    const contractsRaw = Array.isArray(chain.optionContracts) ? (chain.optionContracts as unknown[]) : [];
    const agg = asRecord(chain.aggregatedDetails);
    if (!contractsRaw.length) {
      throw new SourceError('unavailable', `Groww served no option contracts for ${info.symbol}; the chain may be gated or Groww is throttling. Showing model prices.`);
    }
    const currentExpiry = typeof agg.currentExpiry === 'string' ? (agg.currentExpiry as string) : null;
    const expiryDates = Array.isArray(agg.expiryDates) ? (agg.expiryDates as string[]).filter(e => typeof e === 'string') : [];
    const chainLot = num(agg.lotSize);

    const contracts: Contract[] = [];
    for (const row of contractsRaw) {
      const r = asRecord(row);
      const strikeRaw = num(r.strikePrice ?? r.strike_price);
      if (strikeRaw === null) continue;
      const strike = unpaise(strikeRaw);
      for (const side of ['CE', 'PE'] as const) {
        const legKey = side === 'CE' ? 'ce' : 'pe';
        const leg = asRecord(r[legKey]);
        if (!Object.keys(leg).length) continue;
        const live = asRecord(leg.liveData ?? leg.live_data);
        const greeks = asRecord(leg.greeks);
        const ltp = num(live.ltp ?? leg.ltp);
        const oi = num(live.oi ?? live.openInterest ?? leg.oi ?? leg.openInterest);
        if (ltp === null && oi === null) continue;
        const prevOI = num(live.prevOI ?? live.prevOpenInterest);
        const ivRaw = num(greeks.iv ?? leg.iv ?? leg.impliedVolatility);
        const iv = ivRaw === null ? null : ivRaw > 2 ? ivRaw / 100 : ivRaw;
        const contractId = typeof leg.growwContractId === 'string' ? (leg.growwContractId as string)
          : typeof leg.token === 'string' ? (leg.token as string)
          : `${info.symbol}-${currentExpiry}-${strike}-${side}`;
        contracts.push({
          id: contractId,
          underlying: info.symbol,
          expiry: currentExpiry ?? expiryDates[0] ?? '',
          kind: 'options',
          strike,
          optionType: side,
          ltp,
          previousClose: num(live.close),
          change: num(live.dayChange),
          changePercent: num(live.dayChangePerc),
          bid: null,
          ask: null,
          volume: num(live.volume),
          oi,
          oiChange: oi !== null && prevOI !== null ? oi - prevOI : num(live.oiDayChange),
          iv,
          lotSize: num(leg.marketLot ?? leg.market_lot) ?? chainLot ?? null,
          exchangeAt,
          ingestedAt,
          source: SOURCE_ID,
          quality: ltp === null ? 'partial' : 'validated',
        });
      }
    }

    if (!contracts.length) throw new SourceError('unavailable', `${info.symbol} chain parsed but no complete CE/PE rows.`);
    contracts.sort((a, b) => a.expiry.localeCompare(b.expiry) || (a.strike ?? 0) - (b.strike ?? 0));

    // Spot: accord_points gives the authoritative index value.
    let spot: number | null = null;
    try {
      const spotPayload = await getJson<Record<string, unknown>>(
        `${BASE}/v1/api/stocks_data/v1/accord_points/exchange/${info.exchange}/segment/CASH/latest_indices_ohlc/${info.symbol}`,
      );
      spot = num(spotPayload.value ?? spotPayload.indexIndicativePrice ?? spotPayload.close);
    } catch { spot = null; }

    const underlying: Underlying = {
      exchange: info.exchange === 'MCX' ? 'MCX' : 'NSE', // normalize BSE → NSE segment for existing callers
      symbol: info.symbol,
      name: info.name,
      category: info.category,
      lastPrice: spot,
      marketStatus: 'unknown',
      lastSuccessfulUpdate: ingestedAt,
    };
    return {
      source: SOURCE_ID, kind: 'options', exchangeAt, ingestedAt,
      underlying, contracts,
      quality: contracts.every(c => c.quality === 'validated') ? 'validated' : 'partial',
      rejectedRows: 0,
    };
  }

  // ── futures ──────────────────────────────────────────────────────────
  interface FuturesLive { ltp?: unknown; openInterest?: unknown; prevOpenInterest?: unknown; volume?: unknown; dayChange?: unknown; dayChangePerc?: unknown; close?: unknown; oiDayChange?: unknown }
  interface FuturesEntry { contract?: string; growwContractId?: string; expiry?: string; livePrice?: FuturesLive; marketLot?: number }
  interface FuturesContractData {
    underlyingAsset?: { livePrice?: { value?: unknown; ltp?: unknown; close?: unknown; symbol?: unknown } };
    contractDetails?: { growwContractId?: string; expiry?: string; lotSize?: number; exchange?: string };
    livePrice?: FuturesLive;
    futures?: FuturesEntry[];
  }

  async function fetchFutures(info: GrowwInstrument, ingestedAt: string, exchangeAt: string): Promise<Snapshot> {
    const html = await fetchText(`${BASE}/futures/${info.slug}`);
    const pageProps = extractNextData(html);
    const contractData = pageProps?.contractData as FuturesContractData | undefined;
    if (!contractData) throw new SourceError('unavailable', `No Groww futures page for ${info.symbol}.`);

    const spot = num(contractData.underlyingAsset?.livePrice?.value ?? contractData.underlyingAsset?.livePrice?.ltp ?? contractData.underlyingAsset?.livePrice?.close);
    const contracts: Contract[] = [];

    const pushFuture = (id: string | undefined, expiry: string | undefined, live: FuturesLive | undefined, lot: number | undefined) => {
      if (!id || !expiry) return;
      const expiryIso = expiry.length >= 10 ? expiry.slice(0, 10) : expiry;
      const ltp = num(live?.ltp);
      if (ltp === null) return;
      const oi = num(live?.openInterest);
      const prevOi = num(live?.prevOpenInterest);
      contracts.push({
        id,
        underlying: info.symbol,
        expiry: expiryIso,
        kind: 'futures',
        strike: null,
        optionType: null,
        ltp,
        previousClose: num(live?.close),
        change: num(live?.dayChange),
        changePercent: num(live?.dayChangePerc),
        bid: null,
        ask: null,
        volume: num(live?.volume),
        oi,
        oiChange: oi !== null && prevOi !== null ? oi - prevOi : num(live?.oiDayChange),
        iv: null,
        lotSize: num(lot ?? null) ?? num(contractData.contractDetails?.lotSize) ?? null,
        exchangeAt,
        ingestedAt,
        source: SOURCE_ID,
        quality: 'validated',
      });
    };

    // Front month lives at .contractDetails / .livePrice; others at .futures[].
    pushFuture(
      contractData.contractDetails?.growwContractId,
      contractData.contractDetails?.expiry,
      contractData.livePrice,
      contractData.contractDetails?.lotSize,
    );
    for (const f of contractData.futures ?? []) {
      pushFuture(f.growwContractId ?? f.contract, f.expiry, f.livePrice, f.marketLot);
    }
    if (!contracts.length) throw new SourceError('unavailable', `${info.symbol} futures page had no live contracts.`);
    contracts.sort((a, b) => a.expiry.localeCompare(b.expiry));

    const underlying: Underlying = {
      exchange: info.exchange === 'MCX' ? 'MCX' : 'NSE',
      symbol: info.symbol,
      name: info.name,
      category: info.category,
      lastPrice: spot,
      marketStatus: 'unknown',
      lastSuccessfulUpdate: ingestedAt,
    };
    return {
      source: SOURCE_ID, kind: 'futures', exchangeAt, ingestedAt,
      underlying, contracts,
      quality: 'validated', rejectedRows: 0,
    };
  }

  return {
    id: SOURCE_ID,
    rights,
    testOnly: false,

    discover(): Promise<Instrument[]> {
      return Promise.resolve(GROWW_INSTRUMENTS.map(i => ({
        symbol: i.symbol,
        name: i.name,
        category: i.category,
        enabled: i.chainVerified,
      })));
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const info = GROWW_INSTRUMENTS.find(i => i.symbol === instrument.symbol);
      if (!info) throw new SourceError('schema_changed', `No Groww mapping for ${instrument.symbol}.`);
      const exchangeAt = new Date().toISOString();
      return kind === 'options' ? fetchOptionChain(info, ingestedAt, exchangeAt) : fetchFutures(info, ingestedAt, exchangeAt);
    },
  };
}
