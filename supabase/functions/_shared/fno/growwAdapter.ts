/**
 * Groww adapter for fno-live — mirrors the exact endpoints the ZeroStake APK
 * calls (confirmed by reversing libapp.so + live capture against groww.in).
 *
 * APIs the APK uses (all unauthenticated, the same ones the web client hits):
 *
 *   Option chain (NSE/BSE, index + equity):
 *     GET /v1/api/option_chain_service/v1/option_chain/derivatives/{searchId}
 *       ?expiry={YYYY-MM-DD}  (optional; omit for current/all)
 *
 *   Option chain (MCX commodities):
 *     GET /v1/api/commodity_fo/commodity/option_chain_service/v1/option_chain/derivatives/{searchId}
 *
 *   Returns one JSON payload with EVERYTHING:
 *     { optionChain: { optionChains: [{ strikePrice, callOption, putOption }],
 *                       expiryDetailsDto: { currentExpiry, expiryDates, expiryLotSize } },
 *       futures:    [...],   // NSE/BSE
 *       futureDtos: [...],   // MCX
 *       livePrice:  {...},   // underlying spot (LIVE_INDEX for indices)
 *       company:    {...} }
 *   strikePrice is paise (×100). Legs carry { growwContractId, token, marketLot,
 *   exchange, ltp, open/high/low/close, dayChange, dayChangePerc, openInterest,
 *   prevOpenInterest, volume, longDisplayName, markers }.
 *
 *   Live refresh (POST with JSON-array body of growwContractIds):
 *     POST /v1/api/stocks_fo_data/v1/tr_live_prices/exchange/{NSE|BSE}/segment/FNO/latest_prices_batch
 *     POST /v1/api/commodity_fo/v1/tr_live_prices/exchange/MCX/segment/COMMODITY/latest_prices_batch
 *
 * The slug Groww expects is the `search_id` with dashes, lowercase (NIFTY →
 * "nifty", BANKNIFTY → "nifty-bank", FINNIFTY → "nifty-financial-services", MCX
 * commodities → "mcx_gold"/"mcx_silver"/…). Using the raw symbol like "NIFTY"
 * returns only an optionChainConfig stub, which is what the previous adapter did.
 *
 * NOT a licensed data feed. Groww can block or reshape these responses.
 *
 * Env:
 *   GROWW_TIMEOUT_MS      – request timeout (default 15000, max 30000)
 *   GROWW_MIN_INTERVAL    – min seconds between fetches per instrument (default 30)
 *   GROWW_DISABLED        – 'true' to force the source off (operational kill)
 */

import { type SourceAdapter } from './adapter.ts';
import { SourceError, type Contract, type ContractKind, type Instrument, type Rights, type Snapshot, type Underlying } from './model.ts';

export const SOURCE_ID = 'groww-api';
const BASE = 'https://groww.in';

interface GrowwInstrument {
  symbol: string;               // canonical symbol (NIFTY, SENSEX, GOLD, …)
  name: string;
  slug: string;                 // Groww searchId (nifty, sp-bse-sensex, mcx_gold, …)
  category: 'index' | 'equity' | 'commodity';
  exchange: 'NSE' | 'BSE' | 'MCX';
}

