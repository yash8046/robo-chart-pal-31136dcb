import { aggregateCandles, cryptoSourceInterval, intradaySeconds } from '@/lib/detailTimeframes';
export interface BinanceCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

// Binance's public market-data-only hosts. The main api/stream.binance.com hosts
// are unreachable on some networks and regions, which left every crypto screen empty.
export const BINANCE_REST = 'https://data-api.binance.vision/api/v3';
const BINANCE_WS = 'wss://data-stream.binance.vision/ws';
const klineCache = new Map<string, { candles: BinanceCandle[]; ts: number }>();
const klineRequests = new Map<string, Promise<BinanceCandle[]>>();

export function fetchKlines(
  symbol: string,
  interval: string = '1m',
  limit: number = 500
): Promise<BinanceCandle[]> {
  const key = `${symbol.toUpperCase()}:${interval}:${limit}`;
  const cached = klineCache.get(key);
  const ttl = interval === '1w' ? 60_000 : 15_000;
  const copy = (candles: BinanceCandle[]) => candles.map(candle => ({ ...candle }));
  if (cached && Date.now() - cached.ts < ttl) return Promise.resolve(copy(cached.candles));
  const existing = klineRequests.get(key);
  if (existing) return existing.then(copy);
  const source = cryptoSourceInterval(interval);
  const seconds = intradaySeconds(interval);
  const ratio = seconds && source !== interval ? seconds / (intradaySeconds(source) || seconds) : 1;
  const load = source !== interval ? fetchKlines(symbol, source, Math.min(1000, limit * ratio)) : requestKlines(symbol, interval, limit);
  const request = load.then(raw => {
    const candles = source !== interval && seconds ? aggregateCandles(raw, seconds).slice(-limit) : raw;
    klineCache.delete(key);
    klineCache.set(key, { candles, ts: Date.now() });
    if (klineCache.size > 24) {
      const oldest = klineCache.keys().next().value;
      if (oldest !== undefined) klineCache.delete(oldest);
    }
    return candles;
  }).finally(() => { klineRequests.delete(key); });
  klineRequests.set(key, request);
  return request.then(copy);
}

async function requestKlines(symbol: string, interval: string, limit: number): Promise<BinanceCandle[]> {
  const url = `${BINANCE_REST}/klines?symbol=${symbol.toUpperCase()}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Crypto market data error: ${res.status}`);
  const data = await res.json();

  return data.map((k: any[]) => ({
    time: Math.floor(k[0] / 1000),
    open: parseFloat(k[1]),
    high: parseFloat(k[2]),
    low: parseFloat(k[3]),
    close: parseFloat(k[4]),
    volume: parseFloat(k[5]),
  }));
}

export async function fetchTicker(symbol: string) {
  const res = await fetch(`${BINANCE_REST}/ticker/24hr?symbol=${symbol.toUpperCase()}`);
  if (!res.ok) throw new Error(`Crypto quote error: ${res.status}`);
  return res.json();
}

export async function fetchLiveTicker(symbol: string): Promise<{ lastPrice: string; closeTime: number }> {
  const res = await fetch(`${BINANCE_REST}/ticker/24hr?symbol=${symbol.toUpperCase()}&_=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Crypto quote error: ${res.status}`);
  return res.json();
}

// Batch fetch all tickers in a single API call (much cheaper than individual calls)
let tickerCache: { data: any[]; expiry: number } | null = null;
const TICKER_CACHE_TTL = 30_000; // 30s cache

export async function fetchAllTickers(symbols: string[]): Promise<Map<string, any>> {
  const requested = symbols.map(s => s.toUpperCase());

  // Return cached only if fresh AND every requested symbol is present in cache
  if (tickerCache && tickerCache.expiry > Date.now()) {
    const cachedSymbols = new Set(tickerCache.data.map((t: any) => t.symbol));
    const allPresent = requested.every(s => cachedSymbols.has(s));
    if (allPresent) {
      const map = new Map<string, any>();
      for (const t of tickerCache.data) {
        if (cachedSymbols.has(t.symbol) && requested.includes(t.symbol)) map.set(t.symbol, t);
      }
      return map;
    }
  }

  const symbolParam = JSON.stringify(requested);
  const res = await fetch(`${BINANCE_REST}/ticker/24hr?symbols=${encodeURIComponent(symbolParam)}`);
  if (!res.ok) throw new Error(`Crypto quote batch error: ${res.status}`);
  const data = await res.json();

  // Merge into cache so subsequent calls for any of these symbols are served from cache
  const merged = new Map<string, any>();
  if (tickerCache && tickerCache.expiry > Date.now()) {
    for (const t of tickerCache.data) merged.set(t.symbol, t);
  }
  for (const t of data) merged.set(t.symbol, t);
  tickerCache = { data: Array.from(merged.values()), expiry: Date.now() + TICKER_CACHE_TTL };

  const map = new Map<string, any>();
  for (const t of data) map.set(t.symbol, t);
  return map;
}

