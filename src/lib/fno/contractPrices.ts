// Exchange prices of single contracts. Positions, order sheets and strategies use them, so they show the
// same price as the option chain, the chart and the server's fill. Without them these screens showed a
// calculated price, which was off by several rupees.
import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQueryClient, type Query, type QueryClient } from '@tanstack/react-query';
import { useSubscription } from '@/hooks/useSubscription';
import { contractKey, type ContractRef } from '../../../supabase/functions/_shared/options/chain';
import { chainPollSeconds } from '../../../supabase/functions/_shared/options/settings';
import { MAX_PRICED_CONTRACTS, pickPrices, type ContractPrice } from '../../../supabase/functions/_shared/fno/prices';
import type { Snapshot } from '../../../supabase/functions/_shared/fno/model';
import { useFnoSettings } from './config';
import { requestLiveFno } from './liveRequest';
import { sessionOpenFor } from './session';
import type { FnoQuote } from './api';

export type InstrumentContract = ContractRef & { instrument: string; expiry: string };
interface PricesAnswer { status: 'available' | 'degraded'; prices: Record<string, ContractPrice> }
type Answer = PricesAnswer | { status: 'unavailable'; retryAfterSeconds: number };

/** After this long a calculated price, marked as an estimate, is better than a dash. */
const PATIENCE_MS = 6_000;

/** Every contract once, grouped by instrument and in a fixed order, so the same holding is one request. */
export function contractsByInstrument(contracts: InstrumentContract[]): [string, (ContractRef & { expiry: string })[]][] {
  const groups = new Map<string, Map<string, ContractRef & { expiry: string }>>();
  for (const { instrument, kind, strike, optionType, expiry } of contracts) {
    const group = groups.get(instrument) ?? new Map();
    groups.set(instrument, group.set(contractKey({ kind, strike, optionType }, expiry), kind === 'future' ? { kind, expiry } : { kind, strike, optionType, expiry }));
  }
  return [...groups].map(([instrument, group]) => [instrument, [...group].sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_PRICED_CONTRACTS).map(([, c]) => c)]);
}

/** The quote with exchange prices in it, where `priceLeg` finds them. */
export function withPrices(quote: FnoQuote, prices: Record<string, ContractPrice> | undefined): FnoQuote {
  if (!prices || !Object.keys(prices).length) return quote;
  return { ...quote, listed: { estimated: quote.listed?.estimated ?? [], prices: { ...quote.listed?.prices, ...Object.fromEntries(Object.entries(prices).map(([key, p]) => [key, p.ltp])) } } };
}

/** True when no exchange price is known for this contract, so the number shown is calculated. */
export const isEstimate = (quote: FnoQuote | undefined, leg: ContractRef, expiry: string) => !((quote?.listed?.prices[contractKey(leg, expiry)] ?? 0) > 0);

/** Prices another screen has just loaded, so an order sheet does not wait for a number the app already shows. */
export function knownPrices(client: QueryClient, symbol: string, wanted: (ContractRef & { expiry: string })[], maxAgeMs: number): Record<string, ContractPrice> {
  const keys = new Set(wanted.map(c => contractKey(c, c.expiry)));
  const out: Record<string, ContractPrice> = {};
  const recent = ['fno-live-chain', 'fno-live-futures', 'fno-contract-prices']
    .flatMap(name => client.getQueryCache().findAll({ queryKey: [name, symbol] }))
    .filter(q => q.state.data && Date.now() - q.state.dataUpdatedAt <= maxAgeMs)
    .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt);
  for (const query of recent) {
    const data = query.state.data as { prices?: Record<string, ContractPrice>; snapshot?: Snapshot };
    const prices = data.prices ?? (data.snapshot ? pickPrices([data.snapshot], wanted) : {});
    for (const [key, price] of Object.entries(prices)) if (keys.has(key)) out[key] = price;
  }
  return out;
}