// Confirmed slug → data mapping from the APK's search endpoints.
export const GROWW_INSTRUMENTS: GrowwInstrument[] = [
  { symbol: 'NIFTY',       name: 'Nifty 50',                   slug: 'nifty',                    category: 'index',     exchange: 'NSE' },
  { symbol: 'BANKNIFTY',   name: 'Nifty Bank',                 slug: 'nifty-bank',               category: 'index',     exchange: 'NSE' },
  { symbol: 'FINNIFTY',    name: 'Nifty Financial Services',   slug: 'nifty-financial-services', category: 'index',     exchange: 'NSE' },
  { symbol: 'MIDCPNIFTY',  name: 'Nifty Midcap Select',        slug: 'nifty-midcap-select',      category: 'index',     exchange: 'NSE' },
  { symbol: 'SENSEX',      name: 'BSE Sensex',                 slug: 'sp-bse-sensex',            category: 'index',     exchange: 'BSE' },
  { symbol: 'BANKEX',      name: 'BSE Bankex',                 slug: 'sp-bse-bankex',            category: 'index',     exchange: 'BSE' },
  // Full MCX catalog — slugs pulled out of ZeroStake's libapp.so. Each one
  // maps to Groww's /commodity_fo/.../derivatives/{slug} endpoint.
  { symbol: 'GOLD',        name: 'Gold (MCX)',                 slug: 'mcx_gold',                 category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDM',       name: 'Gold Mini (MCX)',            slug: 'mcx_goldm',                category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDMINI',    name: 'Gold Mini (MCX)',            slug: 'mcx_goldmini',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDGUINEA',  name: 'Gold Guinea (MCX)',          slug: 'mcx_goldguinea',           category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDPETAL',   name: 'Gold Petal (MCX)',           slug: 'mcx_goldpetal',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDTEN',     name: 'Gold Ten (MCX)',             slug: 'mcx_goldten',              category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVER',      name: 'Silver (MCX)',               slug: 'mcx_silver',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVERM',     name: 'Silver Mini (MCX)',          slug: 'mcx_silverm',              category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVERMINI',  name: 'Silver Mini (MCX)',          slug: 'mcx_silvermini',           category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVERMIC',   name: 'Silver Micro (MCX)',         slug: 'mcx_silvermic',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'COPPER',      name: 'Copper (MCX)',               slug: 'mcx_copper',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'ZINC',        name: 'Zinc (MCX)',                 slug: 'mcx_zinc',                 category: 'commodity', exchange: 'MCX' },
  { symbol: 'ZINCMINI',    name: 'Zinc Mini (MCX)',            slug: 'mcx_zincmini',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'LEAD',        name: 'Lead (MCX)',                 slug: 'mcx_lead',                 category: 'commodity', exchange: 'MCX' },
  { symbol: 'LEADMINI',    name: 'Lead Mini (MCX)',            slug: 'mcx_leadmini',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'ALUMINIUM',   name: 'Aluminium (MCX)',            slug: 'mcx_aluminium',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'ALUMINI',     name: 'Aluminium Mini (MCX)',       slug: 'mcx_alumini',              category: 'commodity', exchange: 'MCX' },
  { symbol: 'NICKEL',      name: 'Nickel (MCX)',               slug: 'mcx_nickel',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'CRUDEOIL',    name: 'Crude Oil (MCX)',            slug: 'mcx_crudeoil',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'CRUDEOILM',   name: 'Crude Oil Mini (MCX)',       slug: 'mcx_crudeoilm',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'NATURALGAS',  name: 'Natural Gas (MCX)',          slug: 'mcx_naturalgas',           category: 'commodity', exchange: 'MCX' },
  { symbol: 'NATGASMINI',  name: 'Natural Gas Mini (MCX)',     slug: 'mcx_natgasmini',           category: 'commodity', exchange: 'MCX' },
  { symbol: 'COTTON',      name: 'Cotton (MCX)',               slug: 'mcx_cotton',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'KAPAS',       name: 'Kapas (MCX)',                slug: 'mcx_kapas',                category: 'commodity', exchange: 'MCX' },
  { symbol: 'MENTHAOIL',   name: 'Mentha Oil (MCX)',           slug: 'mcx_menthaoil',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'CARDAMOM',    name: 'Cardamom (MCX)',             slug: 'mcx_cardamom',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'MCXBULLDEX',  name: 'MCX Bulldex',                slug: 'mcx_mcxbulldex',           category: 'index',     exchange: 'MCX' },
  { symbol: 'MCXMETLDEX',  name: 'MCX Metldex',                slug: 'mcx_mcxmetldex',           category: 'index',     exchange: 'MCX' },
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

function floatEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

const MONTH_INDEX: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

/** Parses Groww's "29 Dec '26" / "29 Dec 2026" / "2026-12-29T…" expiry
 *  shapes to the canonical YYYY-MM-DD so validSnapshot's isoExpiry accepts
 *  them. Returns null when the input is not recognisable. */
export function parseGrowwFuturesExpiry(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  // ISO form (possibly with time suffix): take the date half.
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // "DD MMM 'YY" / "DD MMM YYYY" / "DD-MMM-YYYY" / "DD-MMM-YY"
  const m = /^(\d{1,2})[-\s]+([A-Za-z]{3})[-\s]*'?(\d{2,4})'?$/.exec(s);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = MONTH_INDEX[m[2].toLowerCase()];
  if (!month) return null;
  const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yr}-${month}-${day}`;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

// Groww consistently reports option strikes as paise (strike × 100).
const unpaise = (raw: number): number => raw / 100;

export function findGrowwInstrument(symbol: string): GrowwInstrument | null {
  return GROWW_INSTRUMENTS.find(i => i.symbol === symbol) ?? null;
}

// ── URL builders ───────────────────────────────────────────────────────────
export function growwChainUrl(info: GrowwInstrument, expiry?: string | null): string {
  const base = info.exchange === 'MCX'
    ? `${BASE}/v1/api/commodity_fo/commodity/option_chain_service/v1/option_chain/derivatives/${info.slug}`
    : `${BASE}/v1/api/option_chain_service/v1/option_chain/derivatives/${info.slug}`;
  return expiry ? `${base}?expiry=${encodeURIComponent(expiry)}` : base;
}

export function growwBatchUrl(exchange: 'NSE' | 'BSE' | 'MCX'): string {
  return exchange === 'MCX'
    ? `${BASE}/v1/api/commodity_fo/v1/tr_live_prices/exchange/MCX/segment/COMMODITY/latest_prices_batch`
    : `${BASE}/v1/api/stocks_fo_data/v1/tr_live_prices/exchange/${exchange}/segment/FNO/latest_prices_batch`;
}

export interface GrowwBatchTick {
  contractId: string;
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;        // previous close
  dayChange: number | null;
  dayChangePerc: number | null;
  volume: number | null;
  openInterest: number | null;
  prevOpenInterest: number | null;
  oiDayChange: number | null;
  tsInMillis: number | null;
  lastTradeTime: number | null;
}

/**
 * Fetches the live price / OHLC / OI / volume for an EXACT list of F&O contract
 * IDs in one POST. The ZeroStake APK uses this endpoint as its hot-path live
 * feed — payload is a few hundred bytes for the 1-3 contracts a user is
 * actively watching, versus ~50-200 KB for the full chain. This is why their
 * terminal can poll at ~400 ms without saturating the upstream or the user's
 * bandwidth.
 *
 * Body shape: a bare JSON array of contract IDs (not an object).
 *   e.g. ["NIFTY26DECFUT", "NIFTY26DEC25900CE"]
 * Response shape: a dict keyed by contract ID.
 *   e.g. { "NIFTY26DECFUT": { type:"LIVE_PRICE", ltp:25970, ... } }
 */
export async function fetchGrowwBatchPrices(
  exchange: 'NSE' | 'BSE' | 'MCX',
  contractIds: string[],
  timeoutMs = 10_000,
): Promise<Record<string, GrowwBatchTick>> {
  if (!contractIds.length) return {};
  const payload = await fetchJson<Record<string, Record<string, unknown>>>(
    growwBatchUrl(exchange),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(contractIds),
    },
    timeoutMs,
  );
  const out: Record<string, GrowwBatchTick> = {};
  for (const [id, raw] of Object.entries(payload)) {
    const r = raw as Record<string, unknown>;
    out[id] = {
      contractId: id,
      ltp: num(r.ltp),
      open: num(r.open),
      high: num(r.high),
      low: num(r.low),
      close: num(r.close),
      dayChange: num(r.dayChange),
      dayChangePerc: num(r.dayChangePerc),
      volume: num(r.volume),
      openInterest: num(r.openInterest),
      prevOpenInterest: num(r.prevOpenInterest),
      oiDayChange: num(r.oiDayChange),
      tsInMillis: num(r.tsInMillis),
      lastTradeTime: num(r.lastTradeTime),
    };
  }
  return out;
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...HEADERS, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new SourceError('unavailable', `Groww request failed: ${error instanceof Error ? error.message : 'network error'}`);
  }
  if (res.status === 429) throw new SourceError('rate_limited', 'Groww rate limit reached.');
  if (res.status === 401 || res.status === 403) throw new SourceError('restricted', 'Groww access restricted.');
  if (res.status >= 500) throw new SourceError('unavailable', 'Groww server error.');
  if (res.status === 404) throw new SourceError('schema_changed', 'Groww endpoint moved.');
  if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected Groww status ${res.status}.`);
  const text = await res.text();
  try { return JSON.parse(text) as T; }
  catch { throw new SourceError('schema_changed', 'Groww returned non-JSON.'); }
}

