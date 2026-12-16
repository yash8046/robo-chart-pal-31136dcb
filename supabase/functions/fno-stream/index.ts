// fno-stream — WebSocket push endpoint for F&O pro tier.
//
// Mirrors ZeroStake's super.zerostake.in architecture: one persistent
// connection per client, server-driven ticker, snapshots broadcast at
// `priceCadenceMs`. Server-side single-flight: the shared IngestionService
// deduplicates upstream the upstream calls across every connected client, so N
// pro users subscribed to NIFTY cost one the upstream fetch per ~400 ms, not N.
//
// Protocol:
//   Client opens  wss://<project>.supabase.co/functions/v1/fno-stream
//   Client sends  { "op": "subscribe", "symbol": "NIFTY", "expiry": "2026-12-01", "kind": "options", "cadenceMs": 400 }
//   Server emits  { "type": "snapshot", ...liveResponse }  every <cadenceMs>
//   Client sends  { "op": "unsubscribe" }  (or closes socket) to stop.
//
// Free-tier polling continues to go through fno-live REST.

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { anonRateKey, authenticateOptional, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { resolveUserPolicy } from '../_shared/cadencePolicy.ts';
import { filterContracts, IngestionService } from '../_shared/fno/pipeline.ts';
import type { ContractKind, Instrument } from '../_shared/fno/model.ts';
import { isTradingDay } from '../_shared/tradingCalendar.ts';
import { createLogger } from '../_shared/telemetry/logger.ts';
import { readInstruments } from '../fno-live/store.ts';
import { policy, source, STORELESS, store } from '../fno-live/config.ts';
import { fetchBatchPrices, findUpstreamInstrument } from '../_shared/fno/stocksAdapter.ts';
import { fetchIndicesList } from '../_shared/stocksData/stocks.ts';

const nseOpen = (now: number) => {
  const local = new Date(now + 19800000); const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return isTradingDay(now, 'IN') && minutes >= 555 && minutes < 930;
};
const mcxOpen = (now: number) => {
  const local = new Date(now + 19800000); const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return isTradingDay(now, 'IN') && minutes >= 540 && minutes < 1410;
};
const marketOpen = (now: number) => nseOpen(now) || mcxOpen(now);
const marketOpenEffective = STORELESS ? (() => true) : marketOpen;
const logger = createLogger('fno-stream');
const service = new IngestionService(source, store, policy, Date.now, marketOpenEffective, false, data => logger.info('ingestion', data));

// Instrument catalog is shared across connections — cache for the policy window.
let discoveryCache: { at: number; items: Instrument[] } | null = null;
async function listInstruments(): Promise<Instrument[]> {
  if (!STORELESS) return readInstruments(source.id);
  if (discoveryCache && Date.now() - discoveryCache.at < policy.refreshSeconds * 1000) return discoveryCache.items;
  const items = await source.discover();
  discoveryCache = { at: Date.now(), items };
  return items;
}

// Server-side cadence floor. Pro tier can go as low as 200 ms; the server's
// IngestionService still deduplicates upstream fetches via memorySeconds +
// pending-promise dedup, so the upstream load stays bounded regardless of cadence.
const MIN_CADENCE_MS = 200;
const MAX_CADENCE_MS = 60_000;
const DEFAULT_CADENCE_MS = 400;

interface Subscription {
  symbol: string;
  expiry?: string;
  kind: ContractKind;
  cadenceMs: number;
  timer: number | null;
}

interface BatchSubscription {
  type: 'batch';
  contractIds: string[];
  exchange: 'NSE' | 'BSE' | 'MCX';
  cadenceMs: number;
  timer: number | null;
}

interface IndicesSubscription {
  type: 'indices';
  nseSymbols: string[];
  bseSymbols: string[];
  cadenceMs: number;
  timer: number | null;
}

function send(ws: WebSocket, payload: unknown) {
  try {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  } catch { /* socket closed between readyState check and send */ }
}

// Per-connection state carried on the WebSocket object. ZeroStake mirrors:
// every outbound frame has a monotonic `seq` so the client can detect gaps
// (`Missed update`), and frames are only sent when the signature changes
// (saves bytes when upstream is quiet) with a `HEARTBEAT_MS` floor so the
// socket stays visibly alive.
interface ConnState { seq: number; lastSig: string; lastSentAt: number }
const states = new WeakMap<WebSocket, ConnState>();
const HEARTBEAT_MS = 5_000;
function nextSeq(ws: WebSocket): number {
  const s = states.get(ws) ?? { seq: 0, lastSig: '', lastSentAt: 0 };
  s.seq += 1;
  states.set(ws, s);
  return s.seq;
}
function shouldSendFrame(ws: WebSocket, sig: string): boolean {
  const s = states.get(ws) ?? { seq: 0, lastSig: '', lastSentAt: 0 };
  const now = Date.now();
  if (s.lastSig !== sig || now - s.lastSentAt >= HEARTBEAT_MS) {
    s.lastSig = sig;
    s.lastSentAt = now;
    states.set(ws, s);
    return true;
  }
  return false;
}

// Build a cheap signature over the price-sensitive fields so a frame is only
// sent when something the client cares about actually changed. Avoids
// serializing the whole snapshot twice on hot paths.
function snapshotSignature(contracts: Array<{ id?: string; ltp?: number | null; changePercent?: number | null; oi?: number | null; volume?: number | null }>, underlyingSpot: number | null): string {
  let h = `${underlyingSpot ?? 'n'}`;
  for (const c of contracts) {
    h += `|${c.id ?? ''}:${c.ltp ?? ''}:${c.oi ?? ''}:${c.volume ?? ''}`;
  }
  return h;
}

async function tick(ws: WebSocket, sub: Subscription, instrument: Instrument) {
  try {
    const result = await service.read(instrument, sub.kind);
    if (result.status === 'unavailable') {
      send(ws, { type: 'unavailable', code: result.code, message: result.message, retryAfterSeconds: result.retryAfterSeconds, seq: nextSeq(ws) });
      return;
    }
    const filtered = filterContracts(result.snapshot, sub.expiry, Date.now(), false);
    const expiries = [...new Set(filtered.contracts.map(r => r.expiry))];
    const sig = snapshotSignature(filtered.contracts as Array<{ id?: string; ltp?: number | null; oi?: number | null; volume?: number | null }>, result.snapshot.underlying?.lastPrice ?? null);
    if (!shouldSendFrame(ws, sig)) return;
    send(ws, {
      type: 'snapshot',
      status: result.status,
      snapshot: { ...result.snapshot, contracts: filtered.contracts },
      expiries,
      freshness: result.freshness,
      message: result.message,
      seq: nextSeq(ws),
    });
  } catch (e) {
    send(ws, { type: 'error', message: e instanceof Error ? e.message : 'tick failed' });
  }
}

/** ZeroStake-style batch tick — POST a tiny array of the upstream contract IDs and
 *  push the exact-contract LTP/OHLC/OI/volume straight to the client. Payload
 *  is ~200-500 bytes vs ~50-200 KB for the full chain, so this is what powers
 *  real sub-second price feel in the terminal. */
async function batchTick(ws: WebSocket, sub: BatchSubscription) {
  try {
    const ticks = await fetchBatchPrices(sub.exchange, sub.contractIds, 8_000);
    // Signature over just LTP + OI per contract — the only fields the terminal
    // renders tick-by-tick. Skips a frame when nothing moved AND we're inside
    // the heartbeat window.
    let sig = '';
    for (const id of Object.keys(ticks).sort()) {
      const t = ticks[id] as { ltp?: number | null; openInterest?: number | null } | undefined;
      sig += `${id}:${t?.ltp ?? ''}:${t?.openInterest ?? ''}|`;
    }
    if (!shouldSendFrame(ws, sig)) return;
    send(ws, {
      type: 'batch',
      exchange: sub.exchange,
      ticks,
      at: Date.now(),
      seq: nextSeq(ws),
    });
  } catch (e) {
    send(ws, { type: 'error', message: e instanceof Error ? e.message : 'batch tick failed' });
  }
}

/** ZeroStake-style INDEX_LIVE_PRICE push — one batched upstream call per tick
 *  covering NSE and BSE indices, emitted as `{ type: 'indices', values, at }`.
 *
 *  Signature now includes the upstream `lastTradeTime` so a fresh poll that
 *  returns the same LTP (Groww recomputes value roughly every 1–2 s even
 *  for a stationary index) still pushes to the client — the previous
 *  LTP-only sig held frames for seconds on a quiet tick and made pro
 *  users see "stale" numbers between actual price changes. ZS's INDEX_LIVE_PRICE
 *  channel also pushes on every upstream tick, not only on value change. */
async function indicesTick(ws: WebSocket, sub: IndicesSubscription) {
  try {
    const [nse, bse] = await Promise.all([
      sub.nseSymbols.length ? fetchIndicesList(sub.nseSymbols, 'NSE').catch(() => new Map()) : Promise.resolve(new Map()),
      sub.bseSymbols.length ? fetchIndicesList(sub.bseSymbols, 'BSE').catch(() => new Map()) : Promise.resolve(new Map()),
    ]);
    const values: Record<string, { ltp: number | null; close: number | null; dayChange: number | null; dayChangePerc: number | null; open: number | null; high: number | null; low: number | null; exchange: 'NSE' | 'BSE' }> = {};
    const sigParts: string[] = [];
    for (const [sym, q] of nse) {
      values[sym] = { ltp: q.ltp, close: q.close, dayChange: q.dayChange, dayChangePerc: q.dayChangePerc, open: q.open, high: q.high, low: q.low, exchange: 'NSE' };
      sigParts.push(`${sym}:${q.ltp ?? ''}:${q.dayChange ?? ''}:${q.lastTradeTime ?? ''}`);
    }
    for (const [sym, q] of bse) {
      values[sym] = { ltp: q.ltp, close: q.close, dayChange: q.dayChange, dayChangePerc: q.dayChangePerc, open: q.open, high: q.high, low: q.low, exchange: 'BSE' };
      sigParts.push(`${sym}:${q.ltp ?? ''}:${q.dayChange ?? ''}:${q.lastTradeTime ?? ''}`);
    }
    sigParts.sort();
    const sig = sigParts.join('|');
    if (!shouldSendFrame(ws, sig)) return;
    send(ws, { type: 'indices', values, at: Date.now(), seq: nextSeq(ws) });
  } catch (e) {
    send(ws, { type: 'error', message: e instanceof Error ? e.message : 'indices tick failed' });
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(JSON.stringify({ error: 'Upgrade: websocket required.' }), {
      status: 426, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Anonymous allowed — this is a data relay, not per-user state. Client-side
  // the stream is only opened for pro-tier accounts; the server trusts the
  // client's tier declaration only for cadence and rate-limits by (user|ip).
  const auth = await authenticateOptional(req, corsHeaders);
  if (auth.error) return auth.error;
  const rateKey = auth.userId ?? anonRateKey(req);
  // Cap concurrent connections per key via the rate limiter. The F&O terminal
  // opens two WS per mount (one for the full chain via useFnoStream, one for
  // the focused contract via useFnoBatchTicks), plus the top-indices stream;
  // a page reload or HMR cycle used to bump against the old 10/min cap and
  // the client's native "WebSocket connection failed" console warning would
  // fire. 30/min keeps the noisy-case guard without blocking normal use.
  const limit = await rateLimitCheck({ scope: 'fno-stream-open', key: rateKey, max: 30, windowSeconds: 60 });
  if (!limit.allowed) {
    return new Response(JSON.stringify({ error: 'Too many stream openings.' }), {
      status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Per-user cadence policy resolved once at connection time. Guests +
  // free get a 5000 ms floor; pro/elite get 400 ms. If a client requests
  // a cadence below the floor, the subscribe handlers clamp to it rather
  // than rejecting — same source of truth as user-cadence-policy.
  const cadencePolicy = await resolveUserPolicy(auth.userId ?? null);
  const USER_MIN_CADENCE_MS = Math.max(MIN_CADENCE_MS, cadencePolicy.quoteIntervalMs);

  const { socket, response } = Deno.upgradeWebSocket(req);
  let sub: Subscription | null = null;
  let batch: BatchSubscription | null = null;
  let indices: IndicesSubscription | null = null;

  const stop = () => {
    if (sub?.timer != null) { clearInterval(sub.timer); sub.timer = null; }
    if (batch?.timer != null) { clearInterval(batch.timer); batch.timer = null; }
    if (indices?.timer != null) { clearInterval(indices.timer); indices.timer = null; }
    sub = null;
    batch = null;
    indices = null;
  };

  socket.onopen = () => {
    send(socket, {
      type: 'hello',
      minCadenceMs: USER_MIN_CADENCE_MS,
      defaultCadenceMs: Math.max(DEFAULT_CADENCE_MS, USER_MIN_CADENCE_MS),
      heartbeatMs: HEARTBEAT_MS,
      tier: cadencePolicy.tier,
      streamingAllowed: cadencePolicy.streamingAllowed,
      seq: nextSeq(socket),
    });
  };

  socket.onmessage = async ev => {
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(String(ev.data)); } catch { send(socket, { type: 'error', message: 'Invalid JSON.' }); return; }
    const op = String(msg.op || '');
    if (op === 'ping') { send(socket, { type: 'pong', ts: Date.now() }); return; }

    if (op === 'unsubscribe') { stop(); send(socket, { type: 'unsubscribed' }); return; }

    if (op === 'subscribe-indices') {
      // ZeroStake INDEX_LIVE_PRICE equivalent. Payload:
      //   { op: 'subscribe-indices', nse: ['NIFTY', 'BANKNIFTY', ...], bse: ['SENSEX'], cadenceMs }
      // Capped at 16 symbols total per connection — plenty for a top ticker
      // and keeps upstream the upstream bounded if a bad actor opens many sockets.
      const normalize = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).filter(s => typeof s === 'string').map(s => String(s).trim().toUpperCase()) : []);
      let nseSymbols = [...new Set(normalize(msg.nse))];
      let bseSymbols = [...new Set(normalize(msg.bse))];
      const total = nseSymbols.length + bseSymbols.length;
      if (!total) { send(socket, { type: 'error', message: 'nse and/or bse symbols required.' }); return; }
      if (total > 16) {
        // Trim, NSE first then BSE, so the common top-ticker payload fits.
        if (nseSymbols.length > 16) nseSymbols = nseSymbols.slice(0, 16);
        if (nseSymbols.length + bseSymbols.length > 16) bseSymbols = bseSymbols.slice(0, 16 - nseSymbols.length);
      }
      const requestedCadence = Number(msg.cadenceMs);
      const cadenceMs = Number.isFinite(requestedCadence)
        ? Math.max(USER_MIN_CADENCE_MS, Math.min(MAX_CADENCE_MS, Math.round(requestedCadence)))
        : Math.max(DEFAULT_CADENCE_MS, USER_MIN_CADENCE_MS);
      stop();
      indices = { type: 'indices', nseSymbols, bseSymbols, cadenceMs, timer: null };
      send(socket, { type: 'subscribed-indices', nse: nseSymbols, bse: bseSymbols, cadenceMs });
      void indicesTick(socket, indices);
      indices.timer = setInterval(() => { if (indices) void indicesTick(socket, indices); }, cadenceMs) as unknown as number;
      return;
    }

    if (op === 'subscribe-batch') {
      // Hot-path for the terminal: POST a specific contract-ID array at the
      // chosen cadence. Capped to 12 IDs per subscription so a single client
      // cannot DoS the upstream through us.
      const ids = Array.isArray(msg.contractIds) ? (msg.contractIds as unknown[]).filter(id => typeof id === 'string').map(String) : [];
      const unique = [...new Set(ids)].slice(0, 12);
      if (!unique.length) { send(socket, { type: 'error', message: 'contractIds required (array, 1-12 strings).' }); return; }
      const exchange: 'NSE' | 'BSE' | 'MCX' = msg.exchange === 'BSE' ? 'BSE' : msg.exchange === 'MCX' ? 'MCX' : 'NSE';
      const requestedCadence = Number(msg.cadenceMs);
      const cadenceMs = Number.isFinite(requestedCadence)
        ? Math.max(USER_MIN_CADENCE_MS, Math.min(MAX_CADENCE_MS, Math.round(requestedCadence)))
        : Math.max(DEFAULT_CADENCE_MS, USER_MIN_CADENCE_MS);
      stop();
      batch = { type: 'batch', contractIds: unique, exchange, cadenceMs, timer: null };
      send(socket, { type: 'subscribed-batch', contractIds: unique, exchange, cadenceMs });
      void batchTick(socket, batch);
      batch.timer = setInterval(() => { if (batch) void batchTick(socket, batch); }, cadenceMs) as unknown as number;
      return;
    }

    if (op === 'subscribe') {
      const symbol = typeof msg.symbol === 'string' ? msg.symbol.toUpperCase() : '';
      if (!/^[A-Z][A-Z0-9&-]{0,19}$/.test(symbol)) { send(socket, { type: 'error', message: 'Invalid symbol.' }); return; }
      const kind: ContractKind = msg.kind === 'futures' ? 'futures' : 'options';
      const expiry = typeof msg.expiry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(msg.expiry) ? msg.expiry : undefined;
      const requestedCadence = Number(msg.cadenceMs);
      const cadenceMs = Number.isFinite(requestedCadence)
        ? Math.max(USER_MIN_CADENCE_MS, Math.min(MAX_CADENCE_MS, Math.round(requestedCadence)))
        : Math.max(DEFAULT_CADENCE_MS, USER_MIN_CADENCE_MS);

      const instruments = await listInstruments();
      const instrument = instruments.find(i => i.symbol === symbol);
      if (!instrument) { send(socket, { type: 'error', message: `Instrument ${symbol} not supported.` }); return; }

      stop();
      sub = { symbol, expiry, kind, cadenceMs, timer: null };
      send(socket, { type: 'subscribed', symbol, expiry, kind, cadenceMs });
      // Prime immediately, then tick on the cadence.
      void tick(socket, sub, instrument);
      sub.timer = setInterval(() => { if (sub) void tick(socket, sub, instrument); }, cadenceMs) as unknown as number;
      return;
    }

    send(socket, { type: 'error', message: `Unknown op "${op}". Use subscribe | subscribe-batch | subscribe-indices | unsubscribe | ping.` });
  };

  socket.onclose = () => { stop(); };
  socket.onerror = () => { stop(); };

  return response;
});
