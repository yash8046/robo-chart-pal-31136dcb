// WebSocket bridge to the fno-stream edge function. Pro-tier users hold one
// persistent connection per chart and receive snapshot pushes at the chosen
// cadence; free-tier users continue to go through useFnoLiveChain's REST poll.
//
// The server-side single-flight + memory cache keeps upstream the upstream calls
// bounded regardless of how many pro clients connect to the same instrument.

import { useEffect, useRef, useState } from 'react';
import { fnoStreamUrl } from './liveClient';
import { useSupabaseAccessToken } from '@/hooks/useSupabaseAccessToken';
import { usePageVisible } from '@/hooks/usePageVisible';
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
  const accessToken = useSupabaseAccessToken();
  const visible = usePageVisible();

  useEffect(() => {
    if (!enabled || !symbol) {
      setSnapshot(null);
      return;
    }
    const endpoint = fnoStreamUrl(accessToken);
    if (!endpoint) {
      setSnapshot(null);
      return;
    }

    if (!visible) return; // app in background: keep the last value, reconnect on return

    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      let ws: WebSocket;
      try { ws = new WebSocket(endpoint); } catch (e) {
        console.warn('[fno-stream] open failed', e);
        scheduleRetry(); return;
      }
      wsRef.current = ws;

      // Sequence-counter lag detector. The server stamps every frame with a
      // monotonic `seq`; a gap means we lost a WebSocket frame. After the
      // first missed-update we log; after MAX_MISSED consecutive gaps we
      // force a reconnect so the client reconciles instead of showing stale
      // ticks. Mirrors ZS's `_handlePriceUpdates` / `Too many missed updates`
      // path.
      let lastSeq = 0;
      let missed = 0;
      const MAX_MISSED = 3;

      ws.onopen = () => {
        retryRef.current.attempt = 0;
        lastSeq = 0;
        missed = 0;
        ws.send(JSON.stringify({ op: 'subscribe', symbol, expiry, kind, cadenceMs }));
      };

      ws.onmessage = ev => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(String(ev.data));
          const seq = typeof msg?.seq === 'number' ? msg.seq : 0;
          if (seq && lastSeq && seq > lastSeq + 1) {
            missed += 1;
            if (missed >= MAX_MISSED) {
              console.warn('[fno-stream] too many missed updates, reconnecting');
              try { ws.close(); } catch {}
              return;
            }
          } else if (seq) {
            missed = 0;
          }
          if (seq) lastSeq = seq;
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
  }, [symbol, expiry, kind, cadenceMs, enabled, accessToken, visible]);

  return snapshot;
}