// ── Parsing ────────────────────────────────────────────────────────────────
function readLeg(leg: unknown, info: GrowwInstrument, expiry: string, strike: number, side: 'CE' | 'PE', ingestedAt: string, exchangeAt: string, chainLot: number | null): Contract | null {
  const l = asRecord(leg);
  if (!Object.keys(l).length) return null;
  const ltp = num(l.ltp);
  const oi = num(l.openInterest ?? l.oi);
  if (ltp === null && oi === null) return null;
  const prevOI = num(l.prevOpenInterest ?? l.prevOI);
  const contractId = typeof l.growwContractId === 'string' ? (l.growwContractId as string)
    : typeof l.token === 'string' ? (l.token as string)
    : `${info.symbol}-${expiry}-${strike}-${side}`;
  return {
    id: contractId,
    underlying: info.symbol,
    expiry,
    kind: 'options',
    strike,
    optionType: side,
    ltp,
    previousClose: num(l.close),
    change: num(l.dayChange),
    changePercent: num(l.dayChangePerc),
    bid: null,
    ask: null,
    volume: num(l.volume),
    oi,
    oiChange: oi !== null && prevOI !== null ? oi - prevOI : num(l.oiDayChange),
    iv: null, // Groww chain endpoint does not carry greeks; UI derives from VIX/realized vol.
    lotSize: num(l.marketLot ?? l.market_lot) ?? chainLot,
    exchangeAt,
    ingestedAt,
    source: SOURCE_ID,
    quality: ltp === null ? 'partial' : 'validated',
  };
}