export interface WebSocketCallbacks {
  onCandle: (candle: BinanceCandle) => void;
  onError?: (err: Event) => void;
}

export function connectKlineWebSocket(
  symbol: string,
  interval: string,
  callbacks: WebSocketCallbacks
): () => void {
  const pair = symbol.toLowerCase();
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  function connect() {
    if (destroyed) return;
    ws = new WebSocket(`${BINANCE_WS}/${pair}@kline_${interval}`);

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        const k = msg.k;
        if (!k) return;
        callbacks.onCandle({
          time: Math.floor(k.t / 1000),
          open: parseFloat(k.o),
          high: parseFloat(k.h),
          low: parseFloat(k.l),
          close: parseFloat(k.c),
          volume: parseFloat(k.v),
        });
      } catch { /* ignore parse errors */ }
    };

    ws.onerror = (err) => {
      callbacks.onError?.(err);
    };

    ws.onclose = () => {
      if (!destroyed) {
        reconnectTimer = setTimeout(connect, 3000);
      }
    };
  }

  connect();

  return () => {
    destroyed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
  };
}

// ── 24h rolling ticker WebSocket ────────────────────────────────────────────
// Pushes lastPrice / 24h high / low / volume / changePct on every trade tick.
// Zero server cost: direct browser→Binance connection.
export interface TickerUpdate {
  lastPrice: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  quoteVolume: number;
}

export function connectTickerWebSocket(
  symbol: string,
  onTick: (t: TickerUpdate) => void,
  onError?: (err: Event) => void,
): () => void {
  const pair = symbol.toLowerCase();
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  function connect() {
    if (destroyed) return;
    ws = new WebSocket(`${BINANCE_WS}/${pair}@ticker`);

    ws.onmessage = (event) => {
      try {
        const d = JSON.parse(event.data);
        onTick({
          lastPrice: parseFloat(d.c),
          changePct: parseFloat(d.P),
          high: parseFloat(d.h),
          low: parseFloat(d.l),
          volume: parseFloat(d.v),
          quoteVolume: parseFloat(d.q),
        });
      } catch { /* ignore */ }
    };
    ws.onerror = (err) => onError?.(err);
    ws.onclose = () => {
      if (!destroyed) reconnectTimer = setTimeout(connect, 3000);
    };
  }

  connect();
  return () => {
    destroyed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) { ws.onclose = null; ws.close(); }
  };
}

// ── Combined mini-ticker stream ────────────────────────────────────────────
// Single WebSocket that pushes lastPrice / 24h change for ALL symbols every
// ~1s. Ideal for the watchlist grid — one connection, no polling, zero cost.
export interface MiniTick {
  symbol: string;      // uppercase, e.g. "BTCUSDT"
  lastPrice: number;   // c
  open: number;        // o
  high: number;        // h
  low: number;         // l
  volume: number;      // v (base)
  quoteVolume: number; // q
}

export function connectAllMiniTickerWebSocket(
  onBatch: (ticks: MiniTick[]) => void,
  onError?: (err: Event) => void,
  /** Every message lists the whole market; symbols refused here are skipped before parsing. */
  accept: (symbol: string) => boolean = () => true,
): () => void {
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  function connect() {
    if (destroyed) return;
    ws = new WebSocket(`${BINANCE_WS}/!miniTicker@arr`);
    ws.onmessage = (event) => {
      try {
        const arr = JSON.parse(event.data);
        if (!Array.isArray(arr)) return;
        const ticks: MiniTick[] = arr.filter((d: any) => accept(String(d.s))).map((d: any) => ({
          symbol: String(d.s),
          lastPrice: parseFloat(d.c),
          open: parseFloat(d.o),
          high: parseFloat(d.h),
          low: parseFloat(d.l),
          volume: parseFloat(d.v),
          quoteVolume: parseFloat(d.q),
        }));
        onBatch(ticks);
      } catch { /* ignore */ }
    };
    ws.onerror = (err) => onError?.(err);
    ws.onclose = () => { if (!destroyed) reconnectTimer = setTimeout(connect, 3000); };
  }

  connect();
  return () => {
    destroyed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) { ws.onclose = null; ws.close(); }
  };
}
