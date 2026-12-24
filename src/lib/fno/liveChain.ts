// Live option chain integration for the F&O UI.
// Calls the authenticated fno-live edge function, transforms Contract[] into the
// ChainRow[] shape the OptionChainTable renders, computes Greeks locally from the
// live IV, and falls back to the analytical Black-Scholes model when the provider
// returns `status: unavailable`.

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requestLiveFno } from './liveRequest';
import { liveRefreshInterval } from '../../../supabase/functions/_shared/fno/refresh';
import type { Contract } from '../../../supabase/functions/_shared/fno/model';
import { analyticalProvider, futuresBoard, type ChainRow, type FutureQuote } from '../../../supabase/functions/_shared/options/chain';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { buildLiveChain } from './chainRows';
import { chainAnalytics, type ChainAnalytics } from './chainAnalytics';
import { sessionOpenFor } from './session';
import { marketInputs, type FnoQuote } from './api';
import { useFnoSettings } from './config';
import { useSubscription } from '@/hooks/useSubscription';
import { useFnoStream } from './stream';
import { chainPollSeconds } from '../../../supabase/functions/_shared/options/settings';

export type LiveChainSource = 'live' | 'model' | 'unavailable';

/** How long to wait for exchange prices before showing estimates instead of a spinner. */
const PATIENCE_MS = 8_000;

/** True once `waiting` has lasted too long for this `key`. */
export function useOverdue(waiting: boolean, key: string, ms = PATIENCE_MS): boolean {
  const [overdueKey, setOverdueKey] = useState<string | null>(null);
  useEffect(() => {
    if (!waiting) { setOverdueKey(null); return; }
    const timer = window.setTimeout(() => setOverdueKey(key), ms);
    return () => window.clearTimeout(timer);
  }, [waiting, key, ms]);
  return waiting && overdueKey === key;
}

export interface LiveChainResult {
  /** Strikes inside the user's range around the money. */
  rows: ChainRow[];
  /** Totals over every strike of the expiry, not just `rows`. */
  analytics: ChainAnalytics;
  /** Underlying price that came with this chain; null on model prices. */
  spot: number | null;
  source: LiveChainSource;
  /** First answer for this contract month is still on its way; `rows` are estimates until then. */
  loading?: boolean;
  status?: 'available' | 'degraded' | 'unavailable';
  message?: string;
  ageSeconds?: number;
  marketClosed?: boolean;
  stale?: boolean;
  snapshotAt?: string;
  providerName?: string;
  retryAfterSeconds?: number;
}

interface LiveSuccess {
  pagination?: { nextOffset: number | null };
  status: 'available' | 'degraded';
  snapshot: { source: string; exchangeAt: string; contracts: Contract[]; underlying: { lastPrice: number | null; marketStatus: string } };
  freshness: { ageSeconds: number; stale: boolean; marketClosed: boolean };
  expiries?: string[];
  message?: string;
  retryAfterSeconds?: number;
}

interface LiveUnavailable { status: 'unavailable'; code: string; message: string; retryAfterSeconds: number }

type LiveResponse = LiveSuccess | LiveUnavailable;

async function invokeFnoLive(body: Record<string, unknown>): Promise<LiveResponse | null> {
  return requestLiveFno<LiveResponse>(body);
}

const PAGE = 200;
const MAX_PAGES = 4;

/** The server returns at most 200 strikes per request, lowest first. Indices list more than
 *  that, so stopping at page one silently dropped the highest strikes from PCR and Max Pain. */
export async function fetchFullChain(symbol: string, expiry: string, request = invokeFnoLive): Promise<LiveResponse | null> {
  const page = (offset: number) => request({ operation: 'option-chain', underlying: symbol, expiry, offset, limit: PAGE });
  const first = await page(0);
  if (!first || first.status === 'unavailable') return first;
  const contracts = [...first.snapshot.contracts];
  let next = first.pagination?.nextOffset ?? null;
  for (let i = 1; next != null && i < MAX_PAGES; i++) {
    const more = await page(next);
    if (!more || more.status === 'unavailable') break;
    contracts.push(...more.snapshot.contracts);
    next = more.pagination?.nextOffset ?? null;
  }
  return { ...first, snapshot: { ...first.snapshot, contracts } };
}

export interface UseLiveChainInput {
  symbol: string;
  expiry: string;
  quote: FnoQuote | undefined;
  range: number;
  enabled: boolean;
}

