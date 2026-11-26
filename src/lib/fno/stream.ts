// WebSocket bridge to the fno-stream edge function. Pro-tier users hold one
// persistent connection per chart and receive snapshot pushes at the chosen
// cadence; free-tier users continue to go through useFnoLiveChain's REST poll.
//
// The server-side single-flight + memory cache keeps upstream Groww calls
// bounded regardless of how many pro clients connect to the same instrument.

import { useEffect, useRef, useState } from 'react';
import { FNO_ON_SEPARATE_PROJECT } from '@/integrations/supabase/fnoClient';
import type { Contract } from '../../../supabase/functions/_shared/fno/model';

export interface StreamSnapshot {
  status: 'available' | 'degraded';
  snapshot: {
    source: string;
    exchangeAt: string;
    ingestedAt: string;
    kind: 'options' | 'futures';
    contracts: Contract[];
    underlying: { lastPrice: number | null; marketStatus: string; symbol: string };
  };
  freshness: { ageSeconds: number; stale: boolean; marketClosed: boolean };
  expiries?: string[];
  message?: string;
}

export interface StreamUnavailable {
  status: 'unavailable';
  code: string;
  message: string;
  retryAfterSeconds: number;
}

export type StreamResult = StreamSnapshot | StreamUnavailable | null;

function wsUrlFromHttp(httpUrl: string, path: string): string {
  const u = new URL(httpUrl);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = path;
  return u.toString();
}

function streamEndpoint(): string | null {
  const base = import.meta.env.VITE_FNO_SUPABASE_URL || (FNO_ON_SEPARATE_PROJECT ? null : import.meta.env.VITE_SUPABASE_URL);
  if (!base) return null;
  return wsUrlFromHttp(String(base), '/functions/v1/fno-stream');
}

interface Options {
  symbol: string;
  expiry?: string;
  kind: 'options' | 'futures';
  cadenceMs: number;
  enabled: boolean;
}

/**
 * Opens one WebSocket per (symbol, expiry, kind, cadence) tuple and surfaces
 * the latest snapshot. Auto-reconnects with exponential backoff capped at 10 s.
 * Disables itself when `enabled` is false (free tier, SSR, or before subscription
 * resolves) — callers must fall back to REST polling in that case.
 */
export function useFnoStream({ symbol, expiry, kind, cadenceMs, enabled }: Options): StreamResult {
  const [snapshot, setSnapshot] = useState<StreamResult>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<{ attempt: number; timer: number | null }>({ attempt: 0, timer: null });

  useEffect(() => {
    if (!enabled || !symbol) {
      setSnapshot(null);
      return;
    }
    const endpoint = streamEndpoint();
    if (!endpoint) {
      setSnapshot(null);
      return;
    }

    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      let ws: WebSocket;
      try { ws = new WebSocket(endpoint); } catch (e) {
        console.warn('[fno-stream] open failed', e);
        scheduleRetry(); return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        retryRef.current.attempt = 0;
        ws.send(JSON.stringify({ op: 'subscribe', symbol, expiry, kind, cadenceMs }));
      };

      ws.onmessage = ev => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg?.type === 'snapshot' || msg?.type === 'unavailable') {
            if (msg.type === 'snapshot') {
              setSnapshot({ status: msg.status, snapshot: msg.snapshot, freshness: msg.freshness, expiries: msg.expiries, message: msg.message });
            } else {
              setSnapshot({ status: 'unavailable', code: msg.code, message: msg.message, retryAfterSeconds: msg.retryAfterSeconds });
            }
          } else if (msg?.type === 'error') {
            console.warn('[fno-stream] server error', msg.message);
          }
        } catch (e) {
          console.warn('[fno-stream] malformed message', e);
        }
      };

      ws.onclose = () => { if (!cancelled) scheduleRetry(); };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };

    const scheduleRetry = () => {
      if (cancelled) return;
      retryRef.current.attempt = Math.min(6, retryRef.current.attempt + 1);
      const delay = Math.min(10_000, 400 * Math.pow(2, retryRef.current.attempt - 1));
      retryRef.current.timer = setTimeout(connect, delay) as unknown as number;
    };

    connect();

    return () => {
      cancelled = true;
      if (retryRef.current.timer != null) {
        clearTimeout(retryRef.current.timer);
        retryRef.current.timer = null;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify({ op: 'unsubscribe' })); } catch {}
      }
      try { ws?.close(); } catch {}
      wsRef.current = null;
    };
  }, [symbol, expiry, kind, cadenceMs, enabled]);

  return snapshot;
}
