// Live option chain integration for the F&O UI.
// Calls the authenticated fno-live edge function, transforms Contract[] into the
// ChainRow[] shape the OptionChainTable renders, computes Greeks locally from the
// live IV. When the provider has no prices the strikes stay away and the screen says so: a calculated
// price looked like a quote and was often far from it.

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requestLiveFno } from './liveRequest';
import { liveRefreshInterval } from '../../../supabase/functions/_shared/fno/refresh';
import type { Contract } from '../../../supabase/functions/_shared/fno/model';
import { futuresBoard, type ChainRow, type FutureQuote } from '../../../supabase/functions/_shared/options/chain';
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

const NO_PRICES = 'Exchange prices are not available right now. We keep trying.';

/** How long a spinner stays before the screen says that prices are late. */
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
  /** Underlying price that came with this chain; null without one. */
  spot: number | null;
  source: LiveChainSource;
  /** First answer for this contract month is still on its way. */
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
  pagination?: { nextOffset: number | null; total?: number };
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
  // The rest at once: one after the other made a long chain wait for every page.
  const { nextOffset = null, total = 0 } = first.pagination ?? {};
  const offsets: number[] = [];
  for (let at = nextOffset; at != null && at < total && offsets.length < MAX_PAGES - 1; at += PAGE) offsets.push(at);
  const more = await Promise.all(offsets.map(page));
  const contracts = [first, ...more].flatMap(p => (p && p.status !== 'unavailable' ? p.snapshot.contracts : []));
  return { ...first, snapshot: { ...first.snapshot, contracts } };
}

export const fetchFutures = (symbol: string) => invokeFnoLive({ operation: 'futures', underlying: symbol, offset: 0, limit: 50 });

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
  // open. The instrument's own exchange session is the cheap pre-check (MCX runs until late evening).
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
    const without = (message = NO_PRICES): LiveChainResult => ({ rows: [], analytics: chainAnalytics([]), spot: null, source: 'unavailable', message });
    if (!enabled || !inst || !expiry || !quote) return without();
    if (query.isLoading) return overdue ? without('Exchange prices are taking longer than usual.') : { ...without(), loading: true };
    if (!data) return without();
    if (data.status === 'unavailable') {
      return { ...without(data.message), status: 'unavailable', retryAfterSeconds: data.retryAfterSeconds };
    }
    const last = data.snapshot.underlying.lastPrice;
    const spot = last != null && last > 0 ? last : quote.spot;
    const { rows, analytics } = buildLiveChain({ contracts: data.snapshot.contracts, expiry, spot, nowMs: quote.pricedAt ?? quote.asOf ?? Date.now(), fallbackIv: quote.iv, range });
    if (!rows.length) return { ...without('The exchange lists no strikes for this expiry yet.'), status: 'degraded' };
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
    queryFn: () => fetchFutures(symbol),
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
    // Contract months and lot sizes are known without the feed, prices are not.
    const unpriced = (): FutureQuote[] => (!quote || !inst ? [] : futuresBoard(inst, marketInputs(quote)).map(f => ({ ...f, ltp: 0, basis: 0, changePct: null })));
    const without = (message?: string): LiveFuturesResult => ({ board: unpriced(), source: 'unavailable', message });
    if (!enabled || !inst || !quote) return without();
    if (query.isLoading && !data) return without();
    if (!data) return without(NO_PRICES);
    if (data.status === 'unavailable') return { ...without(data.message), status: 'unavailable' };
    const spot = data.snapshot.underlying.lastPrice ?? quote.spot;
    let liveBoard = futuresFromContracts(data.snapshot.contracts, spot);
    if (commodity) liveBoard = priceFrontContract(liveBoard, data.snapshot.underlying.lastPrice);
    // Start with every monthly expiry and fill in what the provider has, so a month without a price
    // still shows up (with a dash). Not for commodities: their real expiries follow each contract's own
    // calendar, so our month-end dates are contracts that do not exist.
    const base = commodity && liveBoard.length ? [] : unpriced();
    const merged: FutureQuote[] = base.map((m) => {
      const live = liveBoard.find((l) => l.expiry === m.expiry);
      if (!live || !(live.ltp > 0)) return m;
      return { ...m, ...live };
    });
    // Append any live-only expiries the model didn't surface.
    for (const l of liveBoard) if (!merged.some((row) => row.expiry === l.expiry)) merged.push(l);
    merged.sort((a, b) => a.expiry.localeCompare(b.expiry));
    const anyLive = liveBoard.some((l) => l.ltp > 0);
    if (!merged.length) return { ...without('The feed has no futures contracts for this instrument.'), status: 'degraded' };
    return {
      board: merged,
      source: anyLive ? 'live' : 'unavailable',
      status: data.status,
      ageSeconds: data.freshness.ageSeconds,
      marketClosed: data.freshness.marketClosed,
      snapshotAt: data.snapshot.exchangeAt,
      providerName: data.snapshot.source,
      message: data.message,
    };
  }, [stream, query.data, query.isLoading, enabled, inst, quote, commodity]);
}