export function useFnoLiveChain({ symbol, expiry, quote, range, enabled }: UseLiveChainInput): LiveChainResult {
  // Chain cadence follows the same tiered policy as the quote:
  //   free  → REST poll via useQuery at freePollSeconds (5 s default)
  //   pro   → WebSocket push via fno-stream at proPollSeconds (0.4 s default)
  //   closed/degraded → degradedPollSeconds (30 s default)
  // The server is single-flight per instrument, so many clients subscribed at
  // 0.4 s still fan out to one the upstream call per `refreshSeconds` tick.
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  // Plan-string tier (see fno/api.ts for the rationale — not replay authz).
  const advanced = plan === 'pro' || plan === 'trader';
  // Honour market state in the BASE cadence too (not just after first
  // fetch). On a weekend / outside session hours we were still polling at
  // 0.4 s / 5 s because the server hadn't yet told us "market closed" —
  // that produced a 5-call-per-25-s flood on page load even with nothing
  // open. The instrument's own exchange session is the cheap pre-check (MCX runs to 23:30).
  const marketOpenNow = sessionOpenFor(symbol);
  const basePollSeconds = chainPollSeconds(settings, advanced, marketOpenNow);

  // Pro tier uses the WebSocket push stream. REST polling stays as the
  // fallback (and the only path for free tier) so transient WS failures
  // never leave the board stuck.
  const streamCadenceMs = Math.max(200, Math.round(basePollSeconds * 1000));
  const stream = useFnoStream({
    symbol,
    expiry,
    kind: 'options',
    cadenceMs: streamCadenceMs,
    enabled: enabled && advanced && !!symbol && !!expiry,
  });

  const query = useQuery({
    queryKey: ['fno-live-chain', symbol, expiry],
    queryFn: () => fetchFullChain(symbol, expiry),
    // Free tier polls directly. Pro tier only polls as a slow backup while
    // the stream reconnects — using the degraded cadence floor (30 s).
    enabled: enabled && !!symbol && !!expiry && (!advanced || !stream),
    staleTime: Math.max(100, basePollSeconds * 1000 - 100),
    refetchInterval: query => {
      const d = query.state.data;
      if (!d) return chainPollSeconds(settings, advanced, true, true) * 1000;
      if (d.status === 'unavailable') {
        return Math.max((d.retryAfterSeconds ?? 60) * 1000, chainPollSeconds(settings, advanced, true, true) * 1000);
      }
      // AND server's marketClosed with local session check: either saying closed → degraded cadence.
      const openNow = !d.freshness.marketClosed && sessionOpenFor(symbol);
      return chainPollSeconds(settings, advanced, openNow, d.status === 'degraded' || d.freshness.stale) * 1000;
    },
    refetchIntervalInBackground: false,
    retry: 1,
  });

  const overdue = useOverdue(query.isLoading, `${symbol}:${expiry}`);
  const inst = useMemo(() => findInstrument(symbol), [symbol]);

  // Prefer stream data when it has arrived; fall through to React Query otherwise.
  const live: LiveResponse | null = stream ?? (query.data as LiveResponse | null) ?? null;
  const liveIsLoading = !stream && query.isLoading;

  return useMemo<LiveChainResult>(() => {
    const data = live;
    const modelFallback = (reason?: string): LiveChainResult => {
      if (!quote || !inst || !expiry) return { rows: [], analytics: chainAnalytics([]), spot: null, source: 'unavailable', message: reason ?? 'Live feed unavailable.' };
      const rows = analyticalProvider.computeChain(inst, expiry, marketInputs(quote), range);
      return { rows, analytics: chainAnalytics(rows), spot: null, source: 'model', message: reason };
    };
    if (!enabled || !inst || !expiry || !quote) return modelFallback();
    if (query.isLoading) return overdue ? modelFallback('Exchange prices are taking longer than usual.') : { ...modelFallback(), loading: true };
    if (!data) return modelFallback('Sign in required for live feed.');
    if (data.status === 'unavailable') {
      return { ...modelFallback(data.message), status: 'unavailable', retryAfterSeconds: data.retryAfterSeconds };
    }
    const last = data.snapshot.underlying.lastPrice;
    const spot = last != null && last > 0 ? last : quote.spot;
    const { rows, analytics } = buildLiveChain({ contracts: data.snapshot.contracts, expiry, spot, nowMs: quote.pricedAt ?? quote.asOf ?? Date.now(), fallbackIv: quote.iv, range });
    if (!rows.length) return { ...modelFallback('Live feed has no strikes for this expiry.'), status: 'degraded' };
    return {
      rows,
      analytics,
      spot,
      source: 'live',
      status: data.status,
      ageSeconds: data.freshness.ageSeconds,
      stale: data.freshness.stale,
      marketClosed: data.freshness.marketClosed,
      snapshotAt: data.snapshot.exchangeAt,
      providerName: data.snapshot.source,
      message: data.message,
    };
  }, [live, query.isLoading, overdue, enabled, inst, expiry, quote, range]);
}

// ── Live futures board ────────────────────────────────────────────────────

export interface LiveFuturesResult {
  board: FutureQuote[];
  source: LiveChainSource;
  status?: 'available' | 'degraded' | 'unavailable';
  message?: string;
  ageSeconds?: number;
  marketClosed?: boolean;
  snapshotAt?: string;
  providerName?: string;
}

