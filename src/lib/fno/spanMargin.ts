// Client hook for the fno-span-margin edge function.
//
// Server-side (supabase/functions/fno-span-margin) proxies Upstox's public
// SPAN+exposure calculator — same source ZeroStake displays. This hook
// sends the current ticket's legs (with native symbol + ISO expiry so the
// server can resolve Upstox instrumentKeys) and returns the real margin
// number so the ticket shows "Req ₹1,90,337.55" that matches Upstox's
// display, not the flat 11.4 % approximation.
//
// Falls back silently to null when the upstream is unreachable — the caller
// should use the ledger's own `requiredMargin()` in that case.

import { useQuery } from '@tanstack/react-query';
import { fnoSupabase } from '@/integrations/supabase/fnoClient';

const PROXY_BASE = (import.meta.env.VITE_MARKET_API_BASE as string | undefined)?.replace(/\/$/, '');

export interface SpanLeg {
  exchange: 'NFO' | 'BFO' | 'MCX' | 'CDS';
  product: 'OPT' | 'FUT';
  scrip: string;
  option_type?: 'CE' | 'PE';
  strike_price?: number;
  qty: number;
  trade: 'buy' | 'sell';
  // Upstox lookup needs the full ISO expiry (day resolution) and native
  // symbol — scrip encoding only carries YY+MON. Optional so old code paths
  // still compile; new callers (FnoTerminalTicket) always set both.
  symbol?: string;
  expiry?: string;
}

export interface SpanMarginResult {
  total: { span: number; exposure: number; spread: number; total: number; net_option_value: number };
  per_leg: Array<{ span: number; exposure: number; spread: number; total: number; net_option_value?: number } | null>;
  stale: boolean;
  as_of: number;
  source: 'upstox_span';
}

/** Format an ISO expiry "2026-12-29" as Zerodha's scrip date tail "26DEC"
 *  (2-digit year + 3-letter month, uppercase). */
export function zerodhaScripDate(expiry: string): string {
  const [y, m] = expiry.split('-').map((n) => parseInt(n, 10));
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  return `${String(y).slice(-2)}${months[m - 1]}`;
}

/** NSE F&O symbol → Zerodha scrip stem. Handles indices (NIFTY, BANKNIFTY,
 *  FINNIFTY, SENSEX, BANKEX) and stock F&O (symbol as-is). */
export function zerodhaScrip(symbol: string, expiry: string): string {
  // Zerodha uses the same root as the trading symbol; no remapping needed for
  // the common indices. Stock F&O symbols pass straight through.
  return `${symbol.toUpperCase()}${zerodhaScripDate(expiry)}`;
}

/** Decide the Zerodha exchange code for a given F&O market. */
export function zerodhaExchange(symbol: string, marketKind: 'index' | 'stock' | 'commodity' | 'currency' | undefined): SpanLeg['exchange'] {
  if (marketKind === 'commodity') return 'MCX';
  if (marketKind === 'currency') return 'CDS';
  // BSE indices (SENSEX, BANKEX) use BFO; everything else NSE F&O.
  if (symbol === 'SENSEX' || symbol === 'BANKEX') return 'BFO';
  return 'NFO';
}

export function useSpanMargin(legs: SpanLeg[] | null) {
  return useQuery({
    queryKey: ['fno-span-margin', legs],
    enabled: !!legs && legs.length > 0,
    staleTime: 60_000,
    // SPAN risk arrays only shift slowly through the day. Refresh once a
    // minute at most; the server caches 10 min, so most hits are free.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    queryFn: async (): Promise<SpanMarginResult | null> => {
      if (!legs || !legs.length) return null;
      if (PROXY_BASE) {
        const res = await fetch(`${PROXY_BASE}/span-margin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ legs }),
        });
        if (!res.ok) throw new Error(`SPAN margin ${res.status}`);
        return await res.json() as SpanMarginResult;
      }
      const { data, error } = await fnoSupabase.functions.invoke('fno-span-margin', {
        body: { legs },
      });
      if (error) throw error;
      return data as SpanMarginResult;
    },
    retry: (count, err) => {
      // Don't hammer a broken upstream — one retry is enough to cover a
      // transient Zerodha timeout.
      if (count > 0) return false;
      const status = (err as { context?: Response })?.context?.status;
      return status != null && status >= 500;
    },
  });
}