/** One repeating request per instrument for exactly these contracts. */
function usePriceAnswers(groups: ReturnType<typeof contractsByInstrument>) {
  const client = useQueryClient();
  const settings = useFnoSettings();
  const { plan } = useSubscription();
  const advanced = plan === 'pro' || plan === 'trader';
  return useQueries({
    queries: groups.map(([symbol, wanted]) => {
      // One request a second in total, however many instruments are held: the feed has a limit per account.
      const poll = (degraded: boolean) => Math.max(1, groups.length, chainPollSeconds(settings, advanced, sessionOpenFor(symbol), degraded)) * 1000;
      return {
        queryKey: ['fno-contract-prices', symbol, wanted.map(c => contractKey(c, c.expiry)).join(',')],
        queryFn: () => requestLiveFno<Answer>({ operation: 'prices', underlying: symbol, contracts: wanted }),
        staleTime: Math.max(500, poll(false) - 200),
        refetchInterval: (query: Query<Answer | null>) => {
          const data = query.state.data;
          return data?.status === 'unavailable' ? Math.max(data.retryAfterSeconds * 1000, poll(true)) : poll(query.state.error !== null);
        },
        refetchIntervalInBackground: false,
        // Until the answer is there: what this list or another screen already knows about these contracts.
        placeholderData: (previous: Answer | null | undefined): Answer | null | undefined => {
          const known = knownPrices(client, symbol, wanted, sessionOpenFor(symbol) ? 10_000 : 10 * 60_000);
          if (previous && previous.status !== 'unavailable') return { ...previous, prices: { ...previous.prices, ...known } };
          return wanted.every(c => known[contractKey(c, c.expiry)]) ? { status: 'available', prices: known } : previous;
        },
        retry: 1,
      };
    }),
  });
}

/** Adds exchange prices for these contracts to the quotes. While the first answer is on its way the
 *  instrument is left out, so a screen shows a dash and never a number that jumps a second later. */
export function usePricedQuotes(quotes: Map<string, FnoQuote>, contracts: InstrumentContract[]): Map<string, FnoQuote> {
  const groups = contractsByInstrument(contracts);
  const results = usePriceAnswers(groups);
  const waiting = results.some(r => r.isLoading);
  const [patience, setPatience] = useState(true);
  useEffect(() => {
    if (!waiting) { setPatience(true); return; }
    const timer = window.setTimeout(() => setPatience(false), PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  // Changes when an answer arrives; the list of results itself is new on every render.
  const version = results.map(r => `${r.dataUpdatedAt}:${r.isLoading}`).join();
  return useMemo(() => {
    const out = new Map(quotes);
    groups.forEach(([symbol], i) => {
      const quote = quotes.get(symbol), data = results[i].data;
      if (!quote) return;
      if (results[i].isLoading && patience) out.delete(symbol);
      else out.set(symbol, withPrices(quote, data && data.status !== 'unavailable' ? data.prices : undefined));
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, version, patience]);
}

/** The same for one instrument. */
export function usePricedQuote(quote: FnoQuote | undefined, contracts: Omit<InstrumentContract, 'instrument'>[]): FnoQuote | undefined {
  const quotes = useMemo(() => new Map(quote ? [[quote.symbol, quote]] : []), [quote]);
  return usePricedQuotes(quotes, quote ? contracts.map(c => ({ ...c, instrument: quote.symbol })) : []).get(quote?.symbol ?? '');
}

/** Price and day change of single contracts, by instrument and `contractKey`; missing until the answer is there. */
export function useContractPrices(contracts: InstrumentContract[]): (contract: InstrumentContract) => ContractPrice | undefined {
  const groups = contractsByInstrument(contracts);
  const results = usePriceAnswers(groups);
  return ({ instrument, expiry, ...leg }) => {
    const data = results[groups.findIndex(([symbol]) => symbol === instrument)]?.data;
    return data && data.status !== 'unavailable' ? data.prices[contractKey(leg, expiry)] : undefined;
  };
}