// ── Adapter ────────────────────────────────────────────────────────────────
export function createGrowwAdapter(): SourceAdapter {
  const timeoutMs = intEnv('GROWW_TIMEOUT_MS', 15000, 5000, 30000);
  // 0.4 s floor between upstream Groww calls per instrument (ZeroStake-mirrored
  // pro cadence). The IngestionService is single-flight (one fetch shared across
  // every subscribed REST/WS client), so this caps Groww load at ~150 req/min
  // per instrument even under heavy fan-out. Raise via GROWW_MIN_INTERVAL if
  // Groww starts rate-limiting us.
  const minInterval = floatEnv('GROWW_MIN_INTERVAL', 0.4, 0.1, 86400);

  const rights: Rights = {
    evidence: 'Groww public REST endpoints — the same ones the ZeroStake Android client (libapp.so) and the groww.in web client call: /v1/api/option_chain_service/.../derivatives/{slug} and the commodity_fo mirror; live refresh via /latest_prices_batch POST. No login, no API key. Not a licensed feed — may be rate-limited or reshaped.',
    automatedAccess: true,
    display: true,
    storage: true,
    delayed: false,
    historical: true,
    minIntervalSeconds: minInterval,
  };

  async function fetchChain(info: GrowwInstrument, ingestedAt: string, exchangeAt: string): Promise<Snapshot> {
    const payload = await fetchJson<Record<string, unknown>>(growwChainUrl(info, null), undefined, timeoutMs);
    const chain = asRecord(payload.optionChain);
    const rows = Array.isArray(chain.optionChains) ? (chain.optionChains as unknown[]) : [];
    const expiryMeta = asRecord(chain.expiryDetailsDto);
    const currentExpiry = typeof expiryMeta.currentExpiry === 'string' ? (expiryMeta.currentExpiry as string) : null;
    const chainLot = num(expiryMeta.expiryLotSize);
    const livePrice = asRecord(payload.livePrice);
    const spot = num(livePrice.value ?? livePrice.indexIndicativePrice ?? livePrice.ltp ?? livePrice.close);

    if (!rows.length) {
      throw new SourceError('unavailable', `Groww served no option contracts for ${info.symbol}.`);
    }

    const contracts: Contract[] = [];
    for (const row of rows) {
      const r = asRecord(row);
      const strikeRaw = num(r.strikePrice);
      if (strikeRaw === null) continue;
      const strike = unpaise(strikeRaw);
      const expiryForRow = currentExpiry ?? '';
      if (!expiryForRow) continue;
      const ce = readLeg(r.callOption, info, expiryForRow, strike, 'CE', ingestedAt, exchangeAt, chainLot);
      const pe = readLeg(r.putOption, info, expiryForRow, strike, 'PE', ingestedAt, exchangeAt, chainLot);
      if (ce) contracts.push(ce);
      if (pe) contracts.push(pe);
    }

    if (!contracts.length) throw new SourceError('unavailable', `${info.symbol} chain parsed but no live legs.`);
    contracts.sort((a, b) => a.expiry.localeCompare(b.expiry) || (a.strike ?? 0) - (b.strike ?? 0));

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
      source: SOURCE_ID,
      kind: 'options',
      exchangeAt,
      ingestedAt,
      underlying,
      contracts,
      quality: contracts.every(c => c.quality === 'validated') ? 'validated' : 'partial',
      rejectedRows: 0,
    };
  }

  interface FuturesEntry {
    contract?: string;
    growwContractId?: string;
    contractId?: string;
    expiry?: string;
    expiryDate?: string;
    livePrice?: Record<string, unknown>;
    marketLot?: number;
    lotSize?: number;
  }

  async function fetchFutures(info: GrowwInstrument, ingestedAt: string, exchangeAt: string): Promise<Snapshot> {
    // The chain endpoint returns futures alongside options in one call.
    const payload = await fetchJson<Record<string, unknown>>(growwChainUrl(info, null), undefined, timeoutMs);
    const list = (payload.futures ?? payload.futureDtos ?? []) as FuturesEntry[];
    const livePrice = asRecord(payload.livePrice);
    const spot = num(livePrice.value ?? livePrice.indexIndicativePrice ?? livePrice.ltp ?? livePrice.close);
    const chainLot = num(asRecord(asRecord(payload.optionChain).expiryDetailsDto).expiryLotSize);

    // Collect every futures entry with a usable id + expiry. For MCX the
    // chain endpoint returns `livePrice: null` on each futureDto (prices only
    // come through the batch endpoint), so we still want the contract in the
    // snapshot — we'll fill its LTP from the batch endpoint right after.
    interface Pending { id: string; expiryIso: string; entry: FuturesEntry }
    const pending: Pending[] = [];
    for (const entry of list) {
      const id = entry.growwContractId ?? entry.contract ?? entry.contractId;
      const expiryRaw = entry.expiry ?? entry.expiryDate;
      if (!id || !expiryRaw) continue;
      const expiryIso = parseGrowwFuturesExpiry(expiryRaw);
      if (!expiryIso) continue;
      pending.push({ id, expiryIso, entry });
    }

    // MCX chain never publishes futures livePrice — batch-fetch the LTPs for
    // every pending id in one POST so GOLD/SILVER FUT don't fall back to spot.
    const missingLtp = pending.filter(p => num(asRecord(p.entry.livePrice).ltp) === null).map(p => p.id);
    let batchFill: Record<string, GrowwBatchTick> = {};
    if (missingLtp.length) {
      try {
        batchFill = await fetchGrowwBatchPrices(
          info.exchange === 'MCX' ? 'MCX' : info.exchange,
          missingLtp,
          timeoutMs,
        );
      } catch {
        /* keep whatever the chain endpoint gave us */
      }
    }

    const contracts: Contract[] = [];
    for (const { id, expiryIso, entry } of pending) {
      const live = asRecord(entry.livePrice);
      const bt = batchFill[id];
      const ltp = num(live.ltp) ?? bt?.ltp ?? null;
      const oi = num(live.openInterest ?? live.oi) ?? bt?.openInterest ?? null;
      const prevOi = num(live.prevOpenInterest ?? live.prevOI) ?? bt?.prevOpenInterest ?? null;
      contracts.push({
        id,
        underlying: info.symbol,
        expiry: expiryIso,
        kind: 'futures',
        strike: null,
        optionType: null,
        ltp,
        previousClose: num(live.close) ?? bt?.close ?? null,
        change: num(live.dayChange) ?? bt?.dayChange ?? null,
        changePercent: num(live.dayChangePerc) ?? bt?.dayChangePerc ?? null,
        bid: null,
        ask: null,
        volume: num(live.volume) ?? bt?.volume ?? null,
        oi,
        oiChange: oi !== null && prevOi !== null ? oi - prevOi : (num(live.oiDayChange) ?? bt?.oiDayChange ?? null),
        iv: null,
        lotSize: num(entry.marketLot ?? entry.lotSize) ?? chainLot ?? null,
        exchangeAt,
        ingestedAt,
        source: SOURCE_ID,
        quality: ltp === null ? 'partial' : 'validated',
      });
    }

    if (!contracts.length) throw new SourceError('unavailable', `${info.symbol} has no live futures contracts.`);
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
      source: SOURCE_ID,
      kind: 'futures',
      exchangeAt,
      ingestedAt,
      underlying,
      contracts,
      quality: 'validated',
      rejectedRows: 0,
    };
  }

  return {
    id: SOURCE_ID,
    rights,
    testOnly: false,

    discover(): Promise<Instrument[]> {
      return Promise.resolve(GROWW_INSTRUMENTS.map(i => ({ symbol: i.symbol, name: i.name, category: i.category, enabled: true })));
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const info = findGrowwInstrument(instrument.symbol);
      if (!info) throw new SourceError('schema_changed', `No Groww mapping for ${instrument.symbol}.`);
      const exchangeAt = new Date().toISOString();
      return kind === 'options' ? fetchChain(info, ingestedAt, exchangeAt) : fetchFutures(info, ingestedAt, exchangeAt);
    },
  };
}
