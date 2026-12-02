// Live option chain integration for the F&O UI.
// Calls the authenticated fno-live edge function, transforms Contract[] into the
// ChainRow[] shape the OptionChainTable renders, computes Greeks locally from the
// live IV, and falls back to the analytical Black-Scholes model when the provider
// returns `status: unavailable`.

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { FNO_ON_SEPARATE_PROJECT, fnoSupabase } from '@/integrations/supabase/fnoClient';
import type { Contract } from '../../../supabase/functions/_shared/fno/model';
import { analyticalProvider, atmStrike, futuresBoard, type ChainRow, type FutureQuote, type OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import { DEFAULT_RATE, greeks as bsGreeks, intrinsic as bsIntrinsic, yearsTo, type OptionType } from '../../../supabase/functions/_shared/options/math';
import { expiryMs, findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import { marketInputs, type FnoQuote } from './api';
import { useFnoSettings } from './config';
import { useSubscription } from '@/hooks/useSubscription';
import { useFnoStream } from './stream';
import { chainPollSeconds } from '../../../supabase/functions/_shared/options/settings';

// NSE regular session: Mon-Fri 09:15-15:30 IST. Used for the INITIAL
// cadence pre-check so a weekend page load doesn't fire at live-tier
// intervals before the server has had a chance to say "market closed".
function isNseOpenClient(): boolean {
  const now = new Date();
  let istMin = now.getUTCHours() * 60 + now.getUTCMinutes() + 330;
  let dayShift = 0;
  if (istMin >= 1440) { istMin -= 1440; dayShift = 1; }
  const istDay = (now.getUTCDay() + dayShift) % 7;
  if (istDay === 0 || istDay === 6) return false;
  return istMin >= 9 * 60 + 15 && istMin <= 15 * 60 + 30;
}

export type LiveChainSource = 'live' | 'model' | 'unavailable';

export interface LiveChainResult {
  rows: ChainRow[];
  source: LiveChainSource;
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
  // When F&O is pointed at a separate Supabase project (VITE_FNO_SUPABASE_URL),
  // the Lovable session JWT won't validate there — call anonymously. Otherwise
  // forward the user's session so the shared Supabase enforces per-user limits.
  const headers: Record<string, string> = {};
  if (!FNO_ON_SEPARATE_PROJECT) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    headers.Authorization = `Bearer ${session.access_token}`;
  }
  const { data, error } = await fnoSupabase.functions.invoke('fno-live', { body, headers });
  if (error) {
    const context = (error as { context?: Response }).context;
    const status = context?.status;
    if (status === 429) return { status: 'unavailable', code: 'rate_limited', message: 'Live feed is rate-limited. Showing model prices.', retryAfterSeconds: 30 };
    if (status === 404 || status === 400) return { status: 'unavailable', code: 'not_configured', message: 'Live feed is not available for this instrument.', retryAfterSeconds: 300 };
    throw error;
  }
  return data as LiveResponse;
}

function moneyness(strike: number, spot: number, atm: number, type: OptionType): 'ITM' | 'ATM' | 'OTM' {
  if (strike === atm) return 'ATM';
  if (type === 'CE') return strike < spot ? 'ITM' : 'OTM';
  return strike > spot ? 'ITM' : 'OTM';
}

function quoteFromContract(contract: Contract, spot: number, atm: number, expiry: string, nowMs: number, fallbackIv: number): OptionQuote {
  const type: OptionType = contract.optionType === 'PE' ? 'PE' : 'CE';
  const strike = Number(contract.strike ?? 0);
  // Prefer provider IV; fall back to the quote's base IV when the row is missing it.
  const iv = contract.iv && Number.isFinite(contract.iv) && contract.iv > 0 ? contract.iv : fallbackIv;
  const T = yearsTo(expiryMs(expiry), nowMs);
  const g = bsGreeks(type, spot, strike, T, DEFAULT_RATE, iv);
  const intr = bsIntrinsic(type, spot, strike);
  const ltp = contract.ltp ?? 0;
  return {
    strike,
    type,
    ltp,
    changePct: contract.changePercent ?? null,
    iv,
    intrinsic: intr,
    timeValue: Math.max(0, ltp - intr),
    moneyness: moneyness(strike, spot, atm, type),
    ...g,
    oi: contract.oi ?? null,
    oiChange: contract.oiChange ?? null,
    volume: contract.volume ?? null,
    bid: contract.bid ?? null,
    ask: contract.ask ?? null,
  };
}

function transformContracts(contracts: Contract[], expiry: string, spot: number, step: number, nowMs: number, fallbackIv: number, range: number): ChainRow[] {
  const atm = atmStrike(spot, step);
  const byStrike = new Map<number, { ce?: Contract; pe?: Contract }>();
  for (const c of contracts) {
    if (c.expiry !== expiry || c.strike === null) continue;
    const entry = byStrike.get(c.strike) ?? {};
    if (c.optionType === 'CE') entry.ce = c;
    else if (c.optionType === 'PE') entry.pe = c;
    byStrike.set(c.strike, entry);
  }
  const rows: ChainRow[] = [];
  for (const [strike, pair] of byStrike) {
    const ce = pair.ce ? quoteFromContract(pair.ce, spot, atm, expiry, nowMs, fallbackIv) : null;
    const pe = pair.pe ? quoteFromContract(pair.pe, spot, atm, expiry, nowMs, fallbackIv) : null;
    if (!ce || !pe) continue;
    rows.push({ strike, ce, pe });
  }
  rows.sort((a, b) => a.strike - b.strike);
  // Trim symmetrically around ATM to the same `range` window the model view uses.
  const atmIndex = rows.findIndex(r => r.strike === atm);
  if (atmIndex < 0 || range <= 0) return rows;
  const start = Math.max(0, atmIndex - range);
  const end = Math.min(rows.length, atmIndex + range + 1);
  return rows.slice(start, end);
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
  // 0.4 s still fan out to one Groww call per `refreshSeconds` tick.
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  // Plan-string tier (see fno/api.ts for the rationale — not replay authz).
  const advanced = plan === 'pro' || plan === 'trader';
  // Honour market state in the BASE cadence too (not just after first
  // fetch). On a weekend / outside session hours we were still polling at
  // 0.4 s / 5 s because the server hadn't yet told us "market closed" —
  // that produced a 5-call-per-25-s flood on page load even with nothing
  // open. Client clock → NSE hours is the cheap pre-check.
  const marketOpenNow = isNseOpenClient();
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
    queryFn: () => invokeFnoLive({ operation: 'option-chain', underlying: symbol, expiry, offset: 0, limit: 200 }),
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
      const openNow = !d.freshness.marketClosed && isNseOpenClient();
      return chainPollSeconds(settings, advanced, openNow, d.status === 'degraded' || d.freshness.stale) * 1000;
    },
    refetchIntervalInBackground: false,
    retry: 1,
  });

  const inst = useMemo(() => findInstrument(symbol), [symbol]);

  // Prefer stream data when it has arrived; fall through to React Query otherwise.
  const live: LiveResponse | null = stream ?? (query.data as LiveResponse | null) ?? null;
  const liveIsLoading = !stream && query.isLoading;

  return useMemo<LiveChainResult>(() => {
    const data = live;
    const modelFallback = (reason?: string): LiveChainResult => {
      if (!quote || !inst || !expiry) return { rows: [], source: 'unavailable', message: reason ?? 'Live feed unavailable.' };
      const rows = analyticalProvider.computeChain(inst, expiry, marketInputs(quote), range);
      return { rows, source: 'model', message: reason };
    };
    if (!enabled || !inst || !expiry || !quote) return modelFallback();
    if (query.isLoading) return modelFallback();
    if (!data) return modelFallback('Sign in required for live feed.');
    if (data.status === 'unavailable') {
      return { ...modelFallback(data.message), status: 'unavailable', retryAfterSeconds: data.retryAfterSeconds };
    }
    const spot = data.snapshot.underlying.lastPrice ?? quote.spot;
    const step = quote.strikeStep ?? inst.strikeStep;
    const rows = transformContracts(data.snapshot.contracts, expiry, spot, step, quote.pricedAt ?? quote.asOf ?? Date.now(), quote.iv, range);
    if (!rows.length) return { ...modelFallback('Live feed has no strikes for this expiry.'), status: 'degraded' };
    return {
      rows,
      source: 'live',
      status: data.status,
      ageSeconds: data.freshness.ageSeconds,
      stale: data.freshness.stale,
      marketClosed: data.freshness.marketClosed,
      snapshotAt: data.snapshot.exchangeAt,
      providerName: data.snapshot.source,
      message: data.message,
    };
  }, [query.data, query.isLoading, enabled, inst, expiry, quote, range]);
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
        contractId: c.id,
      } as FutureQuote;
    })
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
}

export function useFnoLiveFutures({ symbol, quote, enabled }: { symbol: string; quote: FnoQuote | undefined; enabled: boolean }): LiveFuturesResult {
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  const advanced = plan === 'pro' || plan === 'trader';
  const pollSeconds = chainPollSeconds(settings, advanced, isNseOpenClient());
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
    refetchInterval: pollSeconds * 1000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

  const inst = useMemo(() => findInstrument(symbol), [symbol]);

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
    const liveBoard = futuresFromContracts(data.snapshot.contracts, spot);
    // Merge: start with model board (so UI has every monthly expiry), override
    // each row with the live LTP + basis + oi + volume when the provider has
    // that expiry. Guarantees the user sees real LTP for Dec Fut even if we
    // only got partial coverage (e.g. far-month missing from the feed).
    const base = modelBoard();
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
  }, [stream, query.data, query.isLoading, enabled, inst, quote]);
}
