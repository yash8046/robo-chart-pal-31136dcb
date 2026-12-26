import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useFnoQuote } from '@/lib/fno/api';
import { atTheMoney, chainExpiry, hitSymbols, matchInstruments, matchingExpiries, parseFnoQuery, searchResults, searchTexts, type FnoSearchItem, type SearchHit } from '@/lib/fno/contractSearch';
import { fetchFullChain, fetchFutures } from '@/lib/fno/liveChain';
import { istDate, type FnoInstrument } from '../../supabase/functions/_shared/options/instruments';

const TYPING_MS = 200;

async function askService(query: string): Promise<SearchHit[]> {
  const { data, error } = await supabase.functions.invoke('market-data', { body: { action: 'search', query, limit: 25 } });
  if (error) throw error;
  return (data as { hits?: SearchHit[] } | null)?.hits ?? [];
}

const question = (text: string) => ({
  queryKey: ['fno-search', text.toLowerCase()], queryFn: () => askService(text), staleTime: 10 * 60_000, retry: 1, enabled: text.length >= 2,
});

/** Listed contracts for what is typed. The instrument itself shows at once from our own list; its futures
 *  and options follow when the search service has named them. */
export function useFnoSearch(input: string, instruments: readonly FnoInstrument[]): { items: FnoSearchItem[]; loading: boolean; failed: boolean; retry: () => void } {
  const [settled, setSettled] = useState(input);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(input), TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [input]);
  const query = useMemo(() => parseFnoQuery(settled), [settled]);
  const typed = useMemo(() => parseFnoQuery(input), [input]);

  const first = useQueries({ queries: searchTexts(query).map(question) });
  const firstVersion = first.map(a => a.dataUpdatedAt).join();
  const firstHits = useMemo(() => first.flatMap(a => a.data ?? []), [firstVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const best = useMemo(() => matchInstruments(instruments, query.text, hitSymbols(firstHits))[0]?.symbol ?? '', [instruments, query.text, firstHits]);
  const { data: answer, isLoading: quoting } = useFnoQuote(best, !!best, { preferExchange: true });
  const quote = answer?.status === 'available' && answer.quote.symbol === best ? answer.quote : null;
  const expiry = quote ? chainExpiry(query, quote.expiries) : null;
  // The option chain screen reads the same chain under the same key, so it is often there already.
  const chain = useQuery({ queryKey: ['fno-live-chain', best, expiry], queryFn: () => fetchFullChain(best, expiry ?? ''), enabled: !!expiry, staleTime: 60_000, retry: 1 });
  const listed = chain.data && chain.data.status !== 'unavailable' && expiry ? chain.data.snapshot.contracts : null;
  // The strikes are chosen once per chain: rows must not change places with every price.
  const money = useMemo(() => (listed && quote ? atTheMoney(listed, quote.spot) : []), [listed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Last fallback, when the search services are down or do not know the contract: the exchange lists behind
  // the option chain and futures screens.
  const settledFirst = first.length > 0 && !first.some(a => a.isLoading);
  const named = (type: 'Future' | 'Option') => firstHits.some(h => h.entityType === type && h.symbol === best);
  const futures = useQuery({
    queryKey: ['fno-live-futures', best], queryFn: () => fetchFutures(best), staleTime: 60_000, retry: 1,
    enabled: settledFirst && !!best && query.strike === null && !query.side && query.kind !== 'OPT' && !named('Future'),
  });
  const strikeChains = useQueries({
    queries: (settledFirst && quote && query.strike !== null && !named('Option') ? matchingExpiries(query, quote.expiries).slice(0, 3) : [])
      .map(e => ({ queryKey: ['fno-live-chain', best, e], queryFn: () => fetchFullChain(best, e), staleTime: 60_000, retry: 1 })),
  });
  const exchangeLists = [futures.data, ...strikeChains.map(q => q.data)];
  const listVersion = [futures, ...strikeChains].map(q => q.dataUpdatedAt).join();
  const extra = useMemo(() => exchangeLists.flatMap(d => (d && d.status !== 'unavailable' ? d.snapshot.contracts : [])), [listVersion, best]); // eslint-disable-line react-hooks/exhaustive-deps
  const falling = futures.isLoading || strikeChains.some(q => q.isLoading);

  const matches = useMemo(() => matchInstruments(instruments, typed.text, hitSymbols(firstHits)), [instruments, typed.text, firstHits]);
  const spot = quote?.spot ?? null;
  const found = useMemo(() => searchResults(matches, typed, firstHits, matches[0]?.symbol === best ? [...money, ...extra] : [], spot, istDate(Date.now())), [matches, typed, firstHits, best, money, extra]); // eslint-disable-line react-hooks/exhaustive-deps
  // Options wait for the chain. Showing the popular ones first would move the rows under the finger.
  const choosing = typed.strike === null && typed.kind !== 'FUT' && !!best && (first.some(a => a.isLoading) || quoting || chain.isLoading);
  const items = choosing ? found.filter(i => i.type === 'IDX' || i.type === 'FUT') : found;

  const contracts = items.some(i => i.type !== 'IDX');
  const waiting = settled !== input || first.some(a => a.isLoading);
  return {
    items,
    loading: typed.text.length >= 2 && (choosing || (!contracts && (waiting || falling))),
    failed: !contracts && !waiting && !choosing && !falling && first.length > 0 && first.every(a => a.isError),
    retry: () => first.forEach(a => { if (a.isError) void a.refetch(); }),
  };
}
