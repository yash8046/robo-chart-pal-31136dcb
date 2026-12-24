// ZeroStake-style batch tick stream — subscribes to specific the upstream contract
// IDs over the fno-stream WebSocket and pushes each `ticks[id].ltp` to the
// consumer. Payload per tick is ~500 bytes for a 3-contract subscription,
// vs ~50-200 KB for the full option chain; this is what powers true sub-
// second price feel for pro users.
//
// Typical use in the terminal:
//   const ticks = useFnoBatchTicks({
//     contractIds: ['NIFTY26DECFUT'],
//     exchange: 'NSE',
//     cadenceMs: 400,
//     enabled: advanced,
//   });
//   const ltp = ticks?.NIFTY26DECFUT?.ltp;

import { useEffect, useRef, useState } from 'react';
import { fnoStreamUrl } from './liveClient';
import { useSupabaseAccessToken } from '@/hooks/useSupabaseAccessToken';
import { usePageVisible } from '@/hooks/usePageVisible';

export interface BatchTick {
  contractId: string;
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  dayChange: number | null;
  dayChangePerc: number | null;
  volume: number | null;
  openInterest: number | null;
  prevOpenInterest: number | null;
  oiDayChange: number | null;
  tsInMillis: number | null;
  lastTradeTime: number | null;
}

export type BatchTicks = Record<string, BatchTick>;

interface Options {
  contractIds: string[];
  exchange?: 'NSE' | 'BSE' | 'MCX';
  cadenceMs: number;
  enabled: boolean;
}

export function useFnoBatchTicks({ contractIds, exchange = 'NSE', cadenceMs, enabled }: Options): BatchTicks | null {
  const [ticks, setTicks] = useState<BatchTicks | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<{ attempt: number; timer: number | null }>({ attempt: 0, timer: null });
  const accessToken = useSupabaseAccessToken();
  const visible = usePageVisible();

  // Stable key so a reorder of the same ids does not reconnect.
  const idsKey = contractIds.slice().sort().join(',');

  useEffect(() => {
    if (!enabled || !idsKey) {
      setTicks(null);
      return;
    }
    const endpoint = fnoStreamUrl(accessToken);
    if (!endpoint) {
      setTicks(null);
      return;
    }
    if (!visible) return; // app in background: keep the last value, reconnect on return
    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      let ws: WebSocket;
      try { ws = new WebSocket(endpoint); } catch { scheduleRetry(); return; }
      wsRef.current = ws;
      // If the open stalls — Supabase cold-start of ~1 s, the browser's own
      // "WS connection failed" log would fire from a stuck handshake — pull
      // the plug so our scheduleRetry runs on a predictable cadence instead
      // of waiting on the browser's internal timeout.
      const stall = setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          try { ws.close(); } catch {}
        }
      }, 6000);
      const clearStall = () => clearTimeout(stall);
      ws.addEventListener('open', clearStall, { once: true });
      ws.addEventListener('close', clearStall, { once: true });
      // Same lag detector as useFnoStream — server stamps batch frames with
      // a monotonic seq; after MAX_MISSED gaps we force a reconnect.
      let lastSeq = 0;
      let missed = 0;
      const MAX_MISSED = 3;
      ws.onopen = () => {
        retryRef.current.attempt = 0;
        lastSeq = 0;
        missed = 0;
        ws.send(JSON.stringify({
          op: 'subscribe-batch',
          contractIds: idsKey.split(','),
          exchange,
          cadenceMs,
        }));
      };
      ws.onmessage = ev => {
        if (cancelled) return;
        try {
          const m = JSON.parse(String(ev.data));
          const seq = typeof m?.seq === 'number' ? m.seq : 0;
          if (seq && lastSeq && seq > lastSeq + 1) {
            missed += 1;
            if (missed >= MAX_MISSED) {
              console.warn('[fno-batch] too many missed updates, reconnecting');
              try { ws.close(); } catch {}
              return;
            }
          } else if (seq) { missed = 0; }
          if (seq) lastSeq = seq;
          if (m?.type === 'batch' && m.ticks) {
            setTicks(prev => ({ ...prev, ...m.ticks }));
          }
        } catch { /* ignore */ }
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
    // Stagger the batch open behind the chain WS so a cold-start on
    // fno-stream wakes once (serving the chain subscribe) before the batch
    // connect lands — otherwise the two parallel opens race and one of them
    // surfaces as "WebSocket connection failed" in the console.
    const openTimer = setTimeout(connect, 300);
    return () => {
      cancelled = true;
      clearTimeout(openTimer);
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
  }, [idsKey, exchange, cadenceMs, enabled, accessToken, visible]);

  return ticks;
}
