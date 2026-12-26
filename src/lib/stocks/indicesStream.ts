// Realtime index stream — ZeroStake's `INDEX_LIVE_PRICE` kind, ported to our
// fno-stream Worker proxy. The top ticker opens ONE WebSocket and receives a
// batched `{ type: 'indices', values }` frame whenever any index LTP moves,
// instead of polling N HTTP endpoints per tick.
//
// Falls back to the batched HTTP `/market/indices` path (getIndicesBatch) when
// the socket can't be opened or drops — so the caller always sees a steady
// stream of updates, just slower.

import { fnoStreamUrl } from '@/lib/fno/liveClient';

export interface IndicesTick {
  values: Record<string, {
    ltp: number | null;
    close: number | null;              // previous close
    dayChange: number | null;
    dayChangePerc: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    exchange: 'NSE' | 'BSE';
  }>;
  at: number;
}

export interface IndicesStreamHandle {
  close(): void;
  /** True once the server has acknowledged the subscription (hello + subscribed-indices). */
  ready(): boolean;
}

export interface IndicesStreamOptions {
  nse: string[];
  bse: string[];
  cadenceMs: number;
  /** User's Supabase access token so the server resolves tier from the
   *  signed-in user, not from the anon-key fallback. Without this the
   *  server sees tier="guest" and clamps the cadence to 5000 ms. */
  accessToken?: string | null;
  onTick: (tick: IndicesTick) => void;
  /** Called on WS unavailable / error — caller can fall back to HTTP polling. */
  onFallback?: (reason: 'no-url' | 'open-failed' | 'server-error' | 'closed') => void;
}

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

export function openIndicesStream(opts: IndicesStreamOptions): IndicesStreamHandle {
  const url = fnoStreamUrl(opts.accessToken ?? null);
  if (!url) {
    opts.onFallback?.('no-url');
    return { close() {}, ready: () => false };
  }

  let ws: WebSocket | null = null;
  let closed = false;
  let subscribed = false;
  let reconnectAt = 0;
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const sendSubscribe = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ op: 'subscribe-indices', nse: opts.nse, bse: opts.bse, cadenceMs: opts.cadenceMs }));
  };

  const scheduleReconnect = (reason: 'open-failed' | 'server-error' | 'closed') => {
    if (closed) return;
    opts.onFallback?.(reason);
    reconnectAttempt += 1;
    const backoff = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * Math.pow(2, Math.min(reconnectAttempt, 5))) + Math.random() * 300;
    reconnectAt = Date.now() + backoff;
    reconnectTimer = setTimeout(connect, backoff);
  };

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect('open-failed');
      return;
    }
    ws.onopen = () => {
      // Server emits a `hello` frame on open; we subscribe on that OR after a
      // tiny delay (some proxies strip the hello mid-flight).
      sendSubscribe();
      setTimeout(sendSubscribe, 150);
    };
    ws.onmessage = (ev) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      const type = String(msg.type || '');
      if (type === 'subscribed-indices') { subscribed = true; reconnectAttempt = 0; return; }
      if (type === 'indices' && msg.values && typeof msg.values === 'object') {
        opts.onTick({ values: msg.values as IndicesTick['values'], at: Number(msg.at) || Date.now() });
        return;
      }
      if (type === 'error' || type === 'unavailable') {
        // Keep the socket alive — the server may recover on the next tick.
        opts.onFallback?.('server-error');
      }
    };
    ws.onerror = () => {
      try { ws?.close(); } catch {}
    };
    ws.onclose = () => {
      subscribed = false;
      ws = null;
      if (!closed) scheduleReconnect('closed');
    };
  };

  connect();

  return {
    close() {
      closed = true;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      try { ws?.close(); } catch {}
      ws = null;
    },
    ready: () => subscribed,
  };
}

/** Where an index of the ticker (TICKER_INDICES in lib/tickerTape.ts) is listed. */
export function exchangeForIndex(symbol: string): 'NSE' | 'BSE' {
  const u = symbol.toUpperCase();
  if (u === 'SENSEX' || u === 'BANKEX') return 'BSE';
  return 'NSE';
}