/** Commodity contracts arrive without prices of their own. Commodity options are written on the
 *  front-month future, so the chain's underlying price is that contract's last price. */
export function priceFrontContract(board: FutureQuote[], underlying: number | null): FutureQuote[] {
  if (!(underlying != null && underlying > 0) || board.some(f => f.ltp > 0)) return board;
  return board.map((f, i) => (i === 0 ? { ...f, ltp: underlying, basis: 0 } : f));
}

function futuresFromContracts(contracts: Contract[], spot: number): FutureQuote[] {
  return contracts
    .filter(c => c.kind === 'futures')
    .map(c => {
      const ltp = c.ltp ?? 0;
      const basis = Number((ltp - spot).toFixed(2));
      return {
        expiry: c.expiry,
        ltp,
        basis,
        changePct: c.changePercent ?? null,
        lotSize: c.lotSize ?? 0,
        oi: c.oi ?? null,
        volume: c.volume ?? null,
        bid: c.bid ?? null,
        ask: c.ask ?? null,
        contractId: c.id,
      } as FutureQuote;
    })
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
}

export function useFnoLiveFutures({ symbol, quote, enabled }: { symbol: string; quote: FnoQuote | undefined; enabled: boolean }): LiveFuturesResult {
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  const advanced = plan === 'pro' || plan === 'trader';
  const pollSeconds = chainPollSeconds(settings, advanced, sessionOpenFor(symbol));
  const streamCadenceMs = Math.max(200, Math.round(pollSeconds * 1000));
  const stream = useFnoStream({
    symbol,
    kind: 'futures',
    cadenceMs: streamCadenceMs,
    enabled: enabled && advanced && !!symbol,
  });
  const query = useQuery({
    queryKey: ['fno-live-futures', symbol],
    queryFn: () => invokeFnoLive({ operation: 'futures', underlying: symbol, offset: 0, limit: 50 }),
    enabled: enabled && !!symbol && (!advanced || !stream),
    staleTime: Math.max(100, pollSeconds * 1000 - 100),
    refetchInterval: query => liveRefreshInterval(query.state.data, advanced ? Math.max(pollSeconds, chainPollSeconds(settings, advanced, true, true)) : pollSeconds, chainPollSeconds(settings, advanced, true, true)),
    refetchIntervalInBackground: false,
    retry: 1,
  });

  const inst = useMemo(() => findInstrument(symbol), [symbol]);
  const commodity = inst?.exchange === 'MCX';

  return useMemo<LiveFuturesResult>(() => {
    const data = (stream ?? query.data) as LiveResponse | null;
    const modelBoard = (): FutureQuote[] => (!quote || !inst ? [] : futuresBoard(inst, marketInputs(quote)));
    const modelFallback = (reason?: string): LiveFuturesResult => {
      const board = modelBoard();
      if (!board.length) return { board: [], source: 'unavailable', message: reason };
      return { board, source: 'model', message: reason };
    };
    if (!enabled || !inst || !quote) return modelFallback();
    if (query.isLoading && !data) return modelFallback();
    if (!data) return modelFallback('Sign in required for live feed.');
    if (data.status === 'unavailable') return { ...modelFallback(data.message), status: 'unavailable' };
    const spot = data.snapshot.underlying.lastPrice ?? quote.spot;
    let liveBoard = futuresFromContracts(data.snapshot.contracts, spot);
    if (commodity) liveBoard = priceFrontContract(liveBoard, data.snapshot.underlying.lastPrice);
    // Merge: start with model board (so UI has every monthly expiry), override
    // each row with the live LTP + basis + oi + volume when the provider has
    // that expiry. Guarantees the user sees real LTP for Dec Fut even if we
    // only got partial coverage (e.g. far-month missing from the feed).
    // Not for commodities: their real expiries follow each contract's own calendar, so the model's
    // month-end dates are contracts that do not exist.
    const base = commodity && liveBoard.length ? [] : modelBoard();
    const merged: FutureQuote[] = base.map((m) => {
      const live = liveBoard.find((l) => l.expiry === m.expiry);
      if (!live || !(live.ltp > 0)) return m;
      return { ...m, ...live };
    });
    // Append any live-only expiries the model didn't surface.
    for (const l of liveBoard) if (!merged.some((row) => row.expiry === l.expiry)) merged.push(l);
    merged.sort((a, b) => a.expiry.localeCompare(b.expiry));
    const anyLive = liveBoard.some((l) => l.ltp > 0);
    if (!merged.length) return { ...modelFallback('Live feed has no futures contracts.'), status: 'degraded' };
    return {
      board: merged,
      source: anyLive ? 'live' : 'model',
      status: data.status,
      ageSeconds: data.freshness.ageSeconds,
      marketClosed: data.freshness.marketClosed,
      snapshotAt: data.snapshot.exchangeAt,
      providerName: data.snapshot.source,
      message: data.message,
    };
  }, [stream, query.data, query.isLoading, enabled, inst, quote, commodity]);
}
